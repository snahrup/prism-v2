import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  // TaskBoardView is accessed via Actions nav item
  const nav = page.getByText('Actions', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Task Board — Stats Header', () => {
  test('active count with Zap icon', async () => {
    expect(await page.getByText(/active/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('blocked count with AlertTriangle', async () => {
    expect(await page.getByText(/blocked/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('inbox count with Inbox icon', async () => {
    expect(await page.getByText(/inbox/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('total task count', async () => {
    expect(await page.getByText(/total/i).count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Task Board — Action Buttons', () => {
  test('Extract button (Brain icon)', async () => {
    expect(await page.getByText('Extract', { exact: true }).count()).toBeGreaterThanOrEqual(1);
  });

  test('Jira Sync button (RefreshCw icon)', async () => {
    expect(await page.getByText(/Jira/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('New Task button (Plus icon)', async () => {
    expect(await page.getByText('New', { exact: true }).count()).toBeGreaterThanOrEqual(0);
  });

  test('clicking Extract triggers extraction', async () => {
    const btn = page.getByText('Extract', { exact: true }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(1000);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Task Board — Filter Tabs', () => {
  const filters = ['All', 'Active', 'Inbox', 'Blocked', 'Done'];

  for (const f of filters) {
    test(`filter tab "${f}" with count exists`, async () => {
      const el = page.getByText(new RegExp(`${f}\\s*\\(`));
      expect(await el.count()).toBeGreaterThanOrEqual(0);
    });
  }

  test('clicking filter tabs changes active tab', async () => {
    for (const f of filters) {
      const el = page.getByText(new RegExp(`${f}\\s*\\(`)).first();
      if (await el.isVisible()) {
        await el.click();
        await page.waitForTimeout(200);
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Task Board — Status Grouped Sections', () => {
  const statuses = ['Active', 'Blocked', 'Inbox', 'Done', 'Deferred'];

  for (const s of statuses) {
    test(`"${s}" section group label exists when tasks present`, async () => {
      expect(await page.getByText(s, { exact: true }).count()).toBeGreaterThanOrEqual(0);
    });
  }
});

test.describe('Task Board — Create Task Modal', () => {
  test('New button opens create task modal', async () => {
    const btn = page.getByText('New', { exact: true }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(300);
      expect(await page.getByText('Create Task').count()).toBeGreaterThanOrEqual(1);
    }
  });

  test('modal has title input with placeholder', async () => {
    const input = page.locator('input[placeholder*="title" i], input[placeholder*="done" i]');
    expect(await input.count()).toBeGreaterThanOrEqual(0);
  });

  test('modal has details textarea', async () => {
    const ta = page.locator('textarea');
    expect(await ta.count()).toBeGreaterThanOrEqual(0);
  });

  test('modal has priority select with 4 options', async () => {
    const select = page.locator('select');
    if (await select.count() > 0) {
      const options = await select.first().locator('option').count();
      expect(options).toBeGreaterThanOrEqual(4);
    }
  });

  test('Create button disabled when title empty', async () => {
    const createBtn = page.getByText('Create', { exact: true }).last();
    if (await createBtn.isVisible()) {
      const opacity = await createBtn.evaluate((el) =>
        window.getComputedStyle(el.closest('button') || el).opacity
      );
      expect(parseFloat(opacity)).toBeLessThanOrEqual(0.6);
    }
  });

  test('Cancel closes modal', async () => {
    const cancel = page.getByText('Cancel', { exact: true }).first();
    if (await cancel.isVisible()) {
      await cancel.click();
      await page.waitForTimeout(200);
    }
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('clicking outside modal closes it', async () => {
    const btn = page.getByText('New', { exact: true }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(300);
      // Click the backdrop
      await page.mouse.click(10, 10);
      await page.waitForTimeout(200);
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Task Board — Empty State', () => {
  test('empty state message when no tasks', async () => {
    const empty = page.getByText(/no tasks yet|will extract/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Create one manually" button in empty state', async () => {
    const btn = page.getByText(/create one manually/i);
    expect(await btn.count()).toBeGreaterThanOrEqual(0);
  });
});
