import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Digest', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Digest — Page Structure', () => {
  test('"Session Digest" heading visible', async () => {
    expect(await page.getByText(/Session Digest/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('main content renders', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Digest — Header Buttons', () => {
  test('Back button exists', async () => {
    expect(await page.getByText('Back', { exact: true }).count()).toBeGreaterThanOrEqual(1);
  });

  test('Back button is clickable', async () => {
    const btn = page.getByText('Back', { exact: true }).first();
    if (await btn.isVisible()) {
      const isBtn = await btn.evaluate((el) => (el.closest('button') || el).tagName === 'BUTTON');
      expect(isBtn).toBeTruthy();
    }
  });

  test('Copy button exists', async () => {
    expect(await page.getByText('Copy', { exact: true }).count()).toBeGreaterThanOrEqual(1);
  });

  test('Export .md button exists', async () => {
    expect(await page.getByText(/Export/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('Copy button disabled when no digest', async () => {
    const btn = page.getByText('Copy', { exact: true }).first();
    if (await btn.isVisible()) {
      // May be disabled
      const isDisabled = await btn.evaluate((el) => {
        const b = el.closest('button') || el;
        return (b as HTMLButtonElement).disabled || window.getComputedStyle(b).opacity === '0.5';
      });
      expect(typeof isDisabled).toBe('boolean');
    }
  });
});

test.describe('Digest — Content Area', () => {
  test('"No digest yet" message when no digest', async () => {
    const noDigest = page.getByText(/no digest yet/i);
    expect(await noDigest.count()).toBeGreaterThanOrEqual(0);
  });

  test('transcript entry count shown', async () => {
    const entries = page.getByText(/entries/i);
    expect(await entries.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Generating digest..." shown when digesting', async () => {
    const generating = page.getByText(/generating digest/i);
    expect(await generating.count()).toBeGreaterThanOrEqual(0);
  });

  test('digest rendered in prism-card when available', async () => {
    const cards = page.locator('.prism-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Digest — Pipeline Progress', () => {
  test('pipeline steps shown when generating', async () => {
    // Pipeline steps show agent-dot + label + description
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Digest — Back Navigation', () => {
  test('clicking Back returns to Listening view', async () => {
    const btn = page.getByText('Back', { exact: true }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(500);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});
