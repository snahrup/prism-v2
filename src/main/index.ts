/**
 * Prism v2 — Electron Main Process
 *
 * Thin shell (~400 lines) that:
 *   1. Creates BrowserWindows (main, widget, bar)
 *   2. Bootstraps the core agent system
 *   3. Wires IPC bridge (renderer ↔ core)
 *   4. Manages system tray
 *   5. Handles app lifecycle (ready, activate, before-quit)
 *
 * ZERO business logic. All intelligence lives in src/core/.
 */

// Load .env before anything reads process.env
import 'dotenv/config';

import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  ipcMain,
} from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

import { bootstrapCore, shutdownCore, type CoreServices } from '../core/bootstrap';
import type { PrismSettings } from '../shared/types';

import {
  createMainWindow,
  createWidgetWindow,
  createBarWindow,
  getMainWindow,
  getWidgetWindow,
  setWidgetExpanded,
  setWidgetVisible,
  destroyAllWindows,
  getAllWindows,
} from './windows';

import { initIpcBridge, teardownIpcBridge } from './ipc-bridge';
import { initAudioBridge, shutdownAudioBridge } from './audio-bridge';
import { ElectronScreenshotService } from './vision-bridge';
import { ClaudeVisionOCR } from '../core/integrations/screenshot';

// ── GPU config — prevent crashes while allowing desktop capture ──────
// disableHardwareAcceleration() prevents GPU process crashes on Windows.
// DO NOT add --disable-gpu-compositing — it breaks desktopCapturer (WGC API needs compositing).
app.disableHardwareAcceleration();

// ── Crash diagnostics ───────────────────────────────────────────────

process.on('uncaughtException', (err) => {
  const msg = err?.message || '';
  // Suppress known harmless errors from aborting in-flight subprocess pipes
  if (msg === 'write EOF' || msg === 'write EPIPE' || msg.includes('ERR_STREAM_DESTROYED')) {
    console.log('[main] Subprocess pipe closed (safe to ignore)');
    return;
  }
  console.error('[FATAL] Uncaught exception:', err.stack || msg || err);
});

process.on('unhandledRejection', (reason) => {
  const msg = (reason as any)?.message || '';
  if (msg === 'write EOF' || msg === 'write EPIPE' || msg.includes('ERR_STREAM_DESTROYED')) {
    return;
  }
  console.error('[FATAL] Unhandled rejection:', reason);
});

// ── CLI flags ───────────────────────────────────────────────────────

const isWidgetOnly = process.argv.includes('--widget-only');
if (isWidgetOnly) console.log('[Prism] Widget-only mode — skipping main window');

// ── State ───────────────────────────────────────────────────────────

let coreServices: CoreServices | null = null;
let tray: Tray | null = null;
let isQuitting = false;

// ── Settings Persistence ────────────────────────────────────────────

const SETTINGS_DIR = path.join(app.getPath('userData'), 'prism-data');
const SETTINGS_FILE = path.join(SETTINGS_DIR, 'settings.json');

const DEFAULT_SETTINGS: PrismSettings = {
  deepgramApiKey: process.env.DEEPGRAM_API_KEY ?? '',
  notionApiKey: process.env.NOTION_API_KEY ?? '',
  notionFeedPageId: process.env.NOTION_FEED_PAGE_ID ?? '922e3213037841e38a1434be1ded9c44',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  defaultMode: 'attentive',
  visionEnabled: true,
  graphragBaseUrl: process.env.GRAPHRAG_BASE_URL ?? 'http://localhost:3000',
};

/**
 * Auto-migrate settings from Prism v1 if v2 settings don't exist yet.
 * v1 stores settings at: AppData/Roaming/prism/prism-data/settings.json
 */
function migrateFromV1IfNeeded(): void {
  if (fs.existsSync(SETTINGS_FILE)) return; // v2 already has settings

  const v1SettingsFile = path.join(app.getPath('appData'), 'prism', 'prism-data', 'settings.json');
  try {
    if (fs.existsSync(v1SettingsFile)) {
      const raw = fs.readFileSync(v1SettingsFile, 'utf-8');
      const v1Settings = JSON.parse(raw);
      fs.mkdirSync(SETTINGS_DIR, { recursive: true });
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ ...DEFAULT_SETTINGS, ...v1Settings }, null, 2), 'utf-8');
      console.log('[main] Migrated settings from Prism v1');
    }
  } catch (err) {
    console.warn('[main] v1 settings migration failed (non-fatal):', err);
  }
}

function loadSettings(): PrismSettings {
  migrateFromV1IfNeeded();
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch (err) {
    console.warn('[main] Failed to load settings, using defaults:', err);
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(settings: Partial<PrismSettings>): void {
  const current = loadSettings();
  const merged = { ...current, ...settings };
  try {
    fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(merged, null, 2), 'utf-8');
  } catch (err) {
    console.error('[main] Failed to save settings:', err);
  }
}

/** Config store adapter for IPC bridge */
const configStore = {
  getAll: loadSettings,
  set: saveSettings,
};

// ── System Tray ─────────────────────────────────────────────────────

function createTray(): void {
  // Try to load a tray icon; fall back to a 16x16 transparent pixel
  let icon: Electron.NativeImage;
  const iconPath = path.join(__dirname, '../../resources/tray-icon.png');
  if (fs.existsSync(iconPath)) {
    icon = nativeImage.createFromPath(iconPath);
  } else {
    // 16x16 empty PNG as fallback
    icon = nativeImage.createEmpty();
  }

  tray = new Tray(icon);
  tray.setToolTip('Prism — Ambient AI Companion');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Dashboard',
      click: () => {
        createMainWindow();
      },
    },
    {
      label: 'Toggle Widget',
      click: () => {
        const widget = getWidgetWindow();
        if (widget && !widget.isDestroyed()) {
          if (widget.isVisible()) {
            widget.hide();
          } else {
            widget.show();
          }
        } else {
          createWidgetWindow();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Agent Health',
      click: () => {
        if (coreServices) {
          const health = coreServices.supervisor.getAllHealth();
          console.log('[tray] Agent health:', JSON.stringify(health, null, 2));
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Prism',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  tray.on('click', () => {
    const main = getMainWindow();
    if (main && !main.isDestroyed()) {
      if (main.isVisible()) {
        main.focus();
      } else {
        main.show();
      }
    } else {
      createMainWindow();
    }
  });
}

// ── Global Shortcuts ────────────────────────────────────────────────

function registerGlobalShortcuts(): void {
  // Ctrl+Shift+P — toggle widget visibility
  globalShortcut.register('Ctrl+Shift+P', () => {
    const widget = getWidgetWindow();
    if (widget && !widget.isDestroyed()) {
      if (widget.isVisible()) {
        widget.hide();
      } else {
        widget.show();
        widget.focus();
      }
    } else {
      createWidgetWindow();
    }
  });

  // Ctrl+Shift+M — broadcast mic mute toggle to all windows
  globalShortcut.register('Ctrl+Shift+M', () => {
    for (const win of getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('prism:toggle-mic-mute');
      }
    }
  });

  // Ctrl+Shift+D — open dashboard
  globalShortcut.register('Ctrl+Shift+D', () => {
    createMainWindow();
  });
}

// ── Inject Real Screenshot Service ──────────────────────────────────

function injectVisionServices(services: CoreServices): void {
  const realScreenshotService = new ElectronScreenshotService();
  services.agents.vision.setScreenshotService(realScreenshotService);

  // Inject the ClaudeVisionClient for direct image analysis (screenshot → Claude Vision API)
  if (services.claude) {
    services.agents.vision.setVisionClient(services.claude);

    // Inject real OCR service backed by Claude Vision (replaces MockOCRService)
    const realOCR = new ClaudeVisionOCR(services.claude);
    services.agents.vision.setOCRService(realOCR);
    console.log('[main] ClaudeVisionOCR injected — real OCR via Claude Vision API');
  }

  // Also update the screenshot reference in the services bag
  (services as any).screenshot = realScreenshotService;

  console.log('[main] Real screenshot + vision client injected into VisionAgent');
}

// ── Bootstrap Core ──────────────────────────────────────────────────

async function startCore(): Promise<CoreServices> {
  const settings = loadSettings();

  console.log('[main] Bootstrapping core...');
  const services = await bootstrapCore(settings);
  console.log('[main] Core bootstrap complete');

  return services;
}

// ── App Lifecycle ───────────────────────────────────────────────────

app.whenReady().then(async () => {
  console.log('[Prism v2] App ready — initializing...');

  // 1. Bootstrap the core agent system
  try {
    coreServices = await startCore();
  } catch (err) {
    console.error('[FATAL] Core bootstrap failed:', err);
    app.quit();
    return;
  }

  // 2. Inject real Electron services (screenshot + Claude Vision for image analysis)
  injectVisionServices(coreServices);

  // 3. Wire IPC bridge (renderer ↔ core)
  initIpcBridge(coreServices, configStore);

  // 4. Wire audio bridge (renderer audio → Deepgram)
  initAudioBridge(coreServices.deepgram, coreServices.workingMemory);

  // 5. Create windows
  if (!isWidgetOnly) {
    const mw = createMainWindow();
    if (process.env.NODE_ENV === 'development') {
      mw.webContents.openDevTools({ mode: 'detach' });
    }
  }
  try {
    console.log('[main] Creating widget window...');
    const w = createWidgetWindow();
    console.log('[main] Widget window created:', w?.id, 'visible:', w?.isVisible(), 'bounds:', JSON.stringify(w?.getBounds()));
  } catch (err) {
    console.error('[main] Widget window creation FAILED:', err);
  }

  // 6. System tray
  createTray();

  // 7. Global shortcuts
  registerGlobalShortcuts();

  // 8. Start vision agent if enabled
  const settings = loadSettings();
  if (settings.visionEnabled) {
    coreServices.agents.vision.start();
    console.log('[main] Vision agent started (auto-enabled from settings)');
  }

  // 9. Log successful startup
  coreServices.observationLog.log({
    agentId: 'chat',
    type: 'agent-decision',
    summary: 'Prism v2 Electron shell initialized',
    detail: JSON.stringify({
      widgetOnly: isWidgetOnly,
      visionEnabled: settings.visionEnabled,
      deepgramConfigured: !!settings.deepgramApiKey,
      notionConfigured: !!settings.notionApiKey,
      jiraConfigured: !!(settings.jiraBaseUrl && settings.jiraEmail),
    }),
  });

  console.log('[Prism v2] Fully initialized and ready');

  // ── Diagnostic: test Agent SDK chat round-trip (dev only) ──
  if (process.env.NODE_ENV === 'development') {
    setTimeout(async () => {
      console.log('[DIAG] Testing chat agent SDK round-trip...');
      try {
        let gotText = false;
        for await (const event of coreServices!.agents.chat.streamChat('Say hello in one sentence.')) {
          if (event.type === 'text-delta') {
            if (!gotText) { console.log('[DIAG] ✓ First text-delta received — Agent SDK is WORKING'); gotText = true; }
            process.stdout.write(event.data);
          } else if (event.type === 'error') {
            console.error('[DIAG] ✗ Chat error:', event.data);
          } else if (event.type === 'complete') {
            console.log('\n[DIAG] ✓ Chat complete');
          }
        }
        if (!gotText) console.error('[DIAG] ✗ No text-delta events received — SDK may be broken');
      } catch (err) {
        console.error('[DIAG] ✗ Chat agent threw:', err);
      }
    }, 5000);
  }
});

// ── macOS activate (click dock icon) ──────────────────────────────

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});

// ── Close behavior — hide to tray instead of quitting ─────────────

app.on('window-all-closed', () => {
  // On Windows/Linux, don't quit when all windows are closed (tray keeps running)
  if (process.platform === 'darwin') {
    // macOS convention: app stays in dock
  }
  // Intentionally NOT calling app.quit() — tray keeps the app alive
});

// ── Before Quit — graceful shutdown ───────────────────────────────

app.on('before-quit', async (event) => {
  if (isQuitting) return; // Already shutting down — let the quit proceed
  if (!coreServices) return; // Nothing to tear down

  // First time: prevent quit, run shutdown, then quit for real
  isQuitting = true;
  event.preventDefault();

  console.log('[main] Graceful shutdown starting...');

  try {
    // Tear down IPC bridge event subscriptions
    teardownIpcBridge();

    // Shut down audio bridge
    shutdownAudioBridge();

    // Stop vision agent
    coreServices.agents.vision.stop();

    // Shut down core (agents, DB, timers)
    await shutdownCore(coreServices);
    coreServices = null;
  } catch (err) {
    console.error('[main] Shutdown error:', err);
    coreServices = null;
  }

  // Unregister global shortcuts
  globalShortcut.unregisterAll();

  // Destroy tray
  if (tray) {
    tray.destroy();
    tray = null;
  }

  // Destroy all windows (check each exists and isn't already destroyed)
  destroyAllWindows();

  console.log('[main] Graceful shutdown complete — quitting');
  app.quit();
});

// ── Prevent multiple instances ──────────────────────────────────────

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  console.log('[main] Another instance is running — quitting');
  app.quit();
} else {
  app.on('second-instance', () => {
    // Focus existing window when user tries to launch second instance
    const main = getMainWindow();
    if (main) {
      if (main.isMinimized()) main.restore();
      main.focus();
    } else {
      createMainWindow();
    }
  });
}
