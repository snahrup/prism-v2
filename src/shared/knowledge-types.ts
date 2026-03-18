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
