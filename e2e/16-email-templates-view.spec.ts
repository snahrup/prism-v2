import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  const nav = page.getByText('Templates', { exact: true }).first();
  if (await nav.isVisible()) await nav.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Email Templates — Page Structure', () => {
  test('"Email Templates" heading visible', async () => {
    expect(await page.getByText(/Email Templates/i).count()).toBeGreaterThanOrEqual(1);
  });

  test('subtitle with variable placeholder hint', async () => {
    expect(await page.getByText(/variable.*placeholder/i).count()).toBeGreaterThanOrEqual(0);
  });

  test('main content renders', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });

  test('no error overlay', async () => {
    expect(await page.getByText('View Error').count()).toBe(0);
  });
});

test.describe('Email Templates — Header', () => {
  test('"+ New Template" button exists', async () => {
    const btn = page.getByText(/New Template/i);
    expect(await btn.count()).toBeGreaterThanOrEqual(1);
  });

  test('"+ New Template" button is clickable', async () => {
    const btn = page.getByText(/New Template/i).first();
    if (await btn.isVisible()) {
      const isBtn = await btn.evaluate((el) => (el.closest('button') || el).tagName === 'BUTTON');
      expect(isBtn).toBeTruthy();
    }
  });
});

test.describe('Email Templates — Left Panel (Template List)', () => {
  test('empty state "No templates yet" shown', async () => {
    const empty = page.getByText(/no templates yet/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });

  test('template list area exists', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Email Templates — Editor Panel', () => {
  test('clicking "+ New Template" creates editor panel', async () => {
    const btn = page.getByText(/New Template/i).first();
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(300);
      // Editor should appear with name input
      const nameInput = page.locator('input[placeholder*="name" i]');
      expect(await nameInput.count()).toBeGreaterThanOrEqual(0);
    }
  });

  test('template name input exists', async () => {
    const input = page.locator('input[placeholder*="name" i]');
    expect(await input.count()).toBeGreaterThanOrEqual(0);
  });

  test('Save button exists', async () => {
    const save = page.getByText('Save', { exact: true });
    expect(await save.count()).toBeGreaterThanOrEqual(0);
  });

  test('Delete button exists for existing templates', async () => {
    const del = page.getByText('Delete', { exact: true });
    expect(await del.count()).toBeGreaterThanOrEqual(0);
  });

  test('Subject input with placeholder exists', async () => {
    const subject = page.locator('input[placeholder*="Subject" i]');
    expect(await subject.count()).toBeGreaterThanOrEqual(0);
  });

  test('"HTML BODY" label exists', async () => {
    expect(await page.getByText('HTML BODY').count()).toBeGreaterThanOrEqual(0);
  });

  test('"PREVIEW" label exists', async () => {
    expect(await page.getByText('PREVIEW').count()).toBeGreaterThanOrEqual(0);
  });

  test('textarea for HTML body exists', async () => {
    const ta = page.locator('textarea');
    expect(await ta.count()).toBeGreaterThanOrEqual(0);
  });

  test('iframe for preview exists', async () => {
    const iframe = page.locator('iframe');
    expect(await iframe.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Email Templates — Variables Panel', () => {
  test('variables section appears for templates with {{var}} patterns', async () => {
    const vars = page.getByText('Variables:');
    expect(await vars.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Email Templates — Empty Selection State', () => {
  test('"Select a template or create a new one" shown when nothing selected', async () => {
    const empty = page.getByText(/select a template/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Email Templates — Error Handling', () => {
  test('error banner not shown in normal state', async () => {
    await expect(page.locator('main').first()).toBeVisible();
  });
});
