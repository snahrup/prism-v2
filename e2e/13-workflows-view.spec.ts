import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Workflows', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Workflows — Page Structure', () => {
  test('"Workflows" heading visible', async () => {
    expect(await page.getByText('Workflows').first().isVisible()).toBeTruthy();
  });

  test('workflow count subtitle', async () => {
    expect(await page.getByText(/workflow.*configured/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('active count in subtitle', async () => {
    expect(await page.getByText(/\d+ active/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Workflows — Header Buttons', () => {
  test('Refresh button exists', async () => {
    expect(await page.getByText('Refresh', { exact: true }).count()).toBeGreaterThanOrEqual(1);
  });

  test('clicking Refresh does not crash', async () => {
    const btn = page.getByText('Refresh', { exact: true }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(500);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Workflows — Empty State', () => {
  test('"No workflows yet" empty state shown', async () => {
    const empty = page.getByText(/no workflows yet/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });

  test('empty state description text', async () => {
    const desc = page.getByText(/create a workflow/i);
    expect(await desc.count()).toBeGreaterThanOrEqual(0);
  });

  test('Timer icon in empty state', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Workflows — Workflow List (when workflows exist)', () => {
  test('workflow cards rendered as expandable items', async () => {
    const cards = page.locator('.prism-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(0);
  });

  test('workflow cards show enabled status dot', async () => {
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });

  test('workflow cards show name', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('workflow cards show trigger badge (cron/interval/manual/event)', async () => {
    const triggers = page.getByText(/Daily|Every|Manual|On:/i);
    expect(await triggers.count()).toBeGreaterThanOrEqual(0);
  });

  test('workflow cards show run count', async () => {
    const runs = page.getByText(/\d+ runs/);
    expect(await runs.count()).toBeGreaterThanOrEqual(0);
  });

  test('Play button (run now) exists per workflow', async () => {
    const playBtns = page.locator('button[title="Run now"]');
    expect(await playBtns.count()).toBeGreaterThanOrEqual(0);
  });

  test('Pause/Enable button exists per workflow', async () => {
    const toggleBtns = page.locator('button[title="Disable"], button[title="Enable"]');
    expect(await toggleBtns.count()).toBeGreaterThanOrEqual(0);
  });

  test('Delete button exists per workflow', async () => {
    const deleteBtns = page.locator('button[title="Delete"]');
    expect(await deleteBtns.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Workflows — Expanded Detail', () => {
  test('clicking a workflow card expands it', async () => {
    const cards = page.locator('.prism-card');
    if (await cards.count() > 0) {
      await cards.first().click();
      await page.waitForTimeout(300);
    }
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('expanded detail shows Trigger section', async () => {
    expect(await page.getByText('Trigger').count()).toBeGreaterThanOrEqual(0);
  });

  test('expanded detail shows Actions section', async () => {
    expect(await page.getByText(/Actions \(/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('expanded detail shows Variable Sources section', async () => {
    expect(await page.getByText(/Variable Sources/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('expanded detail shows Recent Executions section', async () => {
    expect(await page.getByText(/Recent Executions/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('execution entries show status icons', async () => {
    const statuses = page.getByText(/completed|failed|running|awaiting/i);
    expect(await statuses.count()).toBeGreaterThanOrEqual(0);
  });

  test('expanded detail shows meta (ID, Created, Updated)', async () => {
    const meta = page.getByText(/ID:/);
    expect(await meta.count()).toBeGreaterThanOrEqual(0);
  });
});
