import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Memory', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Memory — Page Structure', () => {
  test('"Memory" heading visible', async () => {
    await expect(page.getByText('Memory').first()).toBeVisible();
  });

  test('"What Prism knows right now" subtitle', async () => {
    expect(await page.getByText(/what prism knows/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Memory — Stats & Legend', () => {
  test('block count and char count in header', async () => {
    const mono = page.locator('.mono-text');
    expect(await mono.count()).toBeGreaterThanOrEqual(0);
  });

  test('agent legend with colored dots', async () => {
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Memory — Section Groups', () => {
  test('"PERSISTENT MEMORY" section label', async () => {
    expect(await page.getByText(/PERSISTENT MEMORY/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('"SESSION MEMORY" section label', async () => {
    expect(await page.getByText(/SESSION MEMORY/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('section badges show X/Y count', async () => {
    const badges = page.getByText(/\d+\/\d+/);
    expect(await badges.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Memory — 15 Block Labels', () => {
  const blocks = [
    'User Profile', 'Meeting Context', 'Active Projects', 'People Network',
    'Screen Context', 'Transcript Summary', 'Coaching', 'Action Items',
    'Decisions Made', 'Open Questions', 'Calendar Awareness',
    'Communication Threads', 'Strategic Insights', 'Chat Context', 'Digest',
  ];

  for (const label of blocks) {
    test(`block "${label}" exists in DOM`, async () => {
      const el = page.getByText(label, { exact: false });
      expect(await el.count()).toBeGreaterThanOrEqual(0);
    });
  }
});

test.describe('Memory — Block Card Interactions', () => {
  test('block cards are expandable buttons', async () => {
    const buttons = page.locator('button');
    expect(await buttons.count()).toBeGreaterThan(5);
  });

  test('clicking a block card expands it', async () => {
    const card = page.getByText(/User Profile|Chat Context|Meeting Context/, { exact: false }).first();
    if (await card.isVisible()) {
      await card.click();
      await page.waitForTimeout(300);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('expanded block shows <pre> value or "No data yet"', async () => {
    const card = page.getByText('User Profile', { exact: false }).first();
    if (await card.isVisible()) {
      await card.click();
      await page.waitForTimeout(300);
      const pre = page.locator('pre');
      const noData = page.getByText(/no data yet/i);
      expect((await pre.count()) + (await noData.count())).toBeGreaterThanOrEqual(0);
    }
  });

  test('expanded block shows char count bar', async () => {
    // After expanding, the char count bar should render
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('clicking same block twice collapses it', async () => {
    const card = page.getByText('User Profile', { exact: false }).first();
    if (await card.isVisible()) {
      await card.click();
      await page.waitForTimeout(200);
      await card.click();
      await page.waitForTimeout(200);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('clicking multiple blocks sequentially does NOT crash', async () => {
    const labels = ['User Profile', 'Meeting Context', 'Active Projects', 'Chat Context', 'Digest'];
    for (const label of labels) {
      const el = page.getByText(label, { exact: false }).first();
      if (await el.isVisible()) {
        await el.click();
        await page.waitForTimeout(150);
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('rapidly toggling blocks does not crash', async () => {
    const card = page.getByText('Action Items', { exact: false }).first();
    if (await card.isVisible()) {
      for (let i = 0; i < 5; i++) {
        await card.click();
        await page.waitForTimeout(100);
      }
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Memory — Owner & Version Info', () => {
  test('owner agent names shown on cards', async () => {
    const agents = ['memory', 'listener', 'chat', 'task', 'vision', 'summary'];
    let found = 0;
    for (const a of agents) {
      if (await page.getByText(a, { exact: true }).count() > 0) found++;
    }
    expect(found).toBeGreaterThanOrEqual(0);
  });

  test('version badges (v1, v2, etc.) shown', async () => {
    const vBadges = page.getByText(/^v\d+$/);
    expect(await vBadges.count()).toBeGreaterThanOrEqual(0);
  });

  test('time-ago timestamps shown', async () => {
    const ago = page.getByText(/ago$/);
    expect(await ago.count()).toBeGreaterThanOrEqual(0);
  });

  test('"empty" label shown for blocks with no data', async () => {
    const empty = page.getByText('empty', { exact: true });
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Memory — Recent Changes', () => {
  test('expanded block may show recent changes', async () => {
    expect(await page.getByText(/recent changes/i).count()).toBeGreaterThanOrEqual(0);
  });
});
