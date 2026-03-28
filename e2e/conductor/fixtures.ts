/**
 * Conductor + test-swarm E2E Test Fixtures
 *
 * Provides:
 *   - ConductorAPI: typed HTTP client wrapping all Conductor endpoints
 *   - SSEClient: EventSource wrapper for real-time event assertions
 *   - MockProject: temp directory with configurable test setup
 *   - TestClock: deterministic timing for circuit breaker / timeout tests
 *   - retry/waitFor: polling utilities
 *   - Seed helpers: pre-populate sessions, messages, memory, observations
 */
import { test as base, expect, type APIRequestContext } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { randomUUID } from 'crypto';

// ── Constants ─────────────────────────────────────────────────
const CONDUCTOR_BASE = process.env.CONDUCTOR_BASE || 'http://localhost:3777';
const API = `${CONDUCTOR_BASE}/api`;

// ── Types ─────────────────────────────────────────────────────

export interface SubprocessInfo {
  id: string;
  repo: string;
  repoName: string;
  task: string;
  status: 'spawning' | 'running' | 'idle' | 'errored' | 'exited';
  pid: number | null;
  spawnedAt: number;
  exitedAt?: number;
  exitCode?: number | null;
  lastActivity: number;
  conversationLog: SubprocessMessage[];
  initiatedBy: 'orchestrator' | 'user';
}

export interface SubprocessMessage {
  id: string;
  timestamp: number;
  direction: 'to-subprocess' | 'from-subprocess';
  content: string;
  type: 'prompt' | 'response' | 'tool-use' | 'error' | 'system';
}

export interface SessionRegistration {
  sessionId: string;
  sessionName: string;
  project: string;
  branch?: string;
  pid: number;
  registeredAt: number;
  lastHeartbeat: number;
  status: 'active' | 'idle' | 'ended';
}

export interface MemoryBlock {
  label: string;
  value: string;
  updatedAt: number;
  updatedBy: string;
  version: number;
  charCount: number;
  schema?: {
    label: string;
    description: string;
    maxChars: number;
    owner: string;
    readers: string[];
    persistent: boolean;
  };
}

export interface ObservationEntry {
  id: string;
  timestamp: number;
  agentId: string;
  type: string;
  summary: string;
  detail: string;
  reasoning?: string;
}

export interface BusMessage {
  msgId: string;
  fromAgent: string;
  toAgent: string | null;
  type: string;
  priority: number;
  payload: unknown;
  status: string;
  createdAt: number;
}

export interface CrossSessionMessage {
  id: string;
  fromSessionId: string;
  fromSessionName?: string;
  toSessionId?: string;
  content: string;
  type: string;
  read: boolean;
  created: number;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  uptime: number;
  timestamp: number;
  version?: string;
}

export interface SwarmConfig {
  test_command: string;
  test_output?: 'json' | 'tap' | 'junit' | 'raw';
  max_iterations?: number;
  scope?: string[];
  exclude?: string[];
  model?: string;
  max_turns_per_iteration?: number;
  timeout_per_iteration_ms?: number;
  convergence_threshold?: number;
}

export interface SwarmIteration {
  iteration: number;
  timestamp: number;
  testResults: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
    duration_ms: number;
    failures: Array<{
      name: string;
      suite: string;
      error: string;
      stack?: string;
      file?: string;
      line?: number;
    }>;
  };
  fixAttempt?: {
    agentSessionId: string;
    prompt: string;
    diff: string;
    filesChanged: string[];
    linesAdded: number;
    linesRemoved: number;
    agentLog: Array<{
      role: 'user' | 'assistant' | 'tool';
      content: string;
      timestamp: number;
    }>;
    duration_ms: number;
  };
  cumulativeDiff: string;
  blockedApproaches: string[];
  status: 'tests-passed' | 'fix-applied' | 'fix-failed' | 'circuit-breaker';
}

export interface SwarmRun {
  id: string;
  startedAt: number;
  completedAt?: number;
  status: 'running' | 'converged' | 'circuit-breaker' | 'timeout' | 'error';
  config: SwarmConfig;
  iterations: SwarmIteration[];
  summary?: {
    totalIterations: number;
    testsFixed: number;
    filesChanged: string[];
    totalLinesChanged: number;
    duration_ms: number;
    convergenceRate: number;
  };
}

// ── Conductor API Client ──────────────────────────────────────

export class ConductorAPI {
  constructor(private request: APIRequestContext, private baseUrl = API) {}

  // ── Health ────────────────────────────────────────────────
  async health(): Promise<HealthResponse> {
    const res = await this.request.get(`${this.baseUrl}/health`);
    expect(res.ok()).toBeTruthy();
    return res.json();
  }

  // ── Subprocess Management ─────────────────────────────────

  async spawnSubprocess(options: {
    repo: string;
    task: string;
    initialPrompt?: string;
    model?: string;
    maxTurns?: number;
    timeout?: number;
  }): Promise<SubprocessInfo> {
    const res = await this.request.post(`${this.baseUrl}/subprocess/spawn`, {
      data: options,
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async listSubprocesses(status?: string): Promise<SubprocessInfo[]> {
    const url = status
      ? `${this.baseUrl}/subprocess?status=${status}`
      : `${this.baseUrl}/subprocess`;
    const res = await this.request.get(url);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.subprocesses ?? body;
  }

  async getSubprocess(id: string): Promise<SubprocessInfo> {
    const res = await this.request.get(`${this.baseUrl}/subprocess/${id}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async sendSubprocessMessage(id: string, text: string): Promise<{ sent: boolean }> {
    const res = await this.request.post(`${this.baseUrl}/subprocess/${id}/message`, {
      data: { text },
    });
    expect(res.ok()).toBeTruthy();
    return res.json();
  }

  async killSubprocess(id: string): Promise<{ killed: boolean }> {
    const res = await this.request.delete(`${this.baseUrl}/subprocess/${id}`);
    expect(res.ok()).toBeTruthy();
    return res.json();
  }

  async getSubprocessLog(id: string, tail?: number): Promise<SubprocessMessage[]> {
    const url = tail
      ? `${this.baseUrl}/subprocess/${id}/log?tail=${tail}`
      : `${this.baseUrl}/subprocess/${id}/log`;
    const res = await this.request.get(url);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.messages ?? body;
  }

  // ── Sessions ──────────────────────────────────────────────

  async registerSession(options: {
    sessionId?: string;
    project: string;
    branch?: string;
    pid: number;
  }): Promise<{ sessionId: string; sessionName: string }> {
    const res = await this.request.post(`${this.baseUrl}/sessions/register`, {
      data: options,
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async listSessions(status?: string): Promise<SessionRegistration[]> {
    const url = status
      ? `${this.baseUrl}/sessions?status=${status}`
      : `${this.baseUrl}/sessions`;
    const res = await this.request.get(url);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.sessions ?? body;
  }

  async getSessionByName(name: string): Promise<SessionRegistration> {
    const res = await this.request.get(`${this.baseUrl}/sessions/by-name/${name}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async heartbeat(sessionId: string): Promise<void> {
    const res = await this.request.post(`${this.baseUrl}/sessions/${sessionId}/heartbeat`);
    expect(res.ok()).toBeTruthy();
  }

  async endSession(sessionId: string): Promise<void> {
    const res = await this.request.delete(`${this.baseUrl}/sessions/${sessionId}`);
    expect(res.ok()).toBeTruthy();
  }

  // ── Messages ──────────────────────────────────────────────

  async postMessage(options: {
    content: string;
    type?: string;
    fromSession?: string;
    toSession?: string;
  }): Promise<{ id: string; delivered: boolean }> {
    const res = await this.request.post(`${this.baseUrl}/messages`, {
      data: options,
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async listMessages(options?: {
    agentId?: string;
    fromSession?: string;
    type?: string;
    limit?: number;
    since?: number;
  }): Promise<Array<BusMessage | CrossSessionMessage>> {
    const params = new URLSearchParams();
    if (options?.agentId) params.set('agentId', options.agentId);
    if (options?.fromSession) params.set('fromSession', options.fromSession);
    if (options?.type) params.set('type', options.type);
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.since) params.set('since', String(options.since));
    const url = `${this.baseUrl}/messages?${params}`;
    const res = await this.request.get(url);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.messages ?? body;
  }

  async getUnreadMessages(sessionId: string): Promise<CrossSessionMessage[]> {
    const res = await this.request.get(`${this.baseUrl}/messages/unread/${sessionId}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.messages ?? body;
  }

  // ── Memory (Shared) ──────────────────────────────────────

  async postMemory(options: {
    category: string;
    key: string;
    value: string;
    sourceProject?: string;
  }): Promise<{ id: string }> {
    const res = await this.request.post(`${this.baseUrl}/memory`, {
      data: options,
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async getMemoryContext(): Promise<Record<string, unknown>> {
    const res = await this.request.get(`${this.baseUrl}/memory/context`);
    expect(res.ok()).toBeTruthy();
    return res.json();
  }

  async searchMemory(query: string): Promise<unknown[]> {
    const res = await this.request.get(`${this.baseUrl}/memory/search?q=${encodeURIComponent(query)}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.results ?? body;
  }

  // ── Memory Blocks ─────────────────────────────────────────

  async listBlocks(): Promise<MemoryBlock[]> {
    const res = await this.request.get(`${this.baseUrl}/blocks`);
    expect(res.ok()).toBeTruthy();
    return res.json();
  }

  async getBlockHistory(label: string, limit = 50): Promise<unknown[]> {
    const res = await this.request.get(`${this.baseUrl}/blocks/${label}/history?limit=${limit}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data?.history ?? body.history ?? body;
  }

  async getRecentModifications(limit = 100): Promise<unknown[]> {
    const res = await this.request.get(`${this.baseUrl}/blocks/modifications?limit=${limit}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data?.modifications ?? body.modifications ?? body;
  }

  // ── Observations ──────────────────────────────────────────

  async listObservations(options?: {
    agent?: string;
    type?: string;
    limit?: number;
    since?: number;
  }): Promise<ObservationEntry[]> {
    const params = new URLSearchParams();
    if (options?.agent) params.set('agent', options.agent);
    if (options?.type) params.set('type', options.type);
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.since) params.set('since', String(options.since));
    const url = `${this.baseUrl}/observations?${params}`;
    const res = await this.request.get(url);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.observations ?? body;
  }

  async searchObservations(query: string, limit = 50): Promise<ObservationEntry[]> {
    const res = await this.request.get(
      `${this.baseUrl}/observations/search?q=${encodeURIComponent(query)}&limit=${limit}`
    );
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.results ?? body;
  }

  async getObservationStats(hours = 1): Promise<{
    byAgent: Record<string, number>;
    byType: Record<string, number>;
    total: number;
  }> {
    const res = await this.request.get(`${this.baseUrl}/observations/stats?hours=${hours}`);
    expect(res.ok()).toBeTruthy();
    return res.json();
  }

  // ── Tools ─────────────────────────────────────────────────

  async listTools(): Promise<Array<{
    name: string;
    description: string;
    category: string;
    enabled: boolean;
    healthy: boolean;
    permissions: string[];
    useCount: number;
  }>> {
    const res = await this.request.get(`${this.baseUrl}/tools`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data?.tools ?? body.tools ?? body;
  }

  async toggleTool(name: string, enabled?: boolean): Promise<{ name: string; enabled: boolean }> {
    const res = await this.request.post(`${this.baseUrl}/tools/${name}/toggle`, {
      data: enabled !== undefined ? { enabled } : {},
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  // ── Agents ────────────────────────────────────────────────

  async listAgents(): Promise<Array<{
    agentId: string;
    status: string;
    lastActivity: number;
    errorCount: number;
    circuitState: string;
    uptime: number;
  }>> {
    const res = await this.request.get(`${this.baseUrl}/agents`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.agents ?? body;
  }

  async getAgent(id: string): Promise<unknown> {
    const res = await this.request.get(`${this.baseUrl}/agents/${id}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async restartAgent(id: string): Promise<void> {
    const res = await this.request.post(`${this.baseUrl}/agents/${id}/restart`);
    expect(res.ok()).toBeTruthy();
  }

  // ── SSE Events ────────────────────────────────────────────

  async getEventsUrl(): Promise<string> {
    return `${this.baseUrl}/stream/events`;
  }

  // ── test-swarm specific ───────────────────────────────────

  async startSwarmRun(options: {
    projectPath: string;
    config?: Partial<SwarmConfig>;
  }): Promise<SwarmRun> {
    const res = await this.request.post(`${this.baseUrl}/swarm/start`, {
      data: options,
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async getSwarmRun(runId: string): Promise<SwarmRun> {
    const res = await this.request.get(`${this.baseUrl}/swarm/runs/${runId}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async listSwarmRuns(): Promise<SwarmRun[]> {
    const res = await this.request.get(`${this.baseUrl}/swarm/runs`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body.runs ?? body;
  }

  async getSwarmIteration(runId: string, iteration: number): Promise<SwarmIteration> {
    const res = await this.request.get(`${this.baseUrl}/swarm/runs/${runId}/iterations/${iteration}`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    return body.data ?? body;
  }

  async stopSwarmRun(runId: string): Promise<void> {
    const res = await this.request.post(`${this.baseUrl}/swarm/runs/${runId}/stop`);
    expect(res.ok()).toBeTruthy();
  }
}

// ── SSE Client ────────────────────────────────────────────────

export class SSEClient {
  private controller: AbortController | null = null;
  private events: Array<{ type: string; data: unknown; receivedAt: number }> = [];
  private listeners = new Map<string, Array<(data: unknown) => void>>();
  public connected = false;

  constructor(private url: string) {}

  async connect(): Promise<void> {
    this.controller = new AbortController();
    const response = await fetch(this.url, {
      signal: this.controller.signal,
      headers: { Accept: 'text/event-stream' },
    });

    if (!response.ok || !response.body) {
      throw new Error(`SSE connection failed: ${response.status}`);
    }

    this.connected = true;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    // Process stream in background
    (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          let currentEvent = '';
          let currentData = '';

          for (const line of lines) {
            if (line.startsWith('event: ')) {
              currentEvent = line.slice(7).trim();
            } else if (line.startsWith('data: ')) {
              currentData = line.slice(6).trim();
            } else if (line === '' && currentEvent && currentData) {
              // Event boundary
              let parsedData: unknown;
              try {
                parsedData = JSON.parse(currentData);
              } catch {
                parsedData = currentData;
              }

              const entry = { type: currentEvent, data: parsedData, receivedAt: Date.now() };
              this.events.push(entry);

              // Notify listeners
              const handlers = this.listeners.get(currentEvent) || [];
              for (const handler of handlers) {
                handler(parsedData);
              }
              const wildcardHandlers = this.listeners.get('*') || [];
              for (const handler of wildcardHandlers) {
                handler(entry);
              }

              currentEvent = '';
              currentData = '';
            }
          }
        }
      } catch (e) {
        if ((e as Error).name !== 'AbortError') {
          console.error('[SSEClient] Stream error:', e);
        }
      } finally {
        this.connected = false;
      }
    })();

    // Wait for the 'connected' event
    await this.waitForEvent('connected', 5_000);
  }

  on(eventType: string, handler: (data: unknown) => void): void {
    const handlers = this.listeners.get(eventType) || [];
    handlers.push(handler);
    this.listeners.set(eventType, handlers);
  }

  getEvents(type?: string): Array<{ type: string; data: unknown; receivedAt: number }> {
    if (type) return this.events.filter(e => e.type === type);
    return [...this.events];
  }

  getLastEvent(type: string): { type: string; data: unknown; receivedAt: number } | undefined {
    const filtered = this.events.filter(e => e.type === type);
    return filtered[filtered.length - 1];
  }

  clearEvents(): void {
    this.events = [];
  }

  async waitForEvent(
    type: string,
    timeoutMs = 10_000,
    predicate?: (data: unknown) => boolean,
  ): Promise<unknown> {
    // Check existing events first
    const existing = this.events.find(
      e => e.type === type && (!predicate || predicate(e.data))
    );
    if (existing) return existing.data;

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`SSE: Timed out waiting for event "${type}" after ${timeoutMs}ms`));
      }, timeoutMs);

      const handler = (data: unknown) => {
        if (!predicate || predicate(data)) {
          clearTimeout(timeout);
          // Remove this handler
          const handlers = this.listeners.get(type) || [];
          const idx = handlers.indexOf(handler);
          if (idx !== -1) handlers.splice(idx, 1);
          resolve(data);
        }
      };

      this.on(type, handler);
    });
  }

  async waitForEventCount(type: string, count: number, timeoutMs = 30_000): Promise<void> {
    const start = Date.now();
    while (this.getEvents(type).length < count) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(
          `SSE: Timed out waiting for ${count} "${type}" events ` +
          `(got ${this.getEvents(type).length}) after ${timeoutMs}ms`
        );
      }
      await sleep(100);
    }
  }

  disconnect(): void {
    this.controller?.abort();
    this.controller = null;
    this.connected = false;
  }
}

// ── Mock Project ──────────────────────────────────────────────

export class MockProject {
  public readonly dir: string;
  public readonly name: string;

  constructor(name?: string) {
    this.name = name || `test-project-${randomUUID().slice(0, 8)}`;
    this.dir = path.join(os.tmpdir(), 'conductor-tests', this.name);
  }

  /** Create the project directory with optional test files */
  async setup(options?: {
    files?: Record<string, string>;
    swarmConfig?: SwarmConfig;
    gitInit?: boolean;
  }): Promise<void> {
    fs.mkdirSync(this.dir, { recursive: true });

    // Write files
    if (options?.files) {
      for (const [filePath, content] of Object.entries(options.files)) {
        const fullPath = path.join(this.dir, filePath);
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, content, 'utf8');
      }
    }

    // Write .test-swarm.yaml
    if (options?.swarmConfig) {
      const yaml = this.configToYaml(options.swarmConfig);
      fs.writeFileSync(path.join(this.dir, '.test-swarm.yaml'), yaml, 'utf8');
    }

    // Initialize git repo
    if (options?.gitInit) {
      const { execSync } = await import('child_process');
      execSync('git init', { cwd: this.dir, stdio: 'pipe' });
      execSync('git add -A', { cwd: this.dir, stdio: 'pipe' });
      execSync('git commit -m "initial" --allow-empty', { cwd: this.dir, stdio: 'pipe' });
    }
  }

  /** Read a file from the project */
  readFile(filePath: string): string {
    return fs.readFileSync(path.join(this.dir, filePath), 'utf8');
  }

  /** Check if a file exists */
  fileExists(filePath: string): boolean {
    return fs.existsSync(path.join(this.dir, filePath));
  }

  /** List files matching a pattern */
  listFiles(subdir = '.'): string[] {
    const fullDir = path.join(this.dir, subdir);
    if (!fs.existsSync(fullDir)) return [];
    return fs.readdirSync(fullDir, { recursive: true }).map(String);
  }

  /** Clean up the project directory */
  async teardown(): Promise<void> {
    if (fs.existsSync(this.dir)) {
      fs.rmSync(this.dir, { recursive: true, force: true });
    }
  }

  private configToYaml(config: SwarmConfig): string {
    const lines: string[] = [];
    lines.push(`test_command: "${config.test_command}"`);
    if (config.test_output) lines.push(`test_output: "${config.test_output}"`);
    if (config.max_iterations) lines.push(`max_iterations: ${config.max_iterations}`);
    if (config.model) lines.push(`model: "${config.model}"`);
    if (config.max_turns_per_iteration) lines.push(`max_turns_per_iteration: ${config.max_turns_per_iteration}`);
    if (config.timeout_per_iteration_ms) lines.push(`timeout_per_iteration_ms: ${config.timeout_per_iteration_ms}`);
    if (config.convergence_threshold !== undefined) lines.push(`convergence_threshold: ${config.convergence_threshold}`);
    if (config.scope?.length) {
      lines.push('scope:');
      for (const s of config.scope) lines.push(`  - "${s}"`);
    }
    if (config.exclude?.length) {
      lines.push('exclude:');
      for (const e of config.exclude) lines.push(`  - "${e}"`);
    }
    return lines.join('\n') + '\n';
  }
}

// ── Polling / Wait Utilities ──────────────────────────────────

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function waitFor<T>(
  fn: () => Promise<T>,
  options: {
    timeout?: number;
    interval?: number;
    message?: string;
  } = {},
): Promise<T> {
  const { timeout = 15_000, interval = 500, message = 'Condition not met' } = options;
  const start = Date.now();

  while (true) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (e) {
      if (Date.now() - start > timeout) {
        throw new Error(`${message}: ${(e as Error).message} (after ${timeout}ms)`);
      }
    }

    if (Date.now() - start > timeout) {
      throw new Error(`${message} (timed out after ${timeout}ms)`);
    }

    await sleep(interval);
  }
}

export async function retry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  delayMs = 1000,
): Promise<T> {
  let lastError: Error | undefined;
  for (let i = 0; i <= maxRetries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e as Error;
      if (i < maxRetries) await sleep(delayMs);
    }
  }
  throw lastError;
}

// ── Seed Helpers ──────────────────────────────────────────────

export async function seedSessions(
  api: ConductorAPI,
  count: number,
): Promise<Array<{ sessionId: string; sessionName: string }>> {
  const sessions: Array<{ sessionId: string; sessionName: string }> = [];
  for (let i = 0; i < count; i++) {
    const result = await api.registerSession({
      project: `test-project-${i}`,
      pid: 10000 + i,
      branch: `feature-${i}`,
    });
    sessions.push(result);
  }
  return sessions;
}

export async function seedMessages(
  api: ConductorAPI,
  sessionId: string,
  count: number,
): Promise<void> {
  for (let i = 0; i < count; i++) {
    await api.postMessage({
      content: `Test message ${i}: ${randomUUID()}`,
      type: i % 3 === 0 ? 'alert' : i % 3 === 1 ? 'discovery' : 'info',
      fromSession: sessionId,
    });
  }
}

export async function seedMemory(
  api: ConductorAPI,
  entries: Array<{ category: string; key: string; value: string }>,
): Promise<void> {
  for (const entry of entries) {
    await api.postMemory({ ...entry, sourceProject: 'test' });
  }
}

// ── Custom Test Fixture ───────────────────────────────────────

type ConductorFixtures = {
  api: ConductorAPI;
  sse: SSEClient;
  mockProject: MockProject;
};

export const test = base.extend<ConductorFixtures>({
  api: async ({ request }, use) => {
    const api = new ConductorAPI(request);
    await use(api);
  },

  sse: async ({}, use) => {
    const sse = new SSEClient(`${API}/stream/events`);
    await use(sse);
    sse.disconnect();
  },

  mockProject: async ({}, use) => {
    const project = new MockProject();
    await use(project);
    await project.teardown();
  },
});

export { expect } from '@playwright/test';
