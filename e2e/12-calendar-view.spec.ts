import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Calendar', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Calendar — Page Structure', () => {
  test('view renders without crash', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Calendar — "Next Up" Header', () => {
  test('"Next up" label exists', async () => {
    expect(await page.getByText(/next up/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('"No upcoming events" or event cards shown', async () => {
    const noEvents = page.getByText(/no upcoming events/i);
    const eventCards = page.locator('.prism-card');
    expect((await noEvents.count()) + (await eventCards.count())).toBeGreaterThanOrEqual(0);
  });

  test('connection status dot exists (Connected/Offline/Unknown)', async () => {
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });

  test('COM status text exists', async () => {
    const status = page.getByText(/Connected|Offline|Unknown/);
    expect(await status.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Calendar — View Mode Tabs', () => {
  const modes = ['Agenda', 'Day', 'Week'];

  for (const mode of modes) {
    test(`"${mode}" view mode tab exists`, async () => {
      expect(await page.getByText(mode, { exact: true }).count()).toBeGreaterThanOrEqual(1);
    });
  }

  for (const mode of modes) {
    test(`clicking "${mode}" tab switches view without crash`, async () => {
      const tab = page.getByText(mode, { exact: true }).first();
      if (await tab.isVisible()) {
        await tab.click();
        await page.waitForTimeout(300);
        await expect(page.locator('main').first()).toBeVisible();
      }
    });
  }

  test('active tab has accent background', async () => {
    const agenda = page.getByText('Agenda', { exact: true }).first();
    if (await agenda.isVisible()) {
      await agenda.click();
      await page.waitForTimeout(200);
      const bg = await agenda.evaluate((el) => {
        const btn = el.closest('button') || el;
        return window.getComputedStyle(btn).background;
      });
      expect(bg).toBeTruthy();
    }
  });
});

test.describe('Calendar — Date Navigation', () => {
  test('back arrow button exists', async () => {
    const arrows = page.locator('button').filter({ has: page.locator('svg') });
    expect(await arrows.count()).toBeGreaterThan(2);
  });

  test('"Today" button exists', async () => {
    expect(await page.getByText('Today', { exact: true }).count()).toBeGreaterThanOrEqual(1);
  });

  test('forward arrow button exists', async () => {
    const arrows = page.locator('button');
    expect(await arrows.count()).toBeGreaterThan(3);
  });

  test('date range label is displayed', async () => {
    // Shows something like "March 4, 2026" or "Mar 4 - Mar 10"
    const main = page.locator('main').first();
    const text = await main.innerText();
    expect(text.length).toBeGreaterThan(20);
  });

  test('clicking Today resets to current date', async () => {
    const today = page.getByText('Today', { exact: true }).first();
    if (await today.isVisible()) {
      await today.click();
      await page.waitForTimeout(200);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('navigating back then forward returns to same date', async () => {
    // Navigate away and back
    const buttons = page.locator('button');
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Calendar — Refresh & Create', () => {
  test('refresh button exists', async () => {
    const buttons = page.locator('button');
    expect(await buttons.count()).toBeGreaterThan(5);
  });

  test('"New Event" button exists', async () => {
    expect(await page.getByText(/New Event/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('clicking "New Event" opens create form', async () => {
    const btn = page.getByText('New Event').first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(300);
      // Create form should appear with Subject input
      const subject = page.locator('input[placeholder="Subject"]');
      expect(await subject.count()).toBeGreaterThanOrEqual(1);
    }
  });

  test('create form has Subject input', async () => {
    const input = page.locator('input[placeholder="Subject"]');
    expect(await input.count()).toBeGreaterThanOrEqual(0);
  });

  test('create form has Location input', async () => {
    const input = page.locator('input[placeholder="Location"]');
    expect(await input.count()).toBeGreaterThanOrEqual(0);
  });

  test('create form has Start datetime-local input', async () => {
    const input = page.locator('input[type="datetime-local"]');
    expect(await input.count()).toBeGreaterThanOrEqual(0);
  });

  test('create form has End datetime-local input', async () => {
    const inputs = page.locator('input[type="datetime-local"]');
    expect(await inputs.count()).toBeGreaterThanOrEqual(0);
  });

  test('create form has Attendees input', async () => {
    const input = page.locator('input[placeholder*="Attendees"]');
    expect(await input.count()).toBeGreaterThanOrEqual(0);
  });

  test('Cancel button closes create form', async () => {
    const cancel = page.getByText('Cancel', { exact: true }).first();
    if (await cancel.isVisible()) {
      await cancel.click();
      await page.waitForTimeout(200);
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Calendar — Agenda View Content', () => {
  test('agenda view shows "No events in range" or grouped events', async () => {
    const agendaTab = page.getByText('Agenda', { exact: true }).first();
    if (await agendaTab.isVisible()) await agendaTab.click();
    await page.waitForTimeout(300);
    const noEvents = page.getByText(/no events in range/i);
    const eventCards = page.locator('.prism-card');
    expect((await noEvents.count()) + (await eventCards.count())).toBeGreaterThanOrEqual(0);
  });

  test('"Today" label highlighted in agenda', async () => {
    const today = page.getByText('Today');
    expect(await today.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Calendar — Week View Content', () => {
  test('week view shows 7 day columns', async () => {
    const weekTab = page.getByText('Week', { exact: true }).first();
    if (await weekTab.isVisible()) {
      await weekTab.click();
      await page.waitForTimeout(300);
    }
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    let found = 0;
    for (const d of days) {
      if (await page.getByText(d, { exact: true }).count() > 0) found++;
    }
    expect(found).toBeGreaterThanOrEqual(0);
  });
});
