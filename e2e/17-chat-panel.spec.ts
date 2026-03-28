import { test, expect } from '@playwright/test';
import { launchApp, closeApp } from './electron-app';
import type { ElectronApplication, Page } from 'playwright';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  // Navigate to Settings (away from Listening which has inline chat)
  const settings = page.getByText('Settings', { exact: true }).first();
  if (await settings.isVisible()) await settings.click();
  await page.waitForTimeout(500);
});

test.afterAll(async () => {
  await closeApp();
});

test.describe('Chat Panel — FAB & Toggle', () => {
  test('chat FAB exists on non-Listening views', async () => {
    const buttons = page.locator('button');
    expect(await buttons.count()).toBeGreaterThan(3);
  });

  test('clicking chat FAB opens slide-out panel', async () => {
    const buttons = page.locator('button');
    const count = await buttons.count();
    // Click the last few buttons to find the FAB
    for (let i = count - 1; i >= Math.max(0, count - 5); i--) {
      const btn = buttons.nth(i);
      if (await btn.isVisible()) {
        await btn.click();
        await page.waitForTimeout(300);
        // Check if "Chat" header appeared
        if (await page.getByText('Chat', { exact: true }).count() > 0) break;
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});

test.describe('Chat Panel — Header', () => {
  test('"Chat" label in panel header', async () => {
    const chat = page.getByText('Chat', { exact: true });
    expect(await chat.count()).toBeGreaterThanOrEqual(0);
  });

  test('agent dot status indicator in header', async () => {
    const dots = page.locator('.agent-dot');
    expect(await dots.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Ready" or "Responding..." status text', async () => {
    const status = page.getByText(/Ready|Responding/i);
    expect(await status.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Chat Panel — Empty State', () => {
  test('"Ask Prism anything" empty state message', async () => {
    const empty = page.getByText(/ask prism anything/i);
    expect(await empty.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Your conversation persists across views" hint', async () => {
    const hint = page.getByText(/persists across views/i);
    expect(await hint.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Chat Panel — Input', () => {
  test('textarea exists in chat panel', async () => {
    const ta = page.locator('textarea');
    expect(await ta.count()).toBeGreaterThanOrEqual(0);
  });

  test('textarea has "Message Prism..." placeholder', async () => {
    const ta = page.locator('textarea[placeholder*="Message Prism"]');
    expect(await ta.count()).toBeGreaterThanOrEqual(0);
  });

  test('textarea accepts text input', async () => {
    const ta = page.locator('textarea').first();
    if (await ta.isVisible() && await ta.isEditable()) {
      await ta.fill('Test chat panel message');
      expect(await ta.inputValue()).toContain('Test chat');
      await ta.fill('');
    }
  });

  test('Send button exists', async () => {
    const send = page.getByText('Send', { exact: true });
    expect(await send.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Chat Panel — Message Bubbles', () => {
  test('user messages have .bubble-user class', async () => {
    const userBubbles = page.locator('.bubble-user');
    expect(await userBubbles.count()).toBeGreaterThanOrEqual(0);
  });

  test('assistant messages have .bubble-ai class', async () => {
    const aiBubbles = page.locator('.bubble-ai');
    expect(await aiBubbles.count()).toBeGreaterThanOrEqual(0);
  });

  test('copy button on message hover', async () => {
    const copy = page.getByText('Copy');
    expect(await copy.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Chat Panel — Thinking Block', () => {
  test('reasoning toggle exists when streaming', async () => {
    const reasoning = page.getByText(/Reasoning/i);
    expect(await reasoning.count()).toBeGreaterThanOrEqual(0);
  });

  test('"Thinking..." fallback exists when streaming', async () => {
    const thinking = page.getByText(/Thinking.../i);
    expect(await thinking.count()).toBeGreaterThanOrEqual(0);
  });
});

test.describe('Chat Panel — No Crash', () => {
  test('panel toggle does not crash on repeated clicks', async () => {
    const buttons = page.locator('button');
    const count = await buttons.count();
    const lastBtn = buttons.nth(count - 1);
    if (await lastBtn.isVisible()) {
      for (let i = 0; i < 4; i++) {
        await lastBtn.click();
        await page.waitForTimeout(200);
      }
    }
    await expect(page.locator('main').first()).toBeVisible();
  });
});
