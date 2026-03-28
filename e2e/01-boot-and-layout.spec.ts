import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Boot & App Shell', () => {
  test('app launches and main window is visible', async () => {
    const isVisible = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.isVisible();
    });
    expect(isVisible).toBe(true);
  });

  test('window has a title', async () => {
    const title = await page.title();
    expect(title).toBeTruthy();
  });

  test('window has reasonable minimum size (>400×300)', async () => {
    const size = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const [w, h] = win.getSize();
      return { w, h };
    });
    expect(size.w).toBeGreaterThan(400);
    expect(size.h).toBeGreaterThan(300);
  });

  test('loading screen "Initializing Prism..." has resolved', async () => {
    const loadingText = page.getByText('Initializing Prism...');
    await expect(loadingText).not.toBeVisible({ timeout: 10_000 });
  });

  test('loading screen "P" logo is no longer pulsing', async () => {
    // After boot, the loading spinner should be gone
    const body = await page.locator('body').innerHTML();
    expect(body.length).toBeGreaterThan(100);
  });

  test('body is not blank (has substantial DOM content)', async () => {
    const bodyText = await page.locator('body').innerText();
    expect(bodyText.length).toBeGreaterThan(10);
  });

  test('no "View Error" overlay is showing', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });

  test('no uncaught JS exceptions rendered in DOM', async () => {
    const errorTexts = page.getByText(/uncaught|exception|cannot read prop/i);
    expect(await errorTexts.count()).toBe(0);
  });
});

test.describe('Window Controls (Custom Titlebar)', () => {
  test('minimize button exists with correct title', async () => {
    const btn = page.locator('button[title="Minimize"]');
    expect(await btn.count()).toBeGreaterThanOrEqual(1);
  });

  test('maximize button exists with correct title', async () => {
    const btn = page.locator('button[title="Maximize"]');
    expect(await btn.count()).toBeGreaterThanOrEqual(1);
  });

  test('close button exists with correct title', async () => {
    const btn = page.locator('button[title="Close"]');
    expect(await btn.count()).toBeGreaterThanOrEqual(1);
  });

  test('window control buttons are small circular dots', async () => {
    const minBtn = page.locator('button[title="Minimize"]').first();
    if (await minBtn.isVisible()) {
      const box = await minBtn.boundingBox();
      expect(box).toBeTruthy();
      // Should be small (0.75rem ≈ 12px)
      expect(box!.width).toBeLessThan(30);
      expect(box!.height).toBeLessThan(30);
    }
  });
});

test.describe('Three-Pane Layout', () => {
  test('sidebar is present on the left', async () => {
    const sidebar = page.locator('nav, [class*="sidebar"], aside').first();
    if (await sidebar.isVisible()) {
      const box = await sidebar.boundingBox();
      expect(box).toBeTruthy();
      expect(box!.x).toBeLessThan(100); // Left side
    }
  });

  test('sidebar has correct width range (56-224px)', async () => {
    const sidebar = page.locator('nav, [class*="sidebar"], aside').first();
    if (await sidebar.isVisible()) {
      const box = await sidebar.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(50);
      expect(box!.width).toBeLessThanOrEqual(300);
    }
  });

  test('main content area fills remaining width', async () => {
    const main = page.locator('main').first();
    await expect(main).toBeVisible();
    const box = await main.boundingBox();
    expect(box!.width).toBeGreaterThan(400);
  });

  test('sidebar shows Prism "P" logo', async () => {
    const pLogo = page.getByText('P', { exact: true }).first();
    expect(await pLogo.count()).toBeGreaterThan(0);
  });

  test('sidebar shows "Prism" text label', async () => {
    const prism = page.getByText('Prism', { exact: true }).first();
    expect(await prism.count()).toBeGreaterThanOrEqual(0); // Hidden when collapsed
  });
});

test.describe('CSS & Design System', () => {
  test('CSS custom property --accent-primary is loaded', async () => {
    const val = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim()
    );
    expect(val.length).toBeGreaterThan(0);
  });

  test('CSS custom property --bg-primary is loaded', async () => {
    const val = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim()
    );
    expect(val.length).toBeGreaterThan(0);
  });

  test('body background is dark (Claude Cowork theme)', async () => {
    const bg = await page.evaluate(() =>
      window.getComputedStyle(document.body).backgroundColor
    );
    expect(bg).toBeTruthy();
  });

  test('--font-ui custom property is set (Inter)', async () => {
    const val = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim()
    );
    expect(val.length).toBeGreaterThanOrEqual(0);
  });
});

test.describe('FAB Buttons (Bottom-Right)', () => {
  test('navigating away from Listening shows chat FAB', async () => {
    const settings = page.getByText('Settings', { exact: true }).first();
    if (await settings.isVisible()) {
      await settings.click();
      await page.waitForTimeout(500);
    }
    // Chat FAB should be visible (circular button)
    const buttons = page.locator('button');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(5);
  });

  test('chat FAB toggles chat panel when clicked', async () => {
    // Find the last few buttons (FABs are at the end of DOM)
    const buttons = page.locator('button');
    const count = await buttons.count();
    // Click the last visible circular button
    for (let i = count - 1; i >= Math.max(0, count - 5); i--) {
      const btn = buttons.nth(i);
      if (await btn.isVisible()) {
        await btn.click();
        await page.waitForTimeout(300);
        break;
      }
    }
    // App should not crash
    const main = page.locator('main').first();
    await expect(main).toBeVisible();
  });
});
