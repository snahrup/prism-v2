/**
 * GraphRAG Workbench HTTP Client
 *
 * Connects Prism v2 to a running GraphRAG Workbench instance (Next.js app)
 * for relational knowledge graph queries, entity/relationship retrieval,
 * and corpus management. Follows the same constructor-injection + retry
 * pattern as JiraClient and NotionClient.
 *
 * GraphRAG Workbench is a peer service — localhost only, no auth required.
 */

// ── Retry Config ────────────────────────────────────────────────

const MAX_RETRIES = 3;
const RETRY_BACKOFF_MS = 1_000;
const RETRYABLE_STATUS_CODES = [429, 503, 504];
const REQUEST_TIMEOUT_MS = 30_000;

// ── Circuit Breaker Config ──────────────────────────────────────

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_RESET_MS = 30_000;

// ── Error Types ─────────────────────────────────────────────────

export class GraphRAGError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = 'GraphRAGError';
  }
}

// ── Types ───────────────────────────────────────────────────────

export type GraphRAGQueryMethod = 'drift' | 'local' | 'global' | 'basic';

export interface GraphRAGQueryResult {
  answer: string;
  highlights: Array<{
    entityName?: string;
    description?: string;
    sourceId?: string;
  }>;
}

export interface GraphRAGCorpusState {
  uploads: Array<{
    name: string;
    size: number;
    mtime: number;
    type: string;
    status?: string;
  }>;
  outputStats: {
    entities: number;
    relationships: number;
    communities: number;
    text_units?: number;
    last_index_time?: string;
  };
  kgName: string;
}

export interface GraphRAGEntity {
  id: string;
  human_readable_id?: string;
  title: string;
  type: string;
  description: string;
  frequency?: number;
  degree?: number;
  text_unit_ids?: string[];
  x?: number;
  y?: number;
  z?: number;
}

export interface GraphRAGRelationship {
  id: string;
  human_readable_id?: string;
  source: string;
  target: string;
  description: string;
  weight: number;
  combined_degree?: number;
  text_unit_ids?: string[];
}

export interface GraphRAGCommunity {
  id: string;
  human_readable_id?: string;
  community: string;
  level: number;
  title: string;
  entity_ids: string[];
  relationship_ids?: string[];
  parent?: string;
  children?: string[];
  size?: number;
}

export interface GraphRAGConnectionStatus {
  connected: boolean;
  baseUrl: string;
  corpusStats?: GraphRAGCorpusState['outputStats'];
  kgName?: string;
  error?: string;
}

// ── Client ──────────────────────────────────────────────────────

export class GraphRAGClient {
  private baseUrl: string;

  // ── Circuit Breaker State ─────────────────────────────────────
  private consecutiveFailures = 0;
  private circuitOpen = false;
  private circuitResetTime = 0;
  private cachedStatus: GraphRAGConnectionStatus | null = null;
  private pendingTimers: ReturnType<typeof setTimeout>[] = [];

  constructor(config: { baseUrl: string }) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  // ── Cleanup (B4) ─────────────────────────────────────────────

  stop(): void {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers = [];
    this.consecutiveFailures = 0;
    this.circuitOpen = false;
    this.circuitResetTime = 0;
    this.cachedStatus = null;
  }

  // ── Circuit Breaker (B1) ──────────────────────────────────────

  private checkCircuit(): void {
    if (!this.circuitOpen) return;

    if (Date.now() >= this.circuitResetTime) {
      // Half-open: allow one probe through
      this.circuitOpen = false;
      return;
    }

    throw new GraphRAGError(
      `GraphRAG circuit breaker open (${this.consecutiveFailures} consecutive failures). Retry after ${new Date(this.circuitResetTime).toISOString()}.`,
      503,
    );
  }

  private recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.circuitOpen = false;
  }

  private recordFailure(): void {
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      this.circuitOpen = true;
      this.circuitResetTime = Date.now() + CIRCUIT_RESET_MS;
    }
  }

  // ── Connection ────────────────────────────────────────────────

  async checkConnection(): Promise<GraphRAGConnectionStatus> {
    // If circuit is open, return cached status immediately
    if (this.circuitOpen && Date.now() < this.circuitResetTime && this.cachedStatus) {
      return { ...this.cachedStatus, error: 'Circuit breaker open — returning cached status' };
    }

    try {
      const state = await this.getState();
      const status: GraphRAGConnectionStatus = {
        connected: true,
        baseUrl: this.baseUrl,
        corpusStats: state.outputStats,
        kgName: state.kgName,
      };
      this.cachedStatus = status;
      return status;
    } catch (err) {
      const status: GraphRAGConnectionStatus = {
        connected: false,
        baseUrl: this.baseUrl,
        error: err instanceof Error ? err.message : String(err),
      };
      this.cachedStatus = status;
      return status;
    }
  }

  // ── Query ─────────────────────────────────────────────────────

  async query(
    message: string,
    method: GraphRAGQueryMethod = 'local',
  ): Promise<GraphRAGQueryResult> {
    const data = await this.request<{ answer: string; highlights?: unknown[] }>(
      '/api/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, method }),
      },
    );
    return {
      answer: data.answer || '',
      highlights: Array.isArray(data.highlights) ? data.highlights as GraphRAGQueryResult['highlights'] : [],
    };
  }

  // ── Corpus Data ───────────────────────────────────────────────

  async getState(): Promise<GraphRAGCorpusState> {
    return this.request<GraphRAGCorpusState>('/api/corpus/state');
  }

  async getEntities(): Promise<GraphRAGEntity[]> {
    return this.request<GraphRAGEntity[]>('/api/data/entities.json');
  }

  async getRelationships(): Promise<GraphRAGRelationship[]> {
    return this.request<GraphRAGRelationship[]>('/api/data/relationships.json');
  }

  async getCommunities(): Promise<GraphRAGCommunity[]> {
    return this.request<GraphRAGCommunity[]>('/api/data/communities.json');
  }

  async getCommunityReports(): Promise<Array<{ id: string; title: string; summary: string; full_content?: string }>> {
    return this.request<Array<{ id: string; title: string; summary: string; full_content?: string }>>('/api/data/community_reports.json');
  }

  // ── Corpus Management ─────────────────────────────────────────

  async uploadDocument(name: string, content: string): Promise<void> {
    // GraphRAG Workbench expects multipart/form-data with a files field
    const blob = new Blob([content], { type: 'text/plain' });
    const formData = new FormData();
    formData.append('files', blob, name);

    await this.requestRaw('/api/corpus/upload', {
      method: 'POST',
      body: formData,
      // Let the browser set Content-Type with boundary
    });
  }

  async removeDocument(name: string): Promise<void> {
    await this.request('/api/corpus/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
  }

  async triggerIndex(): Promise<boolean> {
    // Fire-and-forget: hit the streaming endpoint but don't consume the stream.
    // Re-indexing runs asynchronously in GraphRAG Workbench.
    this.checkCircuit();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);
    this.pendingTimers.push(timeout);

    try {
      const res = await fetch(`${this.baseUrl}/api/corpus/index/stream`, {
        signal: controller.signal,
      });

      if (!res.ok) {
        console.warn(`[GraphRAG] triggerIndex failed with status ${res.status}`);
        this.recordFailure();
        return false;
      }

      this.recordSuccess();
      return true;
    } catch (err) {
      // AbortError is expected — we intentionally abort after 5s since
      // a successful connection means the SSE stream started (which is success).
      if (err instanceof Error && err.name === 'AbortError') {
        this.recordSuccess();
        return true;
      }

      // Genuine connection failure
      console.warn(`[GraphRAG] triggerIndex error: ${err instanceof Error ? err.message : String(err)}`);
      this.recordFailure();
      return false;
    } finally {
      clearTimeout(timeout);
      this.pendingTimers = this.pendingTimers.filter((t) => t !== timeout);
    }
  }

  // ── Internal: HTTP with Retry ─────────────────────────────────

  private async request<T>(endpoint: string, opts?: RequestInit): Promise<T> {
    const res = await this.fetchWithRetry(endpoint, opts);
    return res.json() as Promise<T>;
  }

  private async requestRaw(endpoint: string, opts?: RequestInit): Promise<Response> {
    return this.fetchWithRetry(endpoint, opts);
  }

  private async fetchWithRetry(endpoint: string, opts?: RequestInit): Promise<Response> {
    // B1: Check circuit breaker before attempting request
    this.checkCircuit();

    const url = `${this.baseUrl}${endpoint}`;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        const delay = RETRY_BACKOFF_MS * Math.pow(2, attempt - 1);
        await this.sleep(delay);
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        this.pendingTimers.push(timeout);

        const res = await fetch(url, {
          ...opts,
          signal: controller.signal,
        });
        clearTimeout(timeout);
        this.pendingTimers = this.pendingTimers.filter((t) => t !== timeout);

        if (res.ok) {
          this.recordSuccess();
          return res;
        }

        // Retry on retryable status codes
        if (RETRYABLE_STATUS_CODES.includes(res.status)) {
          // Check for Retry-After header
          const retryAfter = res.headers.get('Retry-After');
          if (retryAfter && attempt < MAX_RETRIES) {
            const retryMs = parseInt(retryAfter, 10) * 1000;
            if (!isNaN(retryMs)) {
              await this.sleep(retryMs);
              continue;
            }
          }
          if (attempt < MAX_RETRIES) continue;
        }

        // Non-retryable error — B2: differentiate by status
        const body = await res.text().catch(() => '');
        this.recordFailure();
        throw new GraphRAGError(
          `GraphRAG API error ${res.status}: ${body.slice(0, 200)}`,
          res.status >= 502 && res.status <= 504 ? res.status : 500,
        );
      } catch (err) {
        // Re-throw GraphRAGError and circuit breaker errors as-is
        if (err instanceof GraphRAGError) throw err;

        // B2: Timeout → 504
        if (err instanceof Error && err.name === 'AbortError') {
          if (attempt < MAX_RETRIES) continue;
          this.recordFailure();
          throw new GraphRAGError(
            `GraphRAG API timeout after ${REQUEST_TIMEOUT_MS}ms: ${url}`,
            504,
            err,
          );
        }

        // B2: Connection failure (ECONNREFUSED, DNS, etc.) → 502
        if (attempt === MAX_RETRIES) {
          this.recordFailure();
          const cause = err instanceof Error ? err : undefined;
          throw new GraphRAGError(
            `GraphRAG connection failed: ${cause?.message ?? String(err)}`,
            502,
            cause,
          );
        }
      }
    }

    this.recordFailure();
    throw new GraphRAGError(`GraphRAG API: max retries exceeded for ${url}`, 502);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
