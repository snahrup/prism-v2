/**
 * Electron app launcher for Playwright.
 * Starts the built Electron app and returns the first BrowserWindow page.
 *
 * IMPORTANT: Electron uses a single-instance lock, so tests MUST run serially
 * (workers: 1 in playwright.config.ts). closeApp() waits for the process to
 * fully terminate before returning so the lock is released.
 */
import { _electron as electron, type ElectronApplication, type Page } from 'playwright';
import path from 'path';

let app: ElectronApplication | null = null;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function launchApp(): Promise<{ app: ElectronApplication; page: Page }> {
  const appPath = path.resolve(__dirname, '..');

  // Retry launch up to 3 times — the previous instance's lock file may not
  // have been fully released yet on Windows.
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      app = await electron.launch({
        args: [appPath],
        cwd: appPath,
        env: {
          ...process.env,
          NODE_ENV: 'test',
        },
        timeout: 30_000,
      });

      // Wait for the first BrowserWindow (main window)
      const page = await app.firstWindow();

      // Wait for the app to finish initializing
      await page.waitForLoadState('domcontentloaded');

      // Give the boot sequence time to complete
      await page.waitForTimeout(3000);

      return { app, page };
    } catch (err) {
      lastError = err as Error;
      console.warn(`[e2e] Launch attempt ${attempt}/3 failed: ${(err as Error).message}`);
      // Clean up the failed app reference
      if (app) {
        try { await app.close(); } catch { /* ignore */ }
        app = null;
      }
      // Wait for single-instance lock to release
      if (attempt < 3) await sleep(3000);
    }
  }

  throw lastError ?? new Error('Failed to launch Electron after 3 attempts');
}

export async function closeApp(): Promise<void> {
  if (app) {
    try {
      await app.close();
    } catch (err) {
      console.warn('[e2e] Error closing app:', (err as Error).message);
    }
    app = null;

    // Wait for the OS to fully release the single-instance lock file.
    // On Windows this can take a moment after the process exits.
    await sleep(2000);
  }
}
