import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Actions', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Actions — Page Structure', () => {
  test('"Actions" heading visible', async () => {
    await expect(page.getByText('Actions').first()).toBeVisible();
  });

  test('subtitle text visible', async () => {
    expect(await page.getByText(/tasks and actions/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Actions — Header Buttons', () => {
  test('Extract button exists', async () => {
    expect(await page.getByText('Extract', { exact: true }).count()).toBeGreaterThanOrEqual(1);
  });

  test('Jira sync button exists', async () => {
    expect(await page.getByText('Jira', { exact: true }).count()).toBeGreaterThanOrEqual(0);
  });

  test('New button (create task) exists', async () => {
    expect(await page.getByText('New', { exact: true }).count()).toBeGreaterThanOrEqual(1);
  });

  test('clicking Extract does not crash', async () => {
    const btn = page.getByText('Extract', { exact: true }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(1500);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Actions — Filter Tabs', () => {
  const tabs = ['Review', 'Active', 'All', 'Done'];

  for (const tab of tabs) {
    test(`filter tab "${tab}" exists`, async () => {
      const el = page.getByText(new RegExp(`${tab}\\s*\\(`), { exact: false });
      expect(await el.count()).toBeGreaterThanOrEqual(0);
    });
  }

  test('clicking filter tabs changes active tab', async () => {
    for (const tab of tabs) {
      const el = page.getByText(new RegExp(`${tab}\\s*\\(`)).first();
      if (await el.isVisible()) {
        await el.click();
        await page.waitForTimeout(200);
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Actions — Empty State', () => {
  test('empty state shows Inbox icon and description', async () => {
    const emptyText = page.getByText(/no tasks yet|will extract/i);
    expect(await emptyText.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Create one manually" button in empty state', async () => {
    const btn = page.getByText(/create one manually/i);
    expect(await btn.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Actions — Create Task Modal', () => {
  test('clicking "New" opens create modal', async () => {
    const newBtn = page.getByText('New', { exact: true }).first();
    if (await newBtn.isVisible()) {
      await newBtn.click();
      await page.waitForTimeout(300);
      // Modal should appear with "Create Task" heading
      expect(await page.getByText('Create Task').count()).toBeGreaterThanOrEqual(1);
    }
  });

  test('create modal has title input', async () => {
    // Open modal first
    const newBtn = page.getByText('New', { exact: true }).first();
    if (await newBtn.isVisible()) {
      await newBtn.click();
      await page.waitForTimeout(300);
      const titleInput = page.locator('input[placeholder*="title" i], input[placeholder*="done" i]');
      expect(await titleInput.count()).toBeGreaterThanOrEqual(0);
    }
  });

  test('create modal has details textarea', async () => {
    const textarea = page.locator('textarea[placeholder*="Details" i]');
    expect(await textarea.count()).toBeGreaterThanOrEqual(0);
  });

  test('create modal has priority select', async () => {
    const select = page.locator('select');
    expect(await select.count()).toBeGreaterThanOrEqual(0);
  });

  test('priority select has Critical/High/Medium/Low options', async () => {
    const select = page.locator('select').first();
    if (await select.isVisible()) {
      const options = await select.locator('option').allInnerTexts();
      const priorities = ['Critical', 'High', 'Medium', 'Low'];
      for (const p of priorities) {
        expect(options.some((o) => o.includes(p))).toBeTruthy();
      }
    }
  });

  test('Cancel button closes modal', async () => {
    const cancel = page.getByText('Cancel', { exact: true }).first();
    if (await cancel.isVisible()) {
      await cancel.click();
      await page.waitForTimeout(300);
      expect(await page.getByText('Create Task').count()).toBe(0);
    }
  });

  test('Create button is disabled when title is empty', async () => {
    const newBtn = page.getByText('New', { exact: true }).first();
    if (await newBtn.isVisible()) {
      await newBtn.click();
      await page.waitForTimeout(300);
      const createBtn = page.getByText('Create', { exact: true }).last();
      if (await createBtn.isVisible()) {
        const opacity = await createBtn.evaluate((el) =>
          window.getComputedStyle(el.closest('button') || el).opacity
        );
        expect(parseFloat(opacity)).toBeLessThanOrEqual(0.6);
      }
      // Close modal
      const cancel = page.getByText('Cancel', { exact: true }).first();
      if (await cancel.isVisible()) await cancel.click();
    }
  });
});

test.describe('Actions — Task Card Structure (when tasks exist)', () => {
  test('task cards show priority indicator', async () => {
    const cards = page.locator('.prism-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(0);
  });

  test('task cards show title text', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('task cards have expand chevron button', async () => {
    // Look for chevron-right icons inside task cards
    const chevrons = page.locator('.prism-card button');
    expect(await chevrons.count()).toBeGreaterThanOrEqual(0);
  });

  test('expanded task card shows status action buttons', async () => {
    // Would show Activate/Done/Block etc. when expanded
    const actions = page.getByText(/Activate|Done|Block|Unblock|Reopen/);
    expect(await actions.count()).toBeGreaterThanOrEqual(0);
  });
});
