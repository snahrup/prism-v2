import type { AgentHealth, AgentId, MemoryBlockState, MemoryBlockSchema, MemoryBlockModification, ObservationEntry, VisionCapture } from './agent-types';
import type { BusMessage, CrossSessionMessage, SessionRegistration } from './message-types';
import type { ActionCard, CortexInsight, CortexHypothesis, PrismTask } from './types';

// ── API Response Envelope ────────────────────────────────────

export interface ApiResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  timestamp: number;
}

// ── Agent Routes ─────────────────────────────────────────────

export interface AgentListResponse {
  agents: AgentHealth[];
}

export interface AgentRestartRequest {
  agentId: AgentId;
}

// ── Message Routes ───────────────────────────────────────────

export interface MessageListParams {
  agentId?: AgentId;
  type?: string;
  limit?: number;
  offset?: number;
  since?: number;
}

export interface MessageListResponse {
  messages: BusMessage[];
  total: number;
}

// ── Memory Routes ────────────────────────────────────────────

export interface MemorySearchParams {
  q: string;
  category?: string;
  limit?: number;
}

export interface MemoryEntry {
  id: number;
  category: string;
  key: string;
  value: string;
  source?: string;
  confidence: number;
  createdAt: number;
  updatedAt: number;
  accessCount: number;
}

export interface MemorySearchResponse {
  results: MemoryEntry[];
  total: number;
}

export interface MemoryCreateRequest {
  category: string;
  key: string;
  value: string;
  source?: string;
  confidence?: number;
}

// ── Session Routes (Nexus replacement) ───────────────────────

export interface SessionRegisterRequest {
  sessionId: string;
  sessionName: string;
  project: string;
  branch?: string;
  pid: number;
}

export interface SessionListResponse {
  sessions: SessionRegistration[];
  total: number;
}

export interface CrossSessionMessageRequest {
  content: string;
  type: 'info' | 'alert' | 'discovery' | 'request' | 'response';
  fromSession: string;
  toSession?: string;
}

export interface UnreadMessagesResponse {
  messages: CrossSessionMessage[];
}

// ── Tool Routes ──────────────────────────────────────────────

export interface ToolInfo {
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  healthy: boolean;
  permissions: string[];
  lastUsed?: number;
  useCount: number;
}

export interface ToolListResponse {
  tools: ToolInfo[];
}

// ── Directive Routes ─────────────────────────────────────────

export interface DirectiveInfo {
  name: string;
  pattern: string;
  description: string;
  riskLevel: string;
  enabled: boolean;
}

export interface DirectiveListResponse {
  directives: DirectiveInfo[];
}

// ── Action Routes ────────────────────────────────────────────

export interface ActionListResponse {
  actions: ActionCard[];
  total: number;
}

// ── Config Routes ────────────────────────────────────────────

export interface ConfigGetResponse {
  config: Record<string, unknown>;
}

export interface ConfigUpdateRequest {
  key: string;
  value: unknown;
}

// ── SSE Event Types ──────────────────────────────────────────

export type SSEEventType =
  | 'agent:health'
  | 'message:new'
  | 'memory:update'
  | 'session:registered'
  | 'session:ended'
  | 'action:created'
  | 'action:resolved'
  | 'directive:executed'
  | 'transcript:update'
  | 'suggestion:new'
  | 'cortex:insight'
  | 'digest:complete'
  | 'observation'
  | 'tool:activity';

export interface SSEEvent {
  type: SSEEventType;
  data: unknown;
  timestamp: number;
}

// ── Memory Blocks ───────────────────────────────────────────

export interface MemoryBlocksResponse {
  blocks: Array<MemoryBlockState & { schema: MemoryBlockSchema }>;
}
export interface MemoryBlockHistoryResponse {
  modifications: MemoryBlockModification[];
}

// ── Observation Log ─────────────────────────────────────────

export interface ObservationsResponse {
  observations: ObservationEntry[];
  total: number;
}

// ── Vision ──────────────────────────────────────────────────

export interface VisionStatusResponse {
  enabled: boolean;
  captureIntervalMs: number;
  lastCapture?: VisionCapture;
  captureCount: number;
}

// ── MCP / Cross-session ─────────────────────────────────────

export interface ExternalSessionRegistration {
  sessionName: string;
  project: string;
  branch?: string;
  clientType: 'claude-code' | 'claude-desktop' | 'cursor' | 'other';
  pid: number;
}
