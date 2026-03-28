import { defineConfig } from '@playwright/test';
import path from 'path';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: 0,
  /* Electron single-instance lock requires serial execution */
  workers: 1,
  fullyParallel: false,
  reporter: [
    ['html', { open: 'always', outputFolder: 'e2e-report' }],
    ['list'],
  ],
  use: {
    /* Capture EVERYTHING for the report */
    screenshot: 'on',              // screenshot after every test (pass or fail)
    trace: 'on',                   // full trace for every test (viewable in Playwright UI)
    video: 'on',                   // record video of every test
  },
  projects: [
    {
      name: 'electron',
      testMatch: '**/*.spec.ts',
    },
  ],
});
