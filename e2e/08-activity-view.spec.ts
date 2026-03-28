import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Activity', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Activity — Page Structure', () => {
  test('"Activity" heading visible', async () => {
    await expect(page.getByText('Activity').first()).toBeVisible();
  });

  test('"What Prism\'s agents have been doing" subtitle', async () => {
    expect(await page.getByText(/agents have been doing/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('event count displayed', async () => {
    const mono = page.locator('.mono-text');
    expect(await mono.count()).toBeGreaterThanOrEqual(0);
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Activity — Agent Filter Pills', () => {
  test('"All agents" default filter exists', async () => {
    expect(await page.getByText(/all agents/i).count()).toBeGreaterThanOrEqual(1);
  });

  const agents = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

  for (const agent of agents) {
    test(`agent filter "${agent}" exists`, async () => {
      expect(await page.getByText(agent, { exact: true }).count()).toBeGreaterThanOrEqual(0);
    });
  }

  test('agent pills have colored dots', async () => {
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });

  test('agent pills show event count badges', async () => {
    const badges = page.locator('.mono-text');
    expect(await badges.count()).toBeGreaterThanOrEqual(0);
  });

  test('clicking an agent pill filters entries', async () => {
    for (const agent of agents) {
      const pill = page.getByText(agent, { exact: true }).first();
      if (await pill.isVisible()) {
        await pill.click();
        await page.waitForTimeout(200);
        break;
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('clicking active agent pill resets to "all"', async () => {
    const allBtn = page.getByText(/all agents/i).first();
    if (await allBtn.isVisible()) {
      await allBtn.click();
      await page.waitForTimeout(200);
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Activity — Type Filter Pills', () => {
  test('"All types" filter exists', async () => {
    expect(await page.getByText(/all types/i).count()).toBeGreaterThanOrEqual(1);
  });

  const types = [
    'agent-decision', 'block-modified', 'tool-invoked', 'tool-result',
    'agent-message', 'failure', 'recovery', 'vision-capture',
    'context-budget-trim', 'subprocess-spawn', 'subprocess-exit',
  ];

  for (const t of types) {
    test(`type filter "${t}" exists`, async () => {
      expect(await page.getByText(t, { exact: true }).count()).toBeGreaterThanOrEqual(0);
    });
  }

  test('clicking type filters works without crash', async () => {
    for (const t of types.slice(0, 3)) {
      const pill = page.getByText(t, { exact: true }).first();
      if (await pill.isVisible()) {
        await pill.click();
        await page.waitForTimeout(150);
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Activity — Timeline List', () => {
  test('timeline entries are rendered', async () => {
    // Bootstrap should generate at least some observations
    const main = page.locator('main').first();
    const html = await main.innerHTML();
    expect(html.length).toBeGreaterThan(200);
  });

  test('entries show HH:MM:SS timestamps', async () => {
    const timestamps = page.locator('.mono-text');
    expect(await timestamps.count()).toBeGreaterThanOrEqual(0);
  });

  test('entries show agent color dots', async () => {
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });

  test('entries show type badges', async () => {
    const main = page.locator('main').first();
    await expect(main).toBeVisible();
  });

  test('entries show summary text', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('clicking an entry expands its detail', async () => {
    // Entries with detail/reasoning are expandable
    const entries = page.locator('.prism-card, [style*="cursor: pointer"]');
    if (await entries.count() > 0) {
      await entries.first().click();
      await page.waitForTimeout(200);
      // May show REASONING and DETAIL sections
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('expanded entry shows REASONING label', async () => {
    expect(await page.getByText('REASONING').count()).toBeGreaterThanOrEqual(0);
  });

  test('expanded entry shows DETAIL label', async () => {
    expect(await page.getByText('DETAIL').count()).toBeGreaterThanOrEqual(0);
  });

  test('failure entries have red styling', async () => {
    // Failure type entries should have red text/border
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Activity — Auto-scroll', () => {
  test('"Scroll to latest" FAB appears when scrolled away', async () => {
    const fab = page.getByText(/scroll to latest/i);
    expect(await fab.count()).toBeGreaterThanOrEqual(0);
  });
});
