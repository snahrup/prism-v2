/**
 * SubprocessManager — Spawns and manages Claude Code CLI sessions in external repos.
 *
 * The chat orchestrator uses this to delegate actionable coding tasks to
 * autonomous Claude Code sessions running in target project directories.
 * Unlike v1's disconnected approach, subprocesses are wired into the full
 * context fabric: ObservationLog, AgentBus, and memory blocks.
 *
 * Subprocess lifecycle:
 *   spawn() → running → [sendMessage()] → exit/kill
 *
 * Communication: stdin/stdout pipes with interactive `claude --output-format stream-json`
 * Events: spawned, output, status-changed, exited — forwarded via IPC to renderer
 */
import { EventEmitter } from 'events';
import { spawn as cpSpawn, type ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import type { ObservationLog } from '../storage/observation-log';
import type { AgentBus } from '../bus/agent-bus';
import type { SubprocessInfo, SubprocessMessage, SpawnOptions, SubprocessStatus } from './types';

const MAX_CONCURRENT = 5;
const DEFAULT_TIMEOUT_MS = 10 * 60_000; // 10 minutes
const DEFAULT_MAX_TURNS = 25;
const KILL_GRACE_MS = 5_000;

interface ActiveSubprocess {
  info: SubprocessInfo;
  process: ChildProcess;
  stdoutBuffer: string;
  timeoutTimer?: ReturnType<typeof setTimeout>;
}

interface SubprocessManagerDeps {
  claudeCliPath: string;
  safeEnv: Record<string, string>;
  observationLog: ObservationLog;
  bus: AgentBus;
}

export class SubprocessManager extends EventEmitter {
  private subprocesses = new Map<string, ActiveSubprocess>();
  private claudeCliPath: string;
  private safeEnv: Record<string, string>;
  private observationLog: ObservationLog;
  private bus: AgentBus;

  constructor(deps: SubprocessManagerDeps) {
    super();
    this.setMaxListeners(20);
    this.claudeCliPath = deps.claudeCliPath;
    this.safeEnv = deps.safeEnv;
    this.observationLog = deps.observationLog;
    this.bus = deps.bus;
  }

  // ── Spawn ──────────────────────────────────────────────────────

  async spawn(options: SpawnOptions): Promise<SubprocessInfo> {
    // Validate
    if (this.subprocesses.size >= MAX_CONCURRENT) {
      throw new Error(`Max concurrent subprocesses (${MAX_CONCURRENT}) reached. Kill one first.`);
    }

    const repoPath = options.repo.replace(/^~/, process.env.USERPROFILE || process.env.HOME || '');
    if (!fs.existsSync(repoPath)) {
      throw new Error(`Repository path does not exist: ${repoPath}`);
    }

    const id = `sp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const repoName = path.basename(repoPath);
    const model = options.model || 'claude-sonnet-4-6';
    const maxTurns = options.maxTurns || DEFAULT_MAX_TURNS;
    const timeout = options.timeout || DEFAULT_TIMEOUT_MS;

    // Spawn claude CLI in interactive mode with structured JSON output.
    // The session stays alive for multi-turn conversation — both the
    // orchestrator and the user can send follow-up messages via stdin.
    const args = [
      '--output-format', 'stream-json',
      '--model', model,
      '--max-turns', String(maxTurns),
      '--verbose',
    ];

    const child = cpSpawn(this.claudeCliPath, args, {
      cwd: repoPath,
      env: { ...this.safeEnv, FORCE_COLOR: '0' },
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      windowsHide: true,
    });

    // Send initial task as first message once stdin is ready
    const initialPrompt = options.initialPrompt || options.task;
    if (child.stdin?.writable) {
      child.stdin.write(initialPrompt + '\n');
    }

    const info: SubprocessInfo = {
      id,
      repo: repoPath,
      repoName,
      task: options.task,
      status: 'spawning',
      pid: child.pid ?? null,
      spawnedAt: Date.now(),
      lastActivity: Date.now(),
      conversationLog: [],
      initiatedBy: 'orchestrator',
    };

    const active: ActiveSubprocess = {
      info,
      process: child,
      stdoutBuffer: '',
    };

    this.subprocesses.set(id, active);

    // Wire stdout — parse newline-delimited JSON
    child.stdout?.on('data', (chunk: Buffer) => {
      this._handleStdout(id, chunk.toString());
    });

    // Wire stderr — capture errors
    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString().trim();
      if (text) {
        this._addMessage(id, 'from-subprocess', text, 'error');
      }
    });

    // Wire exit
    child.on('exit', (code, signal) => {
      this._handleExit(id, code, signal);
    });

    child.on('error', (err) => {
      this._setStatus(id, 'errored');
      this.observationLog.failure('chat', `Subprocess ${id} spawn error: ${err.message}`, repoPath);
      this._addMessage(id, 'from-subprocess', `Spawn error: ${err.message}`, 'error');
    });

    // Set timeout
    active.timeoutTimer = setTimeout(() => {
      console.log(`[SubprocessManager] Subprocess ${id} timed out after ${timeout}ms`);
      this.kill(id);
    }, timeout);

    // Update status
    this._setStatus(id, 'running');

    // Log observation
    this.observationLog.agentDecision(
      'chat',
      `Spawned Claude Code session in ${repoName}: ${options.task}`,
      `User conversation led to actionable work in ${repoPath}. Spawning autonomous session.`,
    );

    // Notify bus
    this.bus.broadcast('chat', 'report', {
      kind: 'subprocess-spawned',
      subprocessId: id,
      repo: repoPath,
      repoName,
      task: options.task,
    });

    this.emit('subprocess:spawned', info);

    console.log(`[SubprocessManager] Spawned ${id} in ${repoPath} (PID: ${child.pid})`);
    return { ...info };
  }

  // ── Send Message ───────────────────────────────────────────────

  sendMessage(id: string, text: string): boolean {
    const active = this.subprocesses.get(id);
    if (!active || !active.process.stdin?.writable) return false;

    try {
      active.process.stdin.write(text + '\n');
      this._addMessage(id, 'to-subprocess', text, 'prompt');
      active.info.lastActivity = Date.now();

      this.observationLog.log({
        agentId: 'chat',
        type: 'agent-message',
        summary: `Orchestrator → subprocess ${active.info.repoName}: ${text.slice(0, 80)}`,
        detail: JSON.stringify({ subprocessId: id, message: text.slice(0, 500) }),
      });

      return true;
    } catch {
      return false;
    }
  }

  // ── Kill ───────────────────────────────────────────────────────

  kill(id: string): boolean {
    const active = this.subprocesses.get(id);
    if (!active) return false;

    // Clear timeout
    if (active.timeoutTimer) {
      clearTimeout(active.timeoutTimer);
      active.timeoutTimer = undefined;
    }

    const pid = active.process.pid;
    if (!pid) return false;

    try {
      // Try graceful kill first
      active.process.kill('SIGTERM');

      // Windows fallback: force kill after grace period
      setTimeout(() => {
        try {
          if (this.subprocesses.has(id)) {
            // Still running — force kill on Windows
            cpSpawn('taskkill', ['/F', '/PID', String(pid)], {
              shell: true,
              windowsHide: true,
            });
          }
        } catch { /* already dead */ }
      }, KILL_GRACE_MS);

      return true;
    } catch {
      return false;
    }
  }

  // ── Query ──────────────────────────────────────────────────────

  get(id: string): SubprocessInfo | undefined {
    const active = this.subprocesses.get(id);
    return active ? { ...active.info } : undefined;
  }

  list(statusFilter?: SubprocessStatus): SubprocessInfo[] {
    const all = Array.from(this.subprocesses.values()).map(a => ({ ...a.info }));
    if (statusFilter) return all.filter(s => s.status === statusFilter);
    return all;
  }

  getConversationLog(id: string, tail?: number): SubprocessMessage[] {
    const active = this.subprocesses.get(id);
    if (!active) return [];
    const log = active.info.conversationLog;
    if (tail && tail < log.length) return log.slice(-tail);
    return [...log];
  }

  // ── Shutdown ───────────────────────────────────────────────────

  async shutdownAll(): Promise<void> {
    const ids = Array.from(this.subprocesses.keys());
    if (ids.length === 0) return;

    console.log(`[SubprocessManager] Shutting down ${ids.length} subprocess(es)...`);
    for (const id of ids) {
      this.kill(id);
    }

    // Wait for exits (with timeout)
    await new Promise<void>((resolve) => {
      const check = setInterval(() => {
        if (this.subprocesses.size === 0) {
          clearInterval(check);
          resolve();
        }
      }, 200);

      // Hard deadline
      setTimeout(() => {
        clearInterval(check);
        resolve();
      }, KILL_GRACE_MS + 2_000);
    });
  }

  // ── Internal: stdout parsing ───────────────────────────────────

  private _handleStdout(id: string, chunk: string): void {
    const active = this.subprocesses.get(id);
    if (!active) return;

    active.stdoutBuffer += chunk;
    active.info.lastActivity = Date.now();

    // Process complete lines
    const lines = active.stdoutBuffer.split('\n');
    active.stdoutBuffer = lines.pop() || ''; // Keep incomplete line in buffer

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Try to parse as JSON (stream-json output)
      try {
        const parsed = JSON.parse(trimmed);
        this._handleParsedEvent(id, parsed);
      } catch {
        // Not JSON — treat as raw text output
        if (trimmed.length > 0) {
          this._addMessage(id, 'from-subprocess', trimmed, 'response');
        }
      }
    }
  }

  private _handleParsedEvent(id: string, event: Record<string, unknown>): void {
    const type = event.type as string;

    switch (type) {
      case 'assistant': {
        // Assistant text message
        const content = (event.message as string) || JSON.stringify(event);
        this._addMessage(id, 'from-subprocess', content, 'response');
        break;
      }
      case 'content_block_delta': {
        // Streaming text delta
        const delta = event.delta as Record<string, unknown> | undefined;
        if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
          this._addMessage(id, 'from-subprocess', delta.text, 'response');
        }
        break;
      }
      case 'tool_use': {
        const toolName = (event.name as string) || 'unknown';
        const toolInput = JSON.stringify(event.input || {}).slice(0, 200);
        this._addMessage(id, 'from-subprocess', `[Tool: ${toolName}] ${toolInput}`, 'tool-use');
        break;
      }
      case 'result': {
        const result = (event.result as string) || JSON.stringify(event);
        this._addMessage(id, 'from-subprocess', result, 'response');
        break;
      }
      case 'error': {
        const errorMsg = (event.error as string) || JSON.stringify(event);
        this._addMessage(id, 'from-subprocess', errorMsg, 'error');
        break;
      }
      case 'system': {
        const sysMsg = (event.message as string) || JSON.stringify(event);
        this._addMessage(id, 'from-subprocess', sysMsg, 'system');
        break;
      }
      default: {
        // Unknown event type — store raw
        const raw = JSON.stringify(event).slice(0, 300);
        this._addMessage(id, 'from-subprocess', raw, 'response');
        break;
      }
    }
  }

  // ── Internal: exit handling ────────────────────────────────────

  private _handleExit(id: string, code: number | null, signal: string | null): void {
    const active = this.subprocesses.get(id);
    if (!active) return;

    // Clear timeout
    if (active.timeoutTimer) {
      clearTimeout(active.timeoutTimer);
      active.timeoutTimer = undefined;
    }

    active.info.exitedAt = Date.now();
    active.info.exitCode = code;
    this._setStatus(id, 'exited');

    const reason = signal ? `signal ${signal}` : `exit code ${code}`;
    console.log(`[SubprocessManager] Subprocess ${id} (${active.info.repoName}) exited: ${reason}`);

    this.observationLog.agentDecision(
      'chat',
      `Subprocess in ${active.info.repoName} exited (${reason})`,
      `Claude Code session completed. ${active.info.conversationLog.length} messages exchanged.`,
    );

    this.emit('subprocess:exited', {
      id,
      exitCode: code,
      reason,
    });

    // Keep in map for a bit so UI can show final state, then clean up
    setTimeout(() => {
      this.subprocesses.delete(id);
    }, 60_000);
  }

  // ── Internal: helpers ──────────────────────────────────────────

  private _setStatus(id: string, status: SubprocessStatus): void {
    const active = this.subprocesses.get(id);
    if (!active) return;

    const from = active.info.status;
    if (from === status) return;

    active.info.status = status;
    this.emit('subprocess:status-changed', { id, from, to: status });
  }

  private _addMessage(
    id: string,
    direction: SubprocessMessage['direction'],
    content: string,
    type: SubprocessMessage['type'],
  ): void {
    const active = this.subprocesses.get(id);
    if (!active) return;

    const msg: SubprocessMessage = {
      id: `sm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      direction,
      content,
      type,
    };

    active.info.conversationLog.push(msg);

    // Cap log at 500 messages
    if (active.info.conversationLog.length > 500) {
      active.info.conversationLog = active.info.conversationLog.slice(-400);
    }

    this.emit('subprocess:output', {
      id,
      content,
      type,
      direction,
    });
  }
}
