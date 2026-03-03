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
export const WIDGET_COLLAPSED_HEIGHT = 52;
export const WIDGET_EXPANDED_HEIGHT = 520;

export const BAR_WIDTH = 600;
export const BAR_HEIGHT = 48;

// ── Window Refs ────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null;
let widgetWindow: BrowserWindow | null = null;
let barWindow: BrowserWindow | null = null;

// ── Helpers ────────────────────────────────────────────────────────

function loadUrl(win: BrowserWindow, route = ''): void {
  if (VITE_DEV_SERVER_URL) {
    win.loadURL(`${VITE_DEV_SERVER_URL}${route ? `#${route}` : ''}`);
  } else {
    win.loadFile(path.join(DIST_RENDERER, 'index.html'), {
      hash: route || undefined,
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
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // needed for better-sqlite3 native module in preload chain
    },
  });

  // Show when ready to avoid white flash
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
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

  widgetWindow = new BrowserWindow({
    width: WIDGET_WIDTH,
    height: WIDGET_COLLAPSED_HEIGHT,
    x: screenWidth - WIDGET_WIDTH - 20,
    y: screenHeight - WIDGET_COLLAPSED_HEIGHT - 20,
    frame: false,
    transparent: true,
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

  // Electron 32+ acrylic material for frosted glass on Windows 11
  try {
    (widgetWindow as any).setBackgroundMaterial('acrylic');
  } catch {
    // Falls back gracefully on older Electron or non-Windows platforms
    console.log('[windows] setBackgroundMaterial not available — using transparent fallback');
  }

  widgetWindow.once('ready-to-show', () => {
    widgetWindow?.show();
  });

  widgetWindow.on('closed', () => {
    widgetWindow = null;
  });

  loadUrl(widgetWindow, '/widget');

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

  loadUrl(barWindow, '/bar');

  return barWindow;
}

// ── Widget State Mutations ─────────────────────────────────────────

export function setWidgetExpanded(expanded: boolean): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;

  const [x, y] = widgetWindow.getPosition();
  const newHeight = expanded ? WIDGET_EXPANDED_HEIGHT : WIDGET_COLLAPSED_HEIGHT;

  // Anchor to bottom — shift y up when expanding
  const yDelta = expanded
    ? -(WIDGET_EXPANDED_HEIGHT - WIDGET_COLLAPSED_HEIGHT)
    : (WIDGET_EXPANDED_HEIGHT - WIDGET_COLLAPSED_HEIGHT);

  widgetWindow.setBounds({
    x,
    y: y + yDelta,
    width: WIDGET_WIDTH,
    height: newHeight,
  });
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
