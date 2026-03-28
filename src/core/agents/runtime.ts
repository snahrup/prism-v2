// ── AgentSupervisor — lifecycle manager for all Prism agents ────
// Handles: registration, start/stop, health polling, auto-restart
// with backoff, and health persistence to SQLite.

import { EventEmitter } from 'events';
import type Database from 'better-sqlite3';
import type { AgentId, AgentStatus, AgentHealth } from '../../shared/agent-types';
import type { AgentBus } from '../bus/agent-bus';
import type { BaseAgent } from './base-agent';

// ── Restart Tracking ────────────────────────────────────────────

interface RestartWindow {
  count: number;
  windowStart: number;
}

// ── AgentSupervisor ─────────────────────────────────────────────

export class AgentSupervisor extends EventEmitter {
  private agents = new Map<AgentId, BaseAgent>();
  private healthPollInterval: ReturnType<typeof setInterval> | null = null;
  private restartCounts = new Map<AgentId, RestartWindow>();
  private consecutiveUnhealthy = new Map<AgentId, number>();

  private readonly bus: AgentBus;
  private readonly db: Database.Database;

  // Prepared statements
  private readonly stmtUpsertHealth: Database.Statement;
  private readonly stmtUpdateHealth: Database.Statement;
  private readonly stmtGetHealth: Database.Statement;

  private static readonly HEALTH_POLL_MS = 30_000;
  private static readonly MAX_RESTARTS_PER_WINDOW = 3;
  private static readonly RESTART_WINDOW_MS = 600_000; // 10 min

  constructor({ bus, db }: { bus: AgentBus; db: Database.Database }) {
    super();
    this.bus = bus;
    this.db = db;

    // Prepare statements for health persistence
    this.stmtUpsertHealth = this.db.prepare(`
      INSERT INTO agent_health (agent_id, status, last_activity, error_count, circuit_state, circuit_opened_at, queries_total, queries_failed, avg_response_ms, started_at)
      VALUES (@agentId, @status, @lastActivity, @errorCount, @circuitState, @circuitOpenedAt, @queriesTotal, @queriesFailed, @avgResponseMs, @startedAt)
      ON CONFLICT(agent_id) DO UPDATE SET
        status = @status,
        last_activity = @lastActivity,
        error_count = @errorCount,
        circuit_state = @circuitState,
        circuit_opened_at = @circuitOpenedAt,
        queries_total = @queriesTotal,
        queries_failed = @queriesFailed,
        avg_response_ms = @avgResponseMs,
        started_at = @startedAt
    `);

    this.stmtUpdateHealth = this.db.prepare(`
      UPDATE agent_health SET
        status = @status,
        last_activity = @lastActivity,
        error_count = @errorCount,
        circuit_state = @circuitState,
        circuit_opened_at = @circuitOpenedAt,
        queries_total = @queriesTotal,
        queries_failed = @queriesFailed,
        avg_response_ms = @avgResponseMs,
        started_at = @startedAt
      WHERE agent_id = @agentId
    `);

    this.stmtGetHealth = this.db.prepare(
      `SELECT agent_id, status, last_activity, error_count, circuit_state, circuit_opened_at, queries_total, queries_failed, avg_response_ms, started_at
       FROM agent_health WHERE agent_id = ?`,
    );
  }

  // ── Registration ──────────────────────────────────────────────

  register(agent: BaseAgent): void {
    this.agents.set(agent.agentId, agent);
    this.consecutiveUnhealthy.set(agent.agentId, 0);

    // Persist initial health record
    const health = agent.getHealth();
    this._persistHealth(health);
  }

  // ── Lifecycle ─────────────────────────────────────────────────

  async startAll(): Promise<void> {
    const now = Date.now();

    for (const [agentId, agent] of this.agents) {
      agent.setStatus('healthy');

      const health = agent.getHealth();
      this._persistHealth({ ...health, startedAt: now } as AgentHealth & { startedAt: number });

      this.bus.broadcast('system', 'session-event', {
        type: 'agent:started',
        agentId,
        timestamp: now,
      });
    }

    // Start health polling
    this.healthPollInterval = setInterval(() => {
      this._pollHealth();
    }, AgentSupervisor.HEALTH_POLL_MS);
  }

  async stopAll(): Promise<void> {
    const now = Date.now();

    for (const [agentId, agent] of this.agents) {
      agent.abort();
      agent.setStatus('stopped');

      const health = agent.getHealth();
      this._persistHealth(health);

      this.bus.broadcast('system', 'session-event', {
        type: 'agent:stopped',
        agentId,
        reason: 'supervisor-stopAll',
        timestamp: now,
      });
    }

    if (this.healthPollInterval) {
      clearInterval(this.healthPollInterval);
      this.healthPollInterval = null;
    }
  }

  async restart(agentId: AgentId): Promise<void> {
    const agent = this.agents.get(agentId);
    if (!agent) return;

    // Track restart count within window
    const window = this.restartCounts.get(agentId) ?? { count: 0, windowStart: Date.now() };
    const now = Date.now();

    // Reset window if expired
    if (now - window.windowStart > AgentSupervisor.RESTART_WINDOW_MS) {
      window.count = 0;
      window.windowStart = now;
    }

    if (window.count >= AgentSupervisor.MAX_RESTARTS_PER_WINDOW) {
      console.warn(
        `[AgentSupervisor] ${agentId}: max restarts (${AgentSupervisor.MAX_RESTARTS_PER_WINDOW}) reached within ${AgentSupervisor.RESTART_WINDOW_MS / 1000}s window — skipping restart`,
      );
      agent.setStatus('unhealthy');
      this._persistHealth(agent.getHealth());
      return;
    }

    window.count++;
    this.restartCounts.set(agentId, window);

    // Stop
    agent.abort();
    agent.setStatus('stopped');

    // Reset circuit breaker so agent gets a fresh start
    agent.resetCircuitBreaker();

    const restartEvent = {
      type: 'agent:restarting',
      agentId,
      attempt: window.count,
      maxAttempts: AgentSupervisor.MAX_RESTARTS_PER_WINDOW,
      timestamp: now,
    };
    this.bus.broadcast('system', 'session-event', restartEvent);
    this.emit('agent:restarting', restartEvent);

    // Start
    agent.setStatus('healthy');
    this.consecutiveUnhealthy.set(agentId, 0);
    this._persistHealth(agent.getHealth());

    this.bus.broadcast('system', 'session-event', {
      type: 'agent:started',
      agentId,
      timestamp: Date.now(),
    });
  }

  /** Alias for restart() — used by IPC bridge */
  async restartAgent(agentId: AgentId): Promise<void> {
    return this.restart(agentId);
  }

  // ── Health Queries ────────────────────────────────────────────

  getHealth(agentId: AgentId): AgentHealth | undefined {
    const agent = this.agents.get(agentId);
    if (!agent) return undefined;
    return agent.getHealth();
  }

  getAllHealth(): AgentHealth[] {
    const results: AgentHealth[] = [];
    for (const agent of this.agents.values()) {
      results.push(agent.getHealth());
    }
    return results;
  }

  getAgent<T extends BaseAgent>(agentId: AgentId): T | undefined {
    return this.agents.get(agentId) as T | undefined;
  }

  // ── Disposal ──────────────────────────────────────────────────

  dispose(): void {
    if (this.healthPollInterval) {
      clearInterval(this.healthPollInterval);
      this.healthPollInterval = null;
    }

    // Stop all agents synchronously (best-effort)
    for (const agent of this.agents.values()) {
      agent.abort();
      agent.setStatus('stopped');
    }

    this.agents.clear();
    this.restartCounts.clear();
    this.consecutiveUnhealthy.clear();
  }

  // ── Health Polling (private) ──────────────────────────────────

  private _pollHealth(): void {
    const now = Date.now();
    const STALE_THRESHOLD_MS = 5 * 60_000; // 5 minutes
    const ERROR_THRESHOLD = 3;

    for (const [agentId, agent] of this.agents) {
      const health = agent.getHealth();

      // Skip stopped agents
      if (health.status === 'stopped') continue;

      const prevStatus = health.status;
      let newStatus: AgentStatus = health.status;

      // Determine if agent is degraded/unhealthy
      // Agents with zero queries are idle (waiting for work) — never mark them stale/unhealthy
      const hasHadActivity = health.queriesTotal > 0;
      const isStale = hasHadActivity && (now - health.lastActivity > STALE_THRESHOLD_MS);
      const hasErrors = health.errorCount > ERROR_THRESHOLD;
      const circuitOpen = health.circuitState === 'open';

      if (circuitOpen && hasHadActivity) {
        newStatus = 'unhealthy';
      } else if (isStale || hasErrors) {
        newStatus = 'degraded';
      } else {
        newStatus = 'healthy';
      }

      // Track consecutive unhealthy polls
      if (newStatus === 'degraded' || newStatus === 'unhealthy') {
        const consecutiveCount = (this.consecutiveUnhealthy.get(agentId) ?? 0) + 1;
        this.consecutiveUnhealthy.set(agentId, consecutiveCount);

        // Auto-restart after 2+ consecutive unhealthy polls
        if (consecutiveCount >= 2) {
          const window = this.restartCounts.get(agentId) ?? { count: 0, windowStart: now };
          // Reset window if expired
          if (now - window.windowStart > AgentSupervisor.RESTART_WINDOW_MS) {
            window.count = 0;
            window.windowStart = now;
          }

          if (window.count < AgentSupervisor.MAX_RESTARTS_PER_WINDOW) {
            console.warn(
              `[AgentSupervisor] ${agentId}: unhealthy for ${consecutiveCount} consecutive polls — auto-restarting`,
            );
            // Fire restart asynchronously to not block the poll loop
            this.restart(agentId).catch((err) => {
              console.error(`[AgentSupervisor] Failed to restart ${agentId}:`, err);
            });
            continue; // Skip status update — restart will handle it
          }
        }
      } else {
        this.consecutiveUnhealthy.set(agentId, 0);
      }

      // Update agent status if changed
      if (newStatus !== prevStatus) {
        agent.setStatus(newStatus);

        const healthEvent = {
          type: 'agent:health-changed',
          agentId,
          from: prevStatus,
          to: newStatus,
          timestamp: now,
        };
        this.bus.broadcast('system', 'session-event', healthEvent);
        this.emit('agent:health-changed', healthEvent);

        // Also emit circuit-changed when the circuit breaker state drives the transition
        if (circuitOpen) {
          this.emit('agent:circuit-changed', healthEvent);
        }
      }

      // Persist to DB
      this._persistHealth(agent.getHealth());
    }
  }

  // ── DB Persistence ────────────────────────────────────────────

  private _persistHealth(health: AgentHealth): void {
    try {
      this.stmtUpsertHealth.run({
        agentId: health.agentId,
        status: health.status,
        lastActivity: health.lastActivity,
        errorCount: health.errorCount,
        circuitState: health.circuitState,
        circuitOpenedAt: health.circuitOpenedAt ?? null,
        queriesTotal: health.queriesTotal,
        queriesFailed: health.queriesFailed,
        avgResponseMs: health.avgResponseMs,
        startedAt: Date.now() - health.uptime,
      });
    } catch (err) {
      console.error(`[AgentSupervisor] Failed to persist health for ${health.agentId}:`, err);
    }
  }
}
