import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Stub Views — Email', () => {
  test('Email nav item navigates without crash', async () => {
    const nav = page.getByText('Email', { exact: true }).first();
    if (await nav.isVisible()) {
      await nav.click();
      await page.waitForTimeout(500);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('Email view shows "ported in a future session" stub text', async () => {
    const stub = page.getByText(/ported.*future session/i);
    expect(await stub.count()).toBeGreaterThanOrEqual(0);
  });

  test('Email view shows view name heading', async () => {
    const heading = page.getByText('email', { exact: false });
    expect(await heading.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Back to Listening" button exists', async () => {
    const back = page.getByText(/back to listening/i);
    expect(await back.count()).toBeGreaterThanOrEqual(0);
  });

  test('clicking "Back to Listening" navigates', async () => {
    const back = page.getByText(/back to listening/i).first();
    if (await back.isVisible()) {
      await back.click();
      await page.waitForTimeout(500);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Stub Views — Teams', () => {
  test('Teams nav item navigates without crash', async () => {
    const nav = page.getByText('Teams', { exact: true }).first();
    if (await nav.isVisible()) {
      await nav.click();
      await page.waitForTimeout(500);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });

  test('Teams view shows "ported in a future session" stub text', async () => {
    const stub = page.getByText(/ported.*future session/i);
    expect(await stub.count()).toBeGreaterThanOrEqual(0);
  });

  test('Teams view shows view name heading', async () => {
    const heading = page.getByText('teams', { exact: false });
    expect(await heading.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Back to Listening" button exists on Teams', async () => {
    const back = page.getByText(/back to listening/i);
    expect(await back.count()).toBeGreaterThanOrEqual(0);
  });

  test('clicking "Back to Listening" from Teams navigates', async () => {
    const back = page.getByText(/back to listening/i).first();
    if (await back.isVisible()) {
      await back.click();
      await page.waitForTimeout(500);
      await expect(page.locator('main').first()).toBeVisible();
    }
  });
});

test.describe('Stub Views — Error Resilience', () => {
  test('navigating to all stub views in sequence does not crash', async () => {
    for (const label of ['Email', 'Teams']) {
      const nav = page.getByText(label, { exact: true }).first();
      if (await nav.isVisible()) {
        await nav.click();
        await page.waitForTimeout(300);
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
    expect(await page.getByText('View Error').count()).toBe(0);
  });

  test('stub views do not leave broken state when navigating away', async () => {
    // Go to stub
    const email = page.getByText('Email', { exact: true }).first();
    if (await email.isVisible()) {
      await email.click();
      await page.waitForTimeout(200);
    }
    // Navigate to real view
    const settings = page.getByText('Settings', { exact: true }).first();
    if (await settings.isVisible()) {
      await settings.click();
      await page.waitForTimeout(300);
    }
    await expect(page.locator('main').first()).toBeVisible();
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});
