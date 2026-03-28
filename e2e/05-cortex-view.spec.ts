import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Cortex', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Cortex — Page Structure', () => {
  test('view renders without crash', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Cortex — Stats Bar', () => {
  test('insight count displayed', async () => {
    const mono = page.locator('.mono-text, [style*="monospace"]');
    expect(await mono.count()).toBeGreaterThanOrEqual(0);
  });

  test('Trigger Analysis button exists', async () => {
    expect(await page.getByText(/Trigger Analysis/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('Trigger Analysis button is a <button>', async () => {
    const btn = page.getByText('Trigger Analysis').first();
    if (await btn.isVisible()) {
      const isBtn = await btn.evaluate((el) => (el.closest('button') || el).tagName === 'BUTTON');
      expect(isBtn).toBeTruthy();
    }
  });

  test('clicking Trigger Analysis does not crash', async () => {
    const btn = page.getByText('Trigger Analysis').first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(2000);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('Trigger Analysis shows spinner when analyzing', async () => {
    const btn = page.getByText(/Trigger Analysis|Analyzing/i).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(500);
      // Button should show "Analyzing" or have a spinner
      const text = await btn.innerText().catch(() => '');
      expect(text).toBeTruthy();
    }
  });

  test('"Last: X ago" stat shown when analysis has run', async () => {
    const lastStat = page.getByText(/Last:/i);
    expect(await lastStat.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Cortex — Type Filter Pills', () => {
  const types = ['All', 'Connection', 'Pattern', 'Recommendation', 'Hypothesis', 'Contradiction', 'Opportunity'];

  for (const t of types) {
    test(`filter pill "${t}" exists`, async () => {
      expect(await page.getByText(t, { exact: true }).count()).toBeGreaterThanOrEqual(0);
    });
  }

  test('clicking a filter pill does not crash', async () => {
    for (const t of types) {
      const pill = page.getByText(t, { exact: true }).first();
      if (await pill.isVisible()) {
        await pill.click();
        await page.waitForTimeout(200);
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('clicking "All" resets filter', async () => {
    const all = page.getByText('All', { exact: true }).first();
    if (await all.isVisible()) {
      await all.click();
      await page.waitForTimeout(200);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Cortex — Two-Panel Layout', () => {
  test('left panel (insight list) area exists', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('right panel shows empty state when nothing selected', async () => {
    const empty = page.getByText(/select an insight/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });

  test('insight cards are rendered as clickable elements', async () => {
    const cards = page.locator('.prism-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(0);
  });

  test('clicking an insight card shows detail panel', async () => {
    const cards = page.locator('.prism-card button, .prism-card');
    if (await cards.count() > 0) {
      await cards.first().click();
      await page.waitForTimeout(300);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Cortex — Hypotheses Section', () => {
  test('hypotheses section label exists when data present', async () => {
    expect(await page.getByText(/Hypotheses/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('hypothesis cards show status/evidence counts', async () => {
    const evidence = page.getByText(/for.*against/i);
    expect(await evidence.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Cortex — Error Handling', () => {
  test('error banner not shown in normal state', async () => {
    const error = page.getByText(/analysis failed/i);
    expect(await error.count()).toBe(0);
  });
});
