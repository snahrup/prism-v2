/**
 * Playwright configuration for Conductor + test-swarm plugin tests.
 *
 * Unlike the Electron E2E suite (playwright.config.ts), these tests target:
 *   1. Conductor HTTP API (localhost:3777) — no browser needed, uses `request` context
 *   2. test-swarm orchestration loop — spawns mock subprocesses, verifies fix cycles
 *   3. test-swarm dashboard UI (localhost:3777/dashboard) — full browser tests
 *
 * Run:
 *   npx playwright test --config playwright.conductor.config.ts
 *   npx playwright test --config playwright.conductor.config.ts --project api
 *   npx playwright test --config playwright.conductor.config.ts --project dashboard
 */
import { defineConfig, devices } from '@playwright/test';

const CONDUCTOR_PORT = Number(process.env.CONDUCTOR_PORT || 3777);
const CONDUCTOR_BASE = `http://localhost:${CONDUCTOR_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,       // 2 min per test (subprocess spawns can be slow)
  expect: {
    timeout: 15_000,       // 15s for assertions (SSE events, convergence)
  },
  retries: process.env.CI ? 2 : 0,
  workers: 1,              // Serial — shared Conductor state between tests
  fullyParallel: false,
  reporter: [
    ['html', { open: 'never', outputFolder: 'conductor-report' }],
    ['list'],
    ['json', { outputFile: 'conductor-results.json' }],
  ],
  use: {
    baseURL: CONDUCTOR_BASE,
    screenshot: 'on',
    trace: 'on',
    video: 'on',
    extraHTTPHeaders: {
      'Content-Type': 'application/json',
      'X-Conductor-Test': 'true',
    },
  },
  projects: [
    // ── API-only tests (no browser) ──────────────────────────
    {
      name: 'api',
      testMatch: 'conductor/**/*.spec.ts',
      use: {
        // API tests use request context only — no page needed
        ...devices['Desktop Chrome'],
      },
    },
    // ── Orchestration loop tests ─────────────────────────────
    {
      name: 'swarm',
      testMatch: 'test-swarm/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
    // ── Dashboard UI tests (browser) ─────────────────────────
    {
      name: 'dashboard',
      testMatch: 'test-swarm/dashboard/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `${CONDUCTOR_BASE}/dashboard`,
      },
    },
    // ── Mobile dashboard responsive tests ────────────────────
    {
      name: 'dashboard-mobile',
      testMatch: 'test-swarm/dashboard/**/*.spec.ts',
      use: {
        ...devices['iPhone 14'],
        baseURL: `${CONDUCTOR_BASE}/dashboard`,
      },
    },
  ],
  // ── Web server: start Conductor before tests ─────────────────
  webServer: {
    command: process.env.CONDUCTOR_CMD || 'npx tsx src/conductor/index.ts',
    port: CONDUCTOR_PORT,
    timeout: 30_000,
    reuseExistingServer: !process.env.CI,
    env: {
      NODE_ENV: 'test',
      CONDUCTOR_PORT: String(CONDUCTOR_PORT),
      // Use in-memory SQLite for test isolation
      CONDUCTOR_DB_PATH: ':memory:',
      // Mock Claude CLI — don't actually spawn real sessions
      CONDUCTOR_MOCK_CLI: 'true',
    },
  },
});
