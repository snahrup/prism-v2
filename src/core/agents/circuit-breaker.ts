// ── Circuit Breaker ─────────────────────────────────────────
// Pure in-memory circuit breaker: closed → open → half-open → closed

import type { CircuitState } from '../../shared/agent-types';

export interface CircuitBreakerOptions {
  failureThreshold?: number;   // consecutive failures before tripping (default 5)
  resetTimeoutMs?: number;     // ms in OPEN before testing half-open (default 60000)
  halfOpenMax?: number;        // concurrent calls allowed in half-open (default 1)
}

export interface CircuitStats {
  state: CircuitState;
  failures: number;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  openedAt: number | null;
  totalTrips: number;
}

export class CircuitOpenError extends Error {
  readonly state: CircuitState;
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super(`Circuit is open — retry after ${retryAfterMs}ms`);
    this.name = 'CircuitOpenError';
    this.state = 'open';
    this.retryAfterMs = retryAfterMs;
  }
}

export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private failures = 0;
  private halfOpenActive = 0;
  private lastFailureAt: number | null = null;
  private lastSuccessAt: number | null = null;
  private openedAt: number | null = null;
  private totalTrips = 0;

  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly halfOpenMax: number;

  constructor(opts: CircuitBreakerOptions = {}) {
    this.failureThreshold = opts.failureThreshold ?? 5;
    this.resetTimeoutMs = opts.resetTimeoutMs ?? 60_000;
    this.halfOpenMax = opts.halfOpenMax ?? 1;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      const elapsed = Date.now() - (this.openedAt ?? 0);
      if (elapsed < this.resetTimeoutMs) {
        throw new CircuitOpenError(this.resetTimeoutMs - elapsed);
      }
      // Timeout elapsed — transition to half-open
      this.state = 'half-open';
      this.halfOpenActive = 0;
    }

    if (this.state === 'half-open') {
      if (this.halfOpenActive >= this.halfOpenMax) {
        throw new CircuitOpenError(this.resetTimeoutMs);
      }
      this.halfOpenActive++;
      try {
        const result = await fn();
        this.onSuccess();
        return result;
      } catch (err) {
        this.onHalfOpenFailure();
        throw err;
      } finally {
        this.halfOpenActive--;
      }
    }

    // CLOSED — normal path
    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    }
  }

  getState(): CircuitState {
    return this.state;
  }

  getStats(): CircuitStats {
    return {
      state: this.state,
      failures: this.failures,
      lastFailureAt: this.lastFailureAt,
      lastSuccessAt: this.lastSuccessAt,
      openedAt: this.openedAt,
      totalTrips: this.totalTrips,
    };
  }

  reset(): void {
    this.state = 'closed';
    this.failures = 0;
    this.halfOpenActive = 0;
    this.openedAt = null;
  }

  trip(): void {
    this.state = 'open';
    this.openedAt = Date.now();
    this.totalTrips++;
  }

  // ── Internal helpers ────────────────────────────────────────

  private onSuccess(): void {
    this.lastSuccessAt = Date.now();
    this.failures = 0;
    this.state = 'closed';
    this.openedAt = null;
  }

  private onFailure(): void {
    this.failures++;
    this.lastFailureAt = Date.now();
    if (this.failures >= this.failureThreshold) {
      this.trip();
    }
  }

  private onHalfOpenFailure(): void {
    this.lastFailureAt = Date.now();
    this.state = 'open';
    this.openedAt = Date.now();
    this.totalTrips++;
  }
}
