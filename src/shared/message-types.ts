import type { AgentId, VisionCapture } from './agent-types';

// ── Message Bus Types ────────────────────────────────────────

export type MessagePriority = 0 | 1 | 2 | 3; // 0=critical, 1=high, 2=normal, 3=low

export type MessageType =
  | 'report' | 'request' | 'response' | 'alert' | 'directive-result' | 'session-event'
  | 'digest-trigger' | 'meeting-prep-trigger' | 'directive-trigger' | 'proactive-notify';

export type MessageStatus = 'pending' | 'delivered' | 'processed' | 'failed';

export interface BusMessage {
  msgId: string;
  fromAgent: AgentId | 'system' | 'external';
  toAgent: AgentId | null; // null = broadcast
  type: MessageType;
  priority: MessagePriority;
  payload: unknown;
  requestId?: string; // links response to request
  status: MessageStatus;
  createdAt: number;
  processedAt?: number;
}

export interface BusRequest {
  type: string;
  payload: unknown;
  timeout?: number;
}

export interface BusResponse {
  success: boolean;
  data?: unknown;
  error?: string;
}

// ── Report Types (agent → orchestrator) ──────────────────────

export interface AnalystReport {
  kind: 'analyst-report';
  suggestions: Array<{
    id: string;
    type: 'suggest' | 'correction' | 'data' | 'redirect' | 'status';
    content: string;
  }>;
  transcriptChunkSize: number;
  timestamp: number;
}

export interface CortexReport {
  kind: 'cortex-report';
  insights: Array<{
    id: string;
    type: string;
    title: string;
    summary: string;
  }>;
  hypothesesUpdated: string[];
  analysisRunId: string;
  timestamp: number;
}

export interface DigestReport {
  kind: 'digest-report';
  sessionId: string;
  digest: string;
  contextUpdates?: string;
  timestamp: number;
}

export interface TaskReport {
  kind: 'task-report';
  tasksExtracted: number;
  taskIds: string[];
  timestamp: number;
}

export interface VisionReport {
  kind: 'vision-report';
  type: 'vision';
  agentId: 'vision';
  capture: VisionCapture;  // from agent-types.ts
  timestamp: number;
}

export type AgentReport = AnalystReport | CortexReport | DigestReport | TaskReport | VisionReport;

// ── Cross-Session Messages (Nexus replacement) ───────────────

export interface CrossSessionMessage {
  id: string;
  fromSessionId: string;
  fromSessionName?: string;
  toSessionId?: string; // null = broadcast
  content: string;
  type: 'info' | 'alert' | 'discovery' | 'request' | 'response';
  read: boolean;
  created: number;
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
