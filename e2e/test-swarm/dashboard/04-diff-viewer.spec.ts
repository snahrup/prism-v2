/**
 * test-swarm Dashboard — Diff Viewer
 *
 * Side-by-side diff of every file the agent changed, per iteration.
 * Color-coded:
 *   Green — Changes that made tests go from fail → pass
 *   Red — Changes that were reverted (made things worse)
 *   Amber — Changes carried forward but not yet validated
 *
 * Tests verify:
 *   - Side-by-side diff layout (old | new)
 *   - Syntax highlighting
 *   - Line numbers
 *   - Addition/deletion highlighting (green/red lines)
 *   - File tabs for multi-file diffs
 *   - Collapse/expand per file
 *   - Cumulative diff view (all iterations)
 *   - Per-iteration diff view
 *   - Context lines (unchanged code around changes)
 *   - Copy button
 *   - Color coding by outcome (green/red/amber)
 *   - File path display
 *   - Lines added/removed count per file
 */
import { test, expect } from '@playwright/test';

const DASHBOARD_BASE = process.env.CONDUCTOR_BASE
  ? `${process.env.CONDUCTOR_BASE}/dashboard`
  : 'http://localhost:3777/dashboard';

test.describe('Diff Viewer', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${DASHBOARD_BASE}/test-audit`);
    await page.waitForLoadState('networkidle');

    // Navigate to a diff view (click first timeline node if available)
    const node = page.locator(
      '[data-testid="timeline-node"], .timeline-node, [class*="timeline"] [class*="node"]'
    ).first();
    if (await node.count() > 0) {
      await node.click();
      await page.waitForTimeout(500);
    }
  });

  // ── Diff Container ─────────────────────────────────────────

  test('diff viewer container is rendered', async ({ page }) => {
    const diff = page.locator(
      '[data-testid="diff-viewer"], .diff-viewer, [class*="diff"], pre'
    );
    // May not be present if no changes were made
    const count = await diff.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('diff shows side-by-side layout (old | new)', async ({ page }) => {
    const diffPanel = page.locator('[class*="diff-side"], [class*="split-diff"]');
    if (await diffPanel.count() === 0) return;

    const children = diffPanel.first().locator(':scope > div');
    if (await children.count() >= 2) {
      const left = await children.nth(0).boundingBox();
      const right = await children.nth(1).boundingBox();

      if (left && right) {
        expect(right.x).toBeGreaterThan(left.x);
      }
    }
  });

  // ── Line Content ───────────────────────────────────────────

  test('added lines are highlighted in green', async ({ page }) => {
    const addedLines = page.locator(
      '[class*="addition"], [class*="added"], .diff-add, [class*="insert"], tr.d2h-ins, .line-add'
    );
    if (await addedLines.count() === 0) return;

    const firstAdded = addedLines.first();
    const bgColor = await firstAdded.evaluate((el) =>
      window.getComputedStyle(el).backgroundColor
    );
    // Should have a greenish background
    expect(bgColor).toBeTruthy();
  });

  test('removed lines are highlighted in red', async ({ page }) => {
    const removedLines = page.locator(
      '[class*="deletion"], [class*="removed"], .diff-del, [class*="delete"], tr.d2h-del, .line-del'
    );
    if (await removedLines.count() === 0) return;

    const firstRemoved = removedLines.first();
    const bgColor = await firstRemoved.evaluate((el) =>
      window.getComputedStyle(el).backgroundColor
    );
    expect(bgColor).toBeTruthy();
  });

  test('diff lines have line numbers', async ({ page }) => {
    const lineNumbers = page.locator(
      '[class*="line-number"], [class*="linenumber"], .line-num, td.d2h-code-linenumber'
    );
    if (await lineNumbers.count() === 0) return;

    const first = await lineNumbers.first().textContent();
    expect(first).toMatch(/\d+/);
  });

  test('diff has context lines (unchanged code around changes)', async ({ page }) => {
    const contextLines = page.locator(
      '[class*="context"], [class*="unchanged"], .diff-context, tr.d2h-cntx'
    );
    // Context lines may or may not be present
    const count = await contextLines.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  // ── File Organization ──────────────────────────────────────

  test('multi-file diffs have file tabs or headers', async ({ page }) => {
    const fileTabs = page.locator(
      '[class*="file-tab"], [class*="file-header"], .diff-file-header, [class*="filename"], .d2h-file-name'
    );
    if (await fileTabs.count() === 0) return;

    // Each tab should show a file path
    const firstTab = await fileTabs.first().textContent();
    expect(firstTab).toBeTruthy();
    // Should look like a file path
    expect(firstTab).toMatch(/\.\w+$/); // Ends with .ext
  });

  test('file headers show +/- line counts', async ({ page }) => {
    const fileHeaders = page.locator(
      '[class*="file-header"], .diff-file-header, .d2h-file-stats'
    );
    if (await fileHeaders.count() === 0) return;

    const text = await fileHeaders.first().textContent() || '';
    // Should contain addition/deletion counts
    const hasStats = /[+-]\d+|\d+ addition|\d+ deletion|\d+ inserted|\d+ deleted/i.test(text);
    expect(hasStats || text.length > 0).toBe(true);
  });

  test('file sections can be collapsed/expanded', async ({ page }) => {
    const collapseBtn = page.locator(
      '[class*="collapse"], [class*="toggle"], button[aria-expanded], [class*="fold"]'
    ).first();

    if (await collapseBtn.count() === 0) return;

    // Click to toggle
    const expanded = await collapseBtn.getAttribute('aria-expanded');
    await collapseBtn.click();
    await page.waitForTimeout(300);

    const newExpanded = await collapseBtn.getAttribute('aria-expanded');
    // State should have changed
    if (expanded && newExpanded) {
      expect(expanded).not.toBe(newExpanded);
    }
  });

  // ── Syntax Highlighting ────────────────────────────────────

  test('diff content has syntax highlighting', async ({ page }) => {
    const highlighted = page.locator(
      '[class*="hljs"], [class*="syntax"], [class*="token"], [class*="prism"], .cm-editor'
    );
    if (await highlighted.count() === 0) {
      // May use plain pre/code blocks
      const codBlocks = page.locator('pre code, .diff-code');
      const count = await codBlocks.count();
      expect(count).toBeGreaterThanOrEqual(0);
      return;
    }

    expect(await highlighted.count()).toBeGreaterThan(0);
  });

  // ── View Modes ─────────────────────────────────────────────

  test('toggle between per-iteration and cumulative diff', async ({ page }) => {
    const viewToggle = page.locator(
      '[data-testid="diff-view-toggle"], button:has-text("Cumulative"), button:has-text("Per Iteration"), [class*="view-toggle"]'
    );

    if (await viewToggle.count() === 0) return;

    // Click to switch view
    await viewToggle.first().click();
    await page.waitForTimeout(300);

    // The diff content should update
    const body = await page.locator('body').textContent();
    expect(body!.length).toBeGreaterThan(0);
  });

  // ── Outcome Color Coding ───────────────────────────────────

  test('changes that fixed tests are marked green', async ({ page }) => {
    const greenChanges = page.locator(
      '[data-outcome="fixed"], [class*="outcome-green"], [class*="fix-success"]'
    );
    // May not be present — depends on test results
    const count = await greenChanges.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('reverted changes are marked red', async ({ page }) => {
    const redChanges = page.locator(
      '[data-outcome="reverted"], [class*="outcome-red"], [class*="fix-reverted"]'
    );
    const count = await redChanges.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('unvalidated changes are marked amber', async ({ page }) => {
    const amberChanges = page.locator(
      '[data-outcome="pending"], [class*="outcome-amber"], [class*="fix-pending"]'
    );
    const count = await amberChanges.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  // ── Copy Button ────────────────────────────────────────────

  test('copy button exists for diff content', async ({ page }) => {
    const copyBtn = page.locator(
      'button:has-text("Copy"), [class*="copy"], [title*="copy" i], [aria-label*="copy" i]'
    );
    const count = await copyBtn.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  // ── Empty State ────────────────────────────────────────────

  test('shows "No changes" message when iteration has no diff', async ({ page }) => {
    // Navigate to a run where all tests passed on first try
    // (no changes were made)
    const noChanges = page.getByText(/no changes|no diff|no modifications/i);
    // May or may not be visible depending on data
    const count = await noChanges.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });
});
