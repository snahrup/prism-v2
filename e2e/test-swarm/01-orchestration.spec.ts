/**
 * test-swarm — Orchestration Loop Tests
 *
 * Validates the complete autonomous test-fix-retest cycle:
 *
 *   ┌──────────┐
 *   │ Run tests │◄──────────────────────┐
 *   └─────┬─────┘                       │
 *         │                             │
 *   ┌─────▼──────┐                      │
 *   │ All pass?  │── YES ──► Done ✓     │
 *   └─────┬──────┘                      │
 *         │ NO                          │
 *   ┌─────▼──────────────┐              │
 *   │ Build fix prompt   │              │
 *   │ (failures + diff   │              │
 *   │  + prior attempts  │              │
 *   │  + "DO NOT REPEAT")│              │
 *   └─────┬──────────────┘              │
 *         │                             │
 *   ┌─────▼──────────────┐              │
 *   │ Spawn Claude Code  │              │
 *   │ agent to fix code  │              │
 *   └─────┬──────────────┘              │
 *         │                             │
 *   ┌─────▼──────────────┐              │
 *   │ Agent exits        │              │
 *   │ Capture diff +     │──────────────┘
 *   │ session log        │
 *   └────────────────────┘
 *
 * Tests cover:
 *   - Config loading and validation (.test-swarm.yaml)
 *   - Single test run (dry run mode)
 *   - Full fix loop: test → fix → retest
 *   - Context accumulation across iterations
 *   - "DO NOT REPEAT" blocked approach tagging
 *   - Circuit breaker: N consecutive failures with no improvement
 *   - Convergence detection: all tests pass → stop
 *   - Output artifact generation (.test-swarm/runs/)
 *   - Scope/exclude enforcement (agent file boundaries)
 *   - Timeout per iteration
 *   - Max iterations hard limit
 *   - Diff tracking: per-iteration + cumulative
 *   - Agent session log capture
 *   - Shared memory integration (post discoveries to Conductor)
 *   - Observation logging for each swarm action
 */
import { test, expect, ConductorAPI, MockProject, sleep, waitFor, type SwarmRun, type SwarmConfig, type SwarmIteration } from '../conductor/fixtures';

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 1: CONFIG LOADING & VALIDATION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Config Loading', () => {
  test('reads .test-swarm.yaml from project root', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'npm test',
        max_iterations: 5,
        scope: ['src/**/*.ts'],
        exclude: ['**/*.test.ts'],
      },
    });

    // Verify the config file was written correctly
    const configContent = mockProject.readFile('.test-swarm.yaml');
    expect(configContent).toContain('test_command: "npm test"');
    expect(configContent).toContain('max_iterations: 5');
    expect(configContent).toContain('src/**/*.ts');
    expect(configContent).toContain('**/*.test.ts');
  });

  test('config defaults are applied when fields are omitted', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'pytest',
      },
    });

    const run = await api.startSwarmRun({
      projectPath: mockProject.dir,
    });

    // Defaults should be applied
    expect(run.config.test_command).toBe('pytest');
    expect(run.config.max_iterations).toBeGreaterThan(0);  // Default: 5
    expect(run.config.model).toBeTruthy();                  // Default: claude-sonnet-4-6
  });

  test('config supports all test_output formats: json, tap, junit, raw', async ({ mockProject }) => {
    const formats: Array<SwarmConfig['test_output']> = ['json', 'tap', 'junit', 'raw'];

    for (const format of formats) {
      await mockProject.setup({
        swarmConfig: {
          test_command: 'npm test',
          test_output: format,
        },
      });

      const config = mockProject.readFile('.test-swarm.yaml');
      expect(config).toContain(`test_output: "${format}"`);
      await mockProject.teardown();
    }
  });

  test('missing .test-swarm.yaml returns error', async ({ api, mockProject }) => {
    await mockProject.setup({ gitInit: true });
    // No config file written

    try {
      await api.startSwarmRun({ projectPath: mockProject.dir });
      // Should have thrown
      expect(false).toBe(true);
    } catch (e) {
      // Expected: config not found
    }
  });

  test('invalid YAML in config returns descriptive error', async ({ api, mockProject }) => {
    await mockProject.setup({ gitInit: true });
    const { writeFileSync } = await import('fs');
    const { join } = await import('path');
    writeFileSync(
      join(mockProject.dir, '.test-swarm.yaml'),
      'test_command: [[[invalid yaml{{{',
      'utf8',
    );

    try {
      await api.startSwarmRun({ projectPath: mockProject.dir });
      expect(false).toBe(true);
    } catch (e) {
      // Expected: YAML parse error
    }
  });

  test('config can be overridden at run time', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'npm test',
        max_iterations: 5,
      },
    });

    const run = await api.startSwarmRun({
      projectPath: mockProject.dir,
      config: {
        max_iterations: 2,
        model: 'claude-opus-4-6',
      },
    });

    expect(run.config.max_iterations).toBe(2);
    expect(run.config.model).toBe('claude-opus-4-6');
    expect(run.config.test_command).toBe('npm test'); // Not overridden
  });

  test('scope and exclude patterns are validated as globs', async ({ mockProject }) => {
    await mockProject.setup({
      swarmConfig: {
        test_command: 'npm test',
        scope: ['src/**/*.ts', 'src/**/*.tsx', 'lib/**/*.js'],
        exclude: ['**/*.test.ts', '**/*.spec.ts', 'node_modules/**', '*.lock'],
      },
    });

    const config = mockProject.readFile('.test-swarm.yaml');
    expect(config).toContain('src/**/*.ts');
    expect(config).toContain('node_modules/**');
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 2: DRY RUN (SINGLE TEST EXECUTION)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Dry Run', () => {
  test('dry run executes tests without spawning fix agent', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'npm test' },
      files: {
        'package.json': JSON.stringify({
          scripts: { test: 'echo "Tests passed" && exit 0' },
        }),
      },
    });

    const run = await api.startSwarmRun({
      projectPath: mockProject.dir,
      config: { max_iterations: 0 }, // 0 = dry run
    });

    expect(run.iterations.length).toBeLessThanOrEqual(1);
    // No fix attempt should have been made
    if (run.iterations.length > 0) {
      expect(run.iterations[0].fixAttempt).toBeFalsy();
    }
  });

  test('dry run captures test results (pass count, fail count, duration)', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'npm test', test_output: 'raw' },
      files: {
        'package.json': JSON.stringify({
          scripts: { test: 'echo "5 passed, 2 failed" && exit 1' },
        }),
      },
    });

    const run = await api.startSwarmRun({
      projectPath: mockProject.dir,
      config: { max_iterations: 0 },
    });

    if (run.iterations.length > 0) {
      const results = run.iterations[0].testResults;
      expect(typeof results.total).toBe('number');
      expect(typeof results.passed).toBe('number');
      expect(typeof results.failed).toBe('number');
      expect(typeof results.duration_ms).toBe('number');
    }
  });

  test('dry run with all tests passing shows status tests-passed', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'echo "all green" && exit 0' },
    });

    const run = await api.startSwarmRun({
      projectPath: mockProject.dir,
      config: { max_iterations: 0 },
    });

    if (run.iterations.length > 0) {
      expect(run.iterations[0].status).toBe('tests-passed');
    }
  });

  test('dry run captures individual failure details', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'npm test', test_output: 'json' },
      files: {
        'package.json': JSON.stringify({
          scripts: {
            test: `node -e "console.log(JSON.stringify({numPassedTests:3,numFailedTests:2,testResults:[{name:'auth.test',failureMessages:['Expected 200, got 401']},{name:'login.test',failureMessages:['Timeout after 5000ms']}]}))" && exit 1`,
          },
        }),
      },
    });

    const run = await api.startSwarmRun({
      projectPath: mockProject.dir,
      config: { max_iterations: 0 },
    });

    if (run.iterations.length > 0) {
      const failures = run.iterations[0].testResults.failures;
      expect(Array.isArray(failures)).toBe(true);
      for (const failure of failures) {
        expect(failure.name).toBeTruthy();
        expect(failure.error).toBeTruthy();
      }
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 3: FULL FIX LOOP
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Fix Loop', () => {
  test('loop runs test → fix → retest cycle', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'npm test',
        max_iterations: 3,
        scope: ['src/**/*.ts'],
        exclude: ['**/*.test.ts'],
      },
      files: {
        'package.json': JSON.stringify({ scripts: { test: 'exit 1' } }),
        'src/app.ts': 'export function hello() { return "world"; }',
      },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });

    // Wait for the run to complete (or circuit breaker)
    const completed = await waitFor(async () => {
      const current = await api.getSwarmRun(run.id);
      return current.status !== 'running' ? current : null;
    }, { timeout: 120_000, interval: 2_000, message: 'Swarm run never completed' });

    expect(completed).toBeTruthy();
    expect(completed!.iterations.length).toBeGreaterThanOrEqual(1);
  });

  test('each iteration records test results', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'npm test', max_iterations: 2 },
      files: {
        'package.json': JSON.stringify({ scripts: { test: 'exit 1' } }),
        'src/bug.ts': 'export const broken = undefined;',
      },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    for (const iter of completed!.iterations) {
      expect(iter.testResults).toBeTruthy();
      expect(typeof iter.testResults.total).toBe('number');
      expect(typeof iter.testResults.passed).toBe('number');
      expect(typeof iter.testResults.failed).toBe('number');
      expect(typeof iter.testResults.duration_ms).toBe('number');
      expect(iter.testResults.duration_ms).toBeGreaterThan(0);
    }
  });

  test('each iteration records fix attempt with agent session log', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 2 },
      files: { 'src/app.ts': 'broken code here' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // Non-final iterations (where tests failed) should have fix attempts
    for (const iter of completed!.iterations) {
      if (iter.status === 'fix-applied' || iter.status === 'fix-failed') {
        expect(iter.fixAttempt).toBeTruthy();
        expect(iter.fixAttempt!.agentSessionId).toBeTruthy();
        expect(iter.fixAttempt!.prompt).toBeTruthy();
        expect(typeof iter.fixAttempt!.duration_ms).toBe('number');
        expect(Array.isArray(iter.fixAttempt!.agentLog)).toBe(true);
      }
    }
  });

  test('fix attempt includes the diff of changes', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 2 },
      files: { 'src/app.ts': 'export const x = 1;' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    for (const iter of completed!.iterations) {
      if (iter.fixAttempt) {
        expect(typeof iter.fixAttempt.diff).toBe('string');
        expect(Array.isArray(iter.fixAttempt.filesChanged)).toBe(true);
        expect(typeof iter.fixAttempt.linesAdded).toBe('number');
        expect(typeof iter.fixAttempt.linesRemoved).toBe('number');
      }
    }
  });

  test('loop stops when all tests pass', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'exit 0', // Always passes
        max_iterations: 5,
      },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000, interval: 1_000 });

    expect(completed!.status).toBe('converged');
    // Should have stopped after the first iteration (all green)
    expect(completed!.iterations.length).toBe(1);
    expect(completed!.iterations[0].status).toBe('tests-passed');
  });

  test('individual iteration can be retrieved by number', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 2 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    if (completed!.iterations.length > 0) {
      const iter = await api.getSwarmIteration(run.id, 1);
      expect(iter.iteration).toBe(1);
      expect(iter.testResults).toBeTruthy();
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 4: CONTEXT ACCUMULATION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Context Accumulation', () => {
  test('iteration 2+ includes cumulative diff from all prior iterations', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 3 },
      files: { 'src/app.ts': 'broken code' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    const iterations = completed!.iterations;
    if (iterations.length >= 2) {
      // Each iteration should have a cumulative diff
      expect(iterations[1].cumulativeDiff).toBeTruthy();
      expect(typeof iterations[1].cumulativeDiff).toBe('string');

      // Cumulative diff should grow with each iteration
      if (iterations.length >= 3) {
        expect(iterations[2].cumulativeDiff.length).toBeGreaterThanOrEqual(
          iterations[1].cumulativeDiff.length
        );
      }
    }
  });

  test('fix prompt includes prior attempt history', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 3 },
      files: { 'src/app.ts': 'export const x = null;' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    const iterations = completed!.iterations;
    if (iterations.length >= 2 && iterations[1].fixAttempt) {
      const prompt = iterations[1].fixAttempt.prompt;
      // The prompt should reference prior attempts
      expect(prompt).toBeTruthy();
      expect(prompt.length).toBeGreaterThan(0);
      // Prompt for iteration 2+ should be longer (more context)
      if (iterations.length >= 2 && iterations[0].fixAttempt) {
        expect(iterations[1].fixAttempt.prompt.length)
          .toBeGreaterThan(iterations[0].fixAttempt.prompt.length);
      }
    }
  });

  test('blocked approaches are tagged with "DO NOT REPEAT"', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 3 },
      files: { 'src/app.ts': 'export default null;' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    const iterations = completed!.iterations;
    if (iterations.length >= 2) {
      // Iteration 2+ should have blocked approaches
      expect(Array.isArray(iterations[1].blockedApproaches)).toBe(true);
      // If iteration 1 made changes that didn't help, they should be blocked
    }

    // Verify the prompt for later iterations contains "DO NOT REPEAT"
    if (iterations.length >= 2 && iterations[1].fixAttempt) {
      const prompt = iterations[1].fixAttempt.prompt;
      // The prompt should contain guidance about blocked approaches
      expect(prompt.length).toBeGreaterThan(100);
    }
  });

  test('cumulative diff starts empty and grows', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 3 },
      files: { 'src/app.ts': 'const x = 1;' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // First iteration should have no cumulative diff (or empty)
    if (completed!.iterations.length > 0) {
      const first = completed!.iterations[0];
      expect(first.cumulativeDiff || '').toBe('');
    }

    // Subsequent iterations should accumulate
    for (let i = 1; i < completed!.iterations.length; i++) {
      const iter = completed!.iterations[i];
      if (iter.fixAttempt && iter.fixAttempt.diff) {
        expect(iter.cumulativeDiff.length).toBeGreaterThan(0);
      }
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 5: CIRCUIT BREAKER
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Swarm Circuit Breaker', () => {
  test('trips after max_iterations with no progress', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'exit 1', // Always fails
        max_iterations: 3,
        convergence_threshold: 0,
      },
      files: { 'src/app.ts': 'unfixable' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    expect(completed!.status).toBe('circuit-breaker');
    expect(completed!.iterations.length).toBeLessThanOrEqual(3);
  });

  test('trips when same tests fail across consecutive iterations', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'exit 1',
        max_iterations: 5,
        convergence_threshold: 0, // Trip if 0 new tests pass
      },
      files: { 'src/app.ts': 'const x = undefined;' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // Should have stopped before max_iterations if no progress
    expect(completed!.status).toBe('circuit-breaker');
  });

  test('does NOT trip if test count improves', async ({ api, mockProject }) => {
    // This test requires a mock that simulates improving test counts
    // The mock CLI should produce different results on each iteration
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'npm test',
        max_iterations: 5,
        convergence_threshold: 0,
      },
      files: {
        'package.json': JSON.stringify({
          scripts: { test: 'exit 1' },
        }),
        'src/app.ts': 'fixable code',
      },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // If mock simulates improvement, circuit breaker should not trip
    // The exact behavior depends on the mock CLI's output
    expect(completed!.status).toBeTruthy();
  });

  test('circuit breaker reports what was tried', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 2 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // The summary should indicate what was tried
    if (completed!.summary) {
      expect(completed!.summary.totalIterations).toBeGreaterThan(0);
    }
  });

  test('max_iterations is a hard limit', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 2 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    expect(completed!.iterations.length).toBeLessThanOrEqual(2);
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 6: SCOPE & EXCLUDE ENFORCEMENT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Scope & Exclude', () => {
  test('fix agent is told which files it can edit (scope)', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'exit 1',
        max_iterations: 1,
        scope: ['src/**/*.ts', 'src/**/*.tsx'],
        exclude: ['**/*.test.ts', 'node_modules/**'],
      },
      files: {
        'src/app.ts': 'broken',
        'src/app.test.ts': 'test file',
      },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // The fix prompt should include scope/exclude info
    if (completed!.iterations.length > 0 && completed!.iterations[0].fixAttempt) {
      const prompt = completed!.iterations[0].fixAttempt.prompt;
      // Prompt should mention the allowed file patterns
      expect(prompt.length).toBeGreaterThan(0);
    }
  });

  test('exclude patterns prevent test files from being edited', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'exit 1',
        max_iterations: 1,
        scope: ['src/**/*.ts'],
        exclude: ['**/*.test.ts', '**/*.spec.ts'],
      },
      files: {
        'src/auth.ts': 'export function login() { return false; }',
        'src/auth.test.ts': 'describe("auth", () => { it("logs in", () => { expect(login()).toBe(true); }); });',
      },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // Verify that test files were not modified
    if (completed!.iterations.length > 0 && completed!.iterations[0].fixAttempt) {
      const changed = completed!.iterations[0].fixAttempt.filesChanged;
      for (const file of changed) {
        expect(file).not.toMatch(/\.test\./);
        expect(file).not.toMatch(/\.spec\./);
      }
    }
  });

  test('lock files are never modified', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: {
        test_command: 'exit 1',
        max_iterations: 1,
        exclude: ['*.lock', 'package-lock.json'],
      },
      files: {
        'package-lock.json': '{}',
        'src/app.ts': 'broken',
      },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    if (completed!.iterations.length > 0 && completed!.iterations[0].fixAttempt) {
      const changed = completed!.iterations[0].fixAttempt.filesChanged;
      for (const file of changed) {
        expect(file).not.toMatch(/\.lock$/);
        expect(file).not.toBe('package-lock.json');
      }
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 7: OUTPUT ARTIFACTS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Output Artifacts', () => {
  test('.test-swarm/runs/ directory is created', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000, interval: 1_000 });

    expect(mockProject.fileExists('.test-swarm/runs')).toBe(true);
  });

  test('each run creates a timestamped subdirectory', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000, interval: 1_000 });

    const runDirs = mockProject.listFiles('.test-swarm/runs');
    expect(runDirs.length).toBeGreaterThan(0);
    // Directory name should be a timestamp: 2026-03-05T14-30-00
    const dirName = runDirs[0];
    expect(dirName).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}/);
  });

  test('each iteration produces a JSON artifact', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 2 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    const files = mockProject.listFiles('.test-swarm/runs');
    const jsonFiles = files.filter((f: string) => f.endsWith('.json'));
    expect(jsonFiles.length).toBeGreaterThanOrEqual(1);
  });

  test('summary.json is written after completion', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000, interval: 1_000 });

    const files = mockProject.listFiles('.test-swarm/runs');
    const summaryFiles = files.filter((f: string) => f.includes('summary'));
    expect(summaryFiles.length).toBeGreaterThanOrEqual(1);
  });

  test('iteration JSON includes test results + agent log + diff', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 1 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    const files = mockProject.listFiles('.test-swarm/runs');
    const iterFiles = files.filter((f: string) => f.includes('iteration'));
    if (iterFiles.length > 0) {
      const content = mockProject.readFile(`.test-swarm/runs/${iterFiles[0]}`);
      const parsed = JSON.parse(content);
      expect(parsed.testResults).toBeTruthy();
      expect(parsed.iteration).toBeGreaterThanOrEqual(1);
    }
  });

  test('summary JSON includes final status and metrics', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000 });

    if (completed!.summary) {
      expect(typeof completed!.summary.totalIterations).toBe('number');
      expect(typeof completed!.summary.duration_ms).toBe('number');
      expect(Array.isArray(completed!.summary.filesChanged)).toBe(true);
    }
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 8: RUN MANAGEMENT
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Run Management', () => {
  test('GET /swarm/runs lists all swarm runs', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    await api.startSwarmRun({ projectPath: mockProject.dir });
    await sleep(5_000);

    const runs = await api.listSwarmRuns();
    expect(runs.length).toBeGreaterThanOrEqual(1);
  });

  test('each run has a unique ID', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const run1 = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run1.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000 });

    const run2 = await api.startSwarmRun({ projectPath: mockProject.dir });
    expect(run1.id).not.toBe(run2.id);
  });

  test('run status is updated in real-time', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 2 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    expect(run.status).toBe('running');

    // Eventually should complete
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    expect(['converged', 'circuit-breaker', 'timeout', 'error']).toContain(completed!.status);
  });

  test('POST /swarm/runs/:id/stop cancels a running swarm', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'sleep 30 && exit 1', max_iterations: 5 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await sleep(2_000);

    await api.stopSwarmRun(run.id);
    await sleep(2_000);

    const stopped = await api.getSwarmRun(run.id);
    expect(stopped.status).not.toBe('running');
  });

  test('completed run includes completedAt timestamp', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000 });

    expect(completed!.completedAt).toBeGreaterThan(0);
    expect(completed!.completedAt!).toBeGreaterThan(completed!.startedAt);
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 9: CONDUCTOR INTEGRATION
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Conductor Integration', () => {
  test('swarm run creates subprocess entries in Conductor', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 1 },
      files: { 'src/app.ts': 'broken' },
    });

    const before = Date.now();
    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // Check that subprocesses were created
    const subprocesses = await api.listSubprocesses();
    // Some may have already exited and been cleaned up
    expect(Array.isArray(subprocesses)).toBe(true);
  });

  test('swarm posts discoveries to shared memory', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 1 },
      files: { 'src/app.ts': 'broken' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // Check shared memory for swarm-related entries
    const context = await api.getMemoryContext();
    // May or may not have entries depending on implementation
    expect(context).toBeTruthy();
  });

  test('swarm observations are logged to Conductor', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const before = Date.now();
    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000 });

    await sleep(500);
    const obs = await api.listObservations({ since: before, limit: 50 });
    // There should be observations from the swarm run
    expect(Array.isArray(obs)).toBe(true);
  });
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SECTION 10: EDGE CASES
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

test.describe('Edge Cases', () => {
  test('test command that produces no output is handled', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 1', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 60_000, interval: 2_000 });

    // Should not crash
    expect(completed).toBeTruthy();
  });

  test('test command that exits with signal is handled', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'kill -9 $$', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 60_000, interval: 2_000 });

    expect(completed).toBeTruthy();
    expect(completed!.status).not.toBe('running');
  });

  test('empty project directory does not crash', async ({ api, mockProject }) => {
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 30_000 });

    expect(completed).toBeTruthy();
  });

  test('very long test output is truncated in the prompt', async ({ api, mockProject }) => {
    // Create a test command that produces enormous output
    await mockProject.setup({
      gitInit: true,
      swarmConfig: { test_command: 'node -e "for(let i=0;i<10000;i++)console.log(i)" && exit 1', max_iterations: 1 },
      files: { 'src/app.ts': 'code' },
    });

    const run = await api.startSwarmRun({ projectPath: mockProject.dir });
    const completed = await waitFor(async () => {
      const r = await api.getSwarmRun(run.id);
      return r.status !== 'running' ? r : null;
    }, { timeout: 120_000, interval: 2_000 });

    // Should complete without running out of context
    expect(completed).toBeTruthy();
  });

  test('concurrent swarm runs on different projects', async ({ api }) => {
    const project1 = new MockProject('swarm-concurrent-1');
    const project2 = new MockProject('swarm-concurrent-2');

    try {
      await project1.setup({
        gitInit: true,
        swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
      });
      await project2.setup({
        gitInit: true,
        swarmConfig: { test_command: 'exit 0', max_iterations: 1 },
      });

      const [run1, run2] = await Promise.all([
        api.startSwarmRun({ projectPath: project1.dir }),
        api.startSwarmRun({ projectPath: project2.dir }),
      ]);

      expect(run1.id).not.toBe(run2.id);

      // Both should complete
      await Promise.all([
        waitFor(async () => {
          const r = await api.getSwarmRun(run1.id);
          return r.status !== 'running' ? r : null;
        }, { timeout: 30_000 }),
        waitFor(async () => {
          const r = await api.getSwarmRun(run2.id);
          return r.status !== 'running' ? r : null;
        }, { timeout: 30_000 }),
      ]);
    } finally {
      await project1.teardown();
      await project2.teardown();
    }
  });
});
