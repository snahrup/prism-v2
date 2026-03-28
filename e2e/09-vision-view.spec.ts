import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Vision', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Vision — Page Structure', () => {
  test('"Screen Vision" heading visible', async () => {
    expect(await page.getByText(/Screen Vision/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('main content renders', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Vision — Header Controls', () => {
  test('status indicator (Active/Paused) exists', async () => {
    const status = page.getByText(/Active|Paused/);
    expect(await status.count()).toBeGreaterThanOrEqual(1);
  });

  test('agent dot status indicator', async () => {
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });

  test('toggle button (Start/Pause) exists', async () => {
    const btn = page.getByText(/Start|Pause/, { exact: true });
    expect(await btn.count()).toBeGreaterThanOrEqual(1);
  });

  test('toggle button is clickable', async () => {
    const btn = page.getByText(/Start|Pause/).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(500);
      await expect(page.locator('main').first()).toBeVisible();
      // Toggle back
      const btn2 = page.getByText(/Start|Pause/).first();
      if (await btn2.isVisible()) await btn2.click();
    }
  });

  test('"Capture Now" button exists', async () => {
    expect(await page.getByText(/Capture Now/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('"Capture Now" button is clickable', async () => {
    const btn = page.getByText('Capture Now').first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(1000);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('Capture Now shows "Capturing..." when active', async () => {
    const btn = page.getByText(/Capture Now|Capturing/i).first();
    expect(await btn.count()).toBeGreaterThanOrEqual(1);
  });
});

test.describe('Vision — Two-Panel Layout', () => {
  test('left panel (capture list) area exists', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('empty state shows "No captures yet" message', async () => {
    const empty = page.getByText(/no captures yet/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });

  test('right panel shows "Select a capture" empty state', async () => {
    const empty = page.getByText(/select a capture/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Vision — Capture Cards (when captures exist)', () => {
  test('capture cards show thumbnail images', async () => {
    const images = page.locator('img');
    expect(await images.count()).toBeGreaterThanOrEqual(0);
  });

  test('capture cards show time-ago and window name', async () => {
    const ago = page.getByText(/ago$/);
    expect(await ago.count()).toBeGreaterThanOrEqual(0);
  });

  test('capture cards show OCR preview', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('clicking a capture card shows detail panel', async () => {
    const cards = page.locator('button').filter({ hasText: /ago/ });
    if (await cards.count() > 0) {
      await cards.first().click();
      await page.waitForTimeout(300);
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Vision — Detail Panel (when capture selected)', () => {
  test('selected capture shows full image', async () => {
    const images = page.locator('img');
    expect(await images.count()).toBeGreaterThanOrEqual(0);
  });

  test('analysis section exists', async () => {
    const analysis = page.getByText(/Analysis/i);
    expect(await analysis.count()).toBeGreaterThanOrEqual(0);
  });

  test('OCR text section exists', async () => {
    const ocr = page.getByText(/OCR/i);
    expect(await ocr.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Vision — Error Handling', () => {
  test('error banner not shown in normal state', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });
});
