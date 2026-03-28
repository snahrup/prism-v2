/**
 * Window Factory — creates and manages BrowserWindow instances for Prism v2.
 *
 * Three window types:
 *   - Main:   1200x800, standard chrome, loads full renderer UI
 *   - Widget: 380x52 collapsed, acrylic, frameless, always-on-top, expandable to 380x520
 *   - Bar:    600x48, bottom of screen, frameless status bar
 *
 * Uses Electron 32+ setBackgroundMaterial('acrylic') for the widget window
 * to achieve the frosted glass look on Windows 11.
 */

import { BrowserWindow, screen } from 'electron';
import path from 'node:path';

// ── Paths ──────────────────────────────────────────────────────────

const DIST_RENDERER = path.join(__dirname, '../../dist');
const PRELOAD = path.join(__dirname, '../preload/index.js');
const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

// ── Sizing Constants ───────────────────────────────────────────────

export const MAIN_WIDTH = 1200;
export const MAIN_HEIGHT = 800;
export const MAIN_MIN_WIDTH = 900;
export const MAIN_MIN_HEIGHT = 600;

export const WIDGET_WIDTH = 380;
export const WIDGET_COLLAPSED_HEIGHT = 56;
export const WIDGET_TOAST_HEIGHT = 140; // collapsed pill + toast bubble
export const WIDGET_EXPANDED_HEIGHT = 520;

export const BAR_WIDTH = 600;
export const BAR_HEIGHT = 48;

// ── Window Refs ────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null;
let widgetWindow: BrowserWindow | null = null;
let barWindow: BrowserWindow | null = null;

// ── Helpers ────────────────────────────────────────────────────────

function loadUrl(win: BrowserWindow, queryParams?: Record<string, string>): void {
  if (VITE_DEV_SERVER_URL) {
    const qs = queryParams ? `?${new URLSearchParams(queryParams).toString()}` : '';
    win.loadURL(`${VITE_DEV_SERVER_URL}${qs}`);
  } else {
    win.loadFile(path.join(DIST_RENDERER, 'index.html'), {
      query: queryParams,
    });
  }
}

// ── Main Window ────────────────────────────────────────────────────

export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  mainWindow = new BrowserWindow({
    width: MAIN_WIDTH,
    height: MAIN_HEIGHT,
    minWidth: MAIN_MIN_WIDTH,
    minHeight: MAIN_MIN_HEIGHT,
    title: 'Prism',
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // needed for better-sqlite3 native module in preload chain
    },
  });

  console.log('[windows] Main window created, id:', mainWindow.id);

  // Keyboard shortcuts for frameless window (zoom, devtools, reload)
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (!mainWindow) return;
    const wc = mainWindow.webContents;
    const ctrl = input.control || input.meta;
    if (ctrl && input.key === '=') { wc.setZoomLevel(wc.getZoomLevel() + 0.5); }
    else if (ctrl && input.key === '-') { wc.setZoomLevel(wc.getZoomLevel() - 0.5); }
    else if (ctrl && input.key === '0') { wc.setZoomLevel(0); }
    else if (ctrl && input.shift && input.key === 'I') { wc.toggleDevTools(); }
    else if (ctrl && input.key === 'r') { wc.reload(); }
  });

  // Show when ready
  mainWindow.once('ready-to-show', () => {
    console.log('[windows] Main window ready-to-show, making visible');
    mainWindow?.show();
  });

  // Log renderer errors
  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error('[windows] Main window failed to load:', code, desc);
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error('[windows] Main renderer crashed:', details.reason);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  loadUrl(mainWindow);

  return mainWindow;
}

// ── Widget Window (Acrylic) ────────────────────────────────────────

export function createWidgetWindow(): BrowserWindow {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.show();
    widgetWindow.focus();
    return widgetWindow;
  }

  // Position widget in bottom-right of primary display
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

  const widgetY = screenHeight - WIDGET_COLLAPSED_HEIGHT - 20;
  widgetBottomY = widgetY + WIDGET_COLLAPSED_HEIGHT; // bottom edge position
  widgetIsExpanded = false;

  widgetWindow = new BrowserWindow({
    width: WIDGET_WIDTH,
    height: WIDGET_COLLAPSED_HEIGHT,
    x: screenWidth - WIDGET_WIDTH - 20,
    y: widgetY,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  console.log('[windows] Widget window created, bounds:', JSON.stringify(widgetWindow.getBounds()));

  widgetWindow.once('ready-to-show', () => {
    console.log('[windows] Widget ready-to-show, making visible');
    widgetWindow?.show();
  });

  // Track position after user drags the widget — keeps expand/collapse bottom-anchored
  widgetWindow.on('moved', () => {
    if (!widgetWindow || widgetWindow.isDestroyed()) return;
    const [, y] = widgetWindow.getPosition();
    const [, h] = [widgetWindow.getSize()[0], widgetWindow.getSize()[1]];
    widgetBottomY = y + h;
  });

  widgetWindow.on('closed', () => {
    widgetWindow = null;
  });

  loadUrl(widgetWindow, { mode: 'chat-widget' });

  return widgetWindow;
}

// ── Bar Window (Status Bar) ────────────────────────────────────────

export function createBarWindow(): BrowserWindow {
  if (barWindow && !barWindow.isDestroyed()) {
    barWindow.show();
    return barWindow;
  }

  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

  barWindow = new BrowserWindow({
    width: BAR_WIDTH,
    height: BAR_HEIGHT,
    x: Math.round((screenWidth - BAR_WIDTH) / 2),
    y: screenHeight - BAR_HEIGHT,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    show: false,
    focusable: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  try {
    (barWindow as any).setBackgroundMaterial('acrylic');
  } catch {
    // Graceful fallback
  }

  barWindow.once('ready-to-show', () => {
    barWindow?.show();
  });

  barWindow.on('closed', () => {
    barWindow = null;
  });

  loadUrl(barWindow, { mode: 'bar' });

  return barWindow;
}

// ── Widget State Mutations ─────────────────────────────────────────

// Track the widget's position for expand/collapse
let widgetBottomY = 0;
let widgetIsExpanded = false;

export function setWidgetExpanded(expanded: boolean): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (expanded === widgetIsExpanded) return; // no-op if already in this state

  widgetIsExpanded = expanded;
  const [x, currentY] = widgetWindow.getPosition();
  const newHeight = expanded ? WIDGET_EXPANDED_HEIGHT : WIDGET_COLLAPSED_HEIGHT;

  // Smart direction: expand downward if near top of screen, upward if near bottom
  // "Near top" = expanding upward would push the pill off-screen (Y < 0)
  const upwardY = widgetBottomY - newHeight;

  let newY: number;
  if (expanded && upwardY < 0) {
    // Expand downward — keep pill at current position, panel grows below
    newY = currentY;
  } else if (!expanded && currentY + WIDGET_COLLAPSED_HEIGHT < widgetBottomY - 10) {
    // Was expanded downward — collapse back to the pill's top position
    newY = currentY;
  } else {
    // Normal bottom-anchored expand/collapse
    newY = upwardY;
  }

  widgetWindow.setBounds({
    x,
    y: newY,
    width: WIDGET_WIDTH,
    height: newHeight,
  });

  // Update bottom anchor after resize
  widgetBottomY = newY + newHeight;
}

let widgetToastActive = false;

export function setWidgetToastVisible(visible: boolean): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (visible === widgetToastActive) return;
  if (widgetIsExpanded) return; // don't show toast when already expanded

  widgetToastActive = visible;
  const [x, currentY] = widgetWindow.getPosition();
  const newHeight = visible ? WIDGET_TOAST_HEIGHT : WIDGET_COLLAPSED_HEIGHT;

  // Expand upward (decrease Y) to show toast below pill without going off-screen bottom
  const heightDelta = newHeight - (visible ? WIDGET_COLLAPSED_HEIGHT : WIDGET_TOAST_HEIGHT);
  const newY = currentY - heightDelta;

  widgetWindow.setBounds({
    x,
    y: Math.max(0, newY),
    width: WIDGET_WIDTH,
    height: newHeight,
  });

  widgetBottomY = Math.max(0, newY) + newHeight;
}

export function setWidgetVisible(visible: boolean): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (visible) {
    widgetWindow.show();
  } else {
    widgetWindow.hide();
  }
}

// ── Bar State Mutations ────────────────────────────────────────────

export function setBarVisible(visible: boolean): void {
  if (!barWindow || barWindow.isDestroyed()) return;
  if (visible) {
    barWindow.show();
  } else {
    barWindow.hide();
  }
}

// ── Accessors ──────────────────────────────────────────────────────

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

export function getWidgetWindow(): BrowserWindow | null {
  return widgetWindow && !widgetWindow.isDestroyed() ? widgetWindow : null;
}

export function getBarWindow(): BrowserWindow | null {
  return barWindow && !barWindow.isDestroyed() ? barWindow : null;
}

/**
 * Get all active (non-destroyed) windows.
 * Used by IPC bridge to broadcast events to all windows.
 */
export function getAllWindows(): BrowserWindow[] {
  const windows: BrowserWindow[] = [];
  if (mainWindow && !mainWindow.isDestroyed()) windows.push(mainWindow);
  if (widgetWindow && !widgetWindow.isDestroyed()) windows.push(widgetWindow);
  if (barWindow && !barWindow.isDestroyed()) windows.push(barWindow);
  return windows;
}

// ── Cleanup ────────────────────────────────────────────────────────

export function destroyAllWindows(): void {
  for (const win of [mainWindow, widgetWindow, barWindow]) {
    if (win && !win.isDestroyed()) {
      win.destroy();
    }
  }
  mainWindow = null;
  widgetWindow = null;
  barWindow = null;
}
