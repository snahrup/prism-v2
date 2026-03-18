// ── Prism Dashboard API Client ──────────────────────────────────
// Typed fetch wrapper for the Prism v2 API at localhost:3788.
// All methods return unwrapped data from the ApiResponse<T> envelope.

import type { ApiResponse, AgentListResponse, MessageListResponse, MemorySearchResponse, MemoryEntry, MemoryBlocksResponse, MemoryBlockHistoryResponse, ObservationsResponse, ToolListResponse, DirectiveListResponse, ActionListResponse, ConfigGetResponse, SessionListResponse, VisionStatusResponse } from '@shared/api-types';
import type { AgentId, ObservationType } from '@shared/agent-types';

const BASE = '/prism-api/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `HTTP ${res.status}`);
  }

  const envelope: ApiResponse<T> = await res.json();
  if (!envelope.ok) {
    throw new Error(envelope.error || 'Unknown API error');
  }
  return envelope.data as T;
}

// ── Health ───────────────────────────────────────────────────────

export const health = {
  check: async (): Promise<{ ok: boolean; service: string; uptime: number; timestamp: number }> => {
    // Health endpoint returns flat JSON (not the ApiResponse envelope)
    const res = await fetch(`${BASE}/health`, { headers: { 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },
};

// ── Agents ──────────────────────────────────────────────────────

export const agents = {
  list: () => request<AgentListResponse>('/agents'),
  get: (id: AgentId) => request<AgentListResponse['agents'][0]>(`/agents/${id}`),
  restart: (id: AgentId) => request<{ agentId: string; restarted: boolean }>(`/agents/${id}/restart`, { method: 'POST' }),
};

// ── Messages ────────────────────────────────────────────────────

export const messages = {
  list: (params?: { agentId?: string; type?: string; limit?: number; offset?: number; since?: number }) => {
    const qs = new URLSearchParams();
    if (params?.agentId) qs.set('agentId', params.agentId);
    if (params?.type) qs.set('type', params.type);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    if (params?.since) qs.set('since', String(params.since));
    return request<MessageListResponse>(`/messages?${qs}`);
  },
  send: (body: { content: string; type: string; fromSession: string; toSession?: string }) =>
    request<{ id: string; delivered: boolean }>('/messages', { method: 'POST', body: JSON.stringify(body) }),
  unread: (sessionId: string) =>
    request<{ messages: unknown[] }>(`/messages/unread/${sessionId}`),
};

// ── Memory ──────────────────────────────────────────────────────

export const memory = {
  list: (params?: { category?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.limit) qs.set('limit', String(params.limit));
    return request<{ results: MemoryEntry[]; total: number }>(`/memory?${qs}`);
  },
  search: (q: string, params?: { category?: string; limit?: number }) => {
    const qs = new URLSearchParams({ q });
    if (params?.category) qs.set('category', params.category);
    if (params?.limit) qs.set('limit', String(params.limit));
    return request<MemorySearchResponse>(`/memory/search?${qs}`);
  },
  context: () => request<{ context: unknown; stats: unknown }>('/memory/context'),
  create: (body: { category: string; key: string; value: string; source?: string; confidence?: number }) =>
    request<{ id: number; stored: boolean }>('/memory', { method: 'POST', body: JSON.stringify(body) }),
  delete: (id: number) => request<{ deleted: boolean }>(`/memory/${id}`, { method: 'DELETE' }),
};

// ── Memory Blocks ───────────────────────────────────────────────

export const blocks = {
  list: () => request<MemoryBlocksResponse>('/blocks'),
  history: (label: string, limit = 50) => request<MemoryBlockHistoryResponse>(`/blocks/${label}/history?limit=${limit}`),
  modifications: (limit = 100) => request<MemoryBlockHistoryResponse>(`/blocks/modifications?limit=${limit}`),
};

// ── Observations ────────────────────────────────────────────────

export const observations = {
  list: (params?: { agent?: AgentId; type?: ObservationType; limit?: number; since?: number }) => {
    const qs = new URLSearchParams();
    if (params?.agent) qs.set('agent', params.agent);
    if (params?.type) qs.set('type', params.type);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.since) qs.set('since', String(params.since));
    return request<ObservationsResponse>(`/observations?${qs}`);
  },
  search: (q: string, limit = 50) => request<ObservationsResponse>(`/observations/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  stats: (hours = 1) => request<{ byAgent: unknown; byType: Record<string, number>; total: number; sinceMs: number }>(`/observations/stats?hours=${hours}`),
};

// ── Tools ───────────────────────────────────────────────────────

export const tools = {
  list: () => request<ToolListResponse>('/tools'),
  toggle: (name: string, enabled?: boolean) =>
    request<{ name: string; enabled: boolean }>(`/tools/${name}/toggle`, {
      method: 'POST',
      body: JSON.stringify(enabled !== undefined ? { enabled } : {}),
    }),
  attachments: (agentId?: string, limit = 50) => {
    const qs = new URLSearchParams();
    if (agentId) qs.set('agentId', agentId);
    qs.set('limit', String(limit));
    return request<{ attachments: unknown[] }>(`/tools/attachments?${qs}`);
  },
};

// ── Directives ──────────────────────────────────────────────────

export const directives = {
  list: () => request<DirectiveListResponse>('/directives'),
};

// ── Sessions ────────────────────────────────────────────────────

export const sessions = {
  list: (status?: string, params?: { limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    const query = qs.toString();
    return request<SessionListResponse>(`/sessions${query ? `?${query}` : ''}`);
  },
  byName: (name: string) => request<unknown>(`/sessions/by-name/${name}`),
  end: (id: string) => request<{ sessionId: string; ended: boolean }>(`/sessions/${id}`, { method: 'DELETE' }),
};

// ── Actions ─────────────────────────────────────────────────────

export const actions = {
  list: (params?: { limit?: number }) => {
    const qs = params?.limit ? `?limit=${params.limit}` : '';
    return request<ActionListResponse>(`/actions${qs}`);
  },
};

// ── Config ──────────────────────────────────────────────────────

export const config = {
  getAll: () => request<ConfigGetResponse>('/config'),
  get: (key: string) => request<{ key: string; value: unknown; updatedAt: number }>(`/config/${key}`),
  set: (key: string, value: unknown) =>
    request<{ key: string; updated: boolean }>(`/config/${key}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
    }),
};

// ── Vision ──────────────────────────────────────────────────────

export const vision = {
  status: () => request<VisionStatusResponse>('/vision'),
};

// ── GraphRAG ────────────────────────────────────────────────────

export const graphrag = {
  status: () => request<{ configured: boolean; connected?: boolean; baseUrl?: string; kgName?: string; corpusStats?: { entities: number; relationships: number; communities: number; text_units?: number; last_index_time?: string }; error?: string }>('/graphrag/status'),
  query: (message: string, method: string = 'local') =>
    request<{ answer: string; highlights: unknown[] }>('/graphrag/query', {
      method: 'POST',
      body: JSON.stringify({ message, method }),
    }),
  entities: () => request<{ entities: unknown[]; count: number }>('/graphrag/entities'),
  relationships: () => request<{ relationships: unknown[]; count: number }>('/graphrag/relationships'),
  communities: () => request<{ communities: unknown[]; count: number }>('/graphrag/communities'),
};

// ── Knowledge ────────────────────────────────────────────────────

export const knowledge = {
  items: (params?: { type?: string; limit?: number; minImportance?: number }) => {
    const qs = new URLSearchParams();
    if (params?.type) qs.set('type', params.type);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.minImportance) qs.set('minImportance', String(params.minImportance));
    return request<{ items: unknown[]; total: number }>(`/knowledge/items?${qs}`);
  },
  searchItems: (q: string, limit = 20) =>
    request<{ items: unknown[]; total: number }>(`/knowledge/items/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  getItem: (id: string) => request<unknown>(`/knowledge/items/${id}`),
  deleteItem: (id: string) => request<{ deleted: boolean }>(`/knowledge/items/${id}`, { method: 'DELETE' }),
  categories: (params?: { limit?: number; minSalience?: number }) => {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.minSalience) qs.set('minSalience', String(params.minSalience));
    return request<{ categories: unknown[]; total: number }>(`/knowledge/categories?${qs}`);
  },
  getCategory: (id: string) => request<{ category: unknown; items: unknown[] }>(`/knowledge/categories/${id}`),
  deleteCategory: (id: string) => request<{ deleted: boolean }>(`/knowledge/categories/${id}`, { method: 'DELETE' }),
  soul: (agentId: string) => request<unknown>(`/knowledge/soul/${agentId}`),
  souls: () => request<{ souls: unknown[] }>('/knowledge/souls'),
  packets: () => request<{ packets: unknown[] }>('/knowledge/packets'),
  stats: () => request<{ items: { totalItems: number; byType: Record<string, number>; avgConfidence: number; avgImportance: number }; categoryCount: number; soulCount: number }>('/knowledge/stats'),
};

// ── Bundled export ──────────────────────────────────────────────

export const api = {
  health,
  agents,
  messages,
  memory,
  blocks,
  observations,
  tools,
  directives,
  sessions,
  actions,
  config,
  vision,
  graphrag,
  knowledge,
};
