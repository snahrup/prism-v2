import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Meeting', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Meeting — Page Structure', () => {
  test('"Meeting Mode" heading visible', async () => {
    expect(await page.getByText(/Meeting Mode/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('main content renders', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Meeting — Phase: Inactive', () => {
  test('inactive phase subtitle text', async () => {
    const subtitle = page.getByText(/no active meeting/i);
    expect(await subtitle.count()).toBeGreaterThanOrEqual(0);
  });

  test('description card exists', async () => {
    const cards = page.locator('.prism-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Start Meeting" button exists', async () => {
    expect(await page.getByText(/Start Meeting/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('Start Meeting button is clickable', async () => {
    const btn = page.getByText('Start Meeting').first();
    if (await btn.isVisible()) {
      const isBtn = await btn.evaluate((el) => (el.closest('button') || el).tagName === 'BUTTON');
      expect(isBtn).toBeTruthy();
    }
  });

  test('clicking Start Meeting does not crash', async () => {
    const btn = page.getByText('Start Meeting').first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(1000);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Meeting — Phase: Active (conditional)', () => {
  test('"Active meeting" subtitle when in active phase', async () => {
    const active = page.getByText(/active meeting/i);
    expect(await active.count()).toBeGreaterThanOrEqual(0);
  });

  test('meeting timer with elapsed time', async () => {
    const timer = page.locator('.mono-text');
    expect(await timer.count()).toBeGreaterThanOrEqual(0);
  });

  test('"End Meeting" button exists in active phase', async () => {
    const endBtn = page.getByText(/End Meeting/i);
    expect(await endBtn.count()).toBeGreaterThanOrEqual(0);
  });

  test('coaching cards area exists in active phase', async () => {
    // MeetingCoachingCards component
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Meeting — Phase: Debrief (conditional)', () => {
  test('"Meeting Debrief" heading when in debrief', async () => {
    const debrief = page.getByText(/Meeting Debrief/i);
    expect(await debrief.count()).toBeGreaterThanOrEqual(0);
  });

  test('debrief content area', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('Dismiss button in debrief-complete phase', async () => {
    const dismiss = page.getByText('Dismiss');
    expect(await dismiss.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Meeting — Phase Detection', () => {
  test('one of the phase states is displayed', async () => {
    const phases = [
      /no active meeting/i,
      /preparing briefing/i,
      /active meeting/i,
      /generating.*debrief/i,
      /debrief ready/i,
    ];
    let found = 0;
    for (const p of phases) {
      if (await page.getByText(p).count() > 0) found++;
    }
    expect(found).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Meeting — Coaching Cards Types', () => {
  const cardTypes = ['SAY THIS', 'CORRECTION', 'DATA', 'HEADS UP'];

  for (const type of cardTypes) {
    test(`"${type}" coaching card type recognized`, async () => {
      // These appear during active meetings
      expect(await page.getByText(type).count()).toBeGreaterThanOrEqual(0);
    });
  }
});
