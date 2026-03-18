import type { AgentId } from './agent-types';

// ── Knowledge Item ─────────────────────────────────────────────

export type KnowledgeItemType = 'fact' | 'preference' | 'pattern' | 'relationship' | 'skill' | 'decision';

export interface KnowledgeItem {
  id: string;
  type: KnowledgeItemType;
  content: string;
  /** 0–1 */
  confidence: number;
  /** 0–1 */
  importance: number;
  reinforcementCount: number;
  sourceRefs: string[];
  relatedItems: string[];
  tags: string[];
  contradicts: string[];
  createdAt: number;
  lastReinforced: number;
  lastAccessed: number | null;
  accessCount: number;
}

// ── Category Triggers ──────────────────────────────────────────

export type CategoryTriggerType =
  | 'time_of_day'
  | 'day_of_week'
  | 'app_detected'
  | 'keyword'
  | 'meeting_active'
  | 'block_updated';

export interface CategoryTrigger {
  type: CategoryTriggerType;
  value: string;
  salienceBoost: number;
}

// ── Knowledge Category ─────────────────────────────────────────

export interface KnowledgeCategory {
  id: string;
  name: string;
  description: string;
  itemIds: string[];
  /** 0–1 */
  salience: number;
  lastActive: number;
  triggers: CategoryTrigger[];
  proactiveFor: AgentId[];
  createdAt: number;
}

// ── SOUL Document ──────────────────────────────────────────────

export interface SoulDocument {
  agentId: AgentId;
  version: number;
  lastUpdated: number;
  identity: {
    role: string;
    capabilities: string[];
    limitations: string[];
  };
  userModel: {
    summary: string;
    workPatterns: string[];
    preferences: string[];
    expertise: string[];
  };
  learnings: {
    corrections: string[];
    validations: string[];
    patterns: string[];
  };
  evolution: {
    created: number;
    milestones: Array<{ date: number; event: string }>;
  };
}

// ── Context Signals ────────────────────────────────────────────

export type ContextSignalType =
  | 'time_of_day'
  | 'day_of_week'
  | 'app_detected'
  | 'meeting_active'
  | 'recent_topics';

export interface ContextSignal {
  type: ContextSignalType;
  value: string;
}

// ── Context Packet ─────────────────────────────────────────────

export interface ContextPacket {
  agentId: AgentId;
  soul: SoulDocument | null;
  relevantCategories: KnowledgeCategory[];
  recentItems: KnowledgeItem[];
  contradictions: Array<[KnowledgeItem, KnowledgeItem]>;
  totalTokens: number;
  assembledAt: number;
  reason: string;
}

// ── Salience Configuration ──────────────────────────────────────

export interface SalienceConfig {
  /** Half-life in milliseconds for recency decay. Default: 7 days. */
  recencyHalfLifeMs: number;
  /** Weight multiplier for reinforcement count. Default: 0.1 per reinforcement. */
  reinforcementWeight: number;
  /** Minimum salience score to include in results. Default: 0.05. */
  minSalience: number;
}

export const DEFAULT_SALIENCE_CONFIG: SalienceConfig = {
  recencyHalfLifeMs: 7 * 24 * 60 * 60_000, // 7 days
  reinforcementWeight: 0.1,
  minSalience: 0.05,
};

/** Per-type salience overrides — ephemeral types decay faster. */
export const TYPE_SALIENCE_OVERRIDES: Partial<Record<KnowledgeItemType, Partial<SalienceConfig>>> = {
  fact: { recencyHalfLifeMs: 30 * 24 * 60 * 60_000 },      // 30 days — facts are durable
  preference: { recencyHalfLifeMs: 14 * 24 * 60 * 60_000 }, // 14 days
  pattern: { recencyHalfLifeMs: 14 * 24 * 60 * 60_000 },    // 14 days
  decision: { recencyHalfLifeMs: 7 * 24 * 60 * 60_000 },    // 7 days
  relationship: { recencyHalfLifeMs: 21 * 24 * 60 * 60_000 }, // 21 days
  skill: { recencyHalfLifeMs: 30 * 24 * 60 * 60_000 },      // 30 days
};

export type SufficiencyVerdict = 'enough' | 'more';

export interface SufficiencyResult {
  verdict: SufficiencyVerdict;
  reason: string;
}

// ── Extraction & Formation Results ────────────────────────────

export interface ExtractionResult {
  items: Array<{
    type: KnowledgeItemType;
    content: string;
    confidence: number;
    tags: string[];
    sourceRef: string;
  }>;
  reinforcements: Array<{
    existingItemId: string;
    reason: string;
  }>;
  contradictions: Array<{
    newContent: string;
    existingItemId: string;
    reason: string;
  }>;
}

export interface CategoryFormationResult {
  newCategories: Array<{
    name: string;
    description: string;
    itemIds: string[];
    suggestedTriggers: CategoryTrigger[];
    proactiveFor: AgentId[];
  }>;
  merges: Array<{
    categoryIds: string[];
    mergedName: string;
    reason: string;
  }>;
  splits: Array<{
    categoryId: string;
    into: Array<{
      name: string;
      itemIds: string[];
    }>;
    reason: string;
  }>;
}
