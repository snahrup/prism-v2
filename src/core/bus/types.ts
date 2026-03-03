// ── Bus-specific types + re-exports ─────────────────────────────

export type {
  BusMessage,
  MessagePriority,
  MessageType,
  MessageStatus,
  AgentReport,
} from '../../shared/message-types';

export type { AgentId } from '../../shared/agent-types';

import type { MessagePriority } from '../../shared/message-types';

/** Options for request/response round-trips */
export interface RequestOptions {
  timeout?: number; // ms, default 30_000
  priority?: MessagePriority;
}

/** Handle returned by subscribe(); call unsubscribe() to detach */
export interface BusSubscription {
  unsubscribe(): void;
}

/** Filters for querying persisted messages */
export interface MessageFilter {
  fromAgent?: string;
  toAgent?: string;
  type?: string;
  priority?: number;
  since?: number; // created_at >= since (epoch ms)
}
