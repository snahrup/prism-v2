// src/core/memory/salience-ranker.ts
import type { KnowledgeItem, SalienceConfig } from '../../shared/knowledge-types';
import { DEFAULT_SALIENCE_CONFIG, TYPE_SALIENCE_OVERRIDES } from '../../shared/knowledge-types';

/**
 * SalienceRanker — ports memU's salience formula to TypeScript.
 *
 * salience = textRelevance × reinforcementFactor × recencyDecay
 *
 * textRelevance: 0-1 based on FTS keyword overlap (from KnowledgeStore.searchItems)
 * reinforcementFactor: 1.0 + (reinforcementCount × weight), capped at 3.0
 * recencyDecay: 0.5^(age / halfLife) — exponential decay with configurable half-life
 */
export class SalienceRanker {
  constructor(private config: SalienceConfig = DEFAULT_SALIENCE_CONFIG) {}

  /**
   * Compute salience score for a single item.
   * @param item The knowledge item to score
   * @param textRelevance 0-1 relevance score from search (1.0 if no query context)
   * @param nowMs Current timestamp in ms
   */
  scoreItem(item: KnowledgeItem, textRelevance: number, nowMs: number = Date.now()): number {
    const typeConfig = this._getTypeConfig(item.type);

    // Reinforcement factor: more reinforcements = more important, capped at 3x
    const reinforcementFactor = Math.min(3.0,
      1.0 + item.reinforcementCount * typeConfig.reinforcementWeight
    );

    // Recency decay: exponential decay based on time since last reinforcement
    const ageMs = nowMs - item.lastReinforced;
    const recencyDecay = Math.pow(0.5, ageMs / typeConfig.recencyHalfLifeMs);

    return textRelevance * reinforcementFactor * recencyDecay;
  }

  /**
   * Rank a list of items by salience, filtering below minimum threshold.
   * @param items Items to rank
   * @param textRelevances Map of item.id -> textRelevance score (missing = 1.0)
   * @param nowMs Current timestamp
   */
  rankItems(
    items: KnowledgeItem[],
    textRelevances: Map<string, number> = new Map(),
    nowMs: number = Date.now(),
  ): Array<{ item: KnowledgeItem; salience: number }> {
    return items
      .map(item => ({
        item,
        salience: this.scoreItem(item, textRelevances.get(item.id) ?? 1.0, nowMs),
      }))
      .filter(entry => entry.salience >= this.config.minSalience)
      .sort((a, b) => b.salience - a.salience);
  }

  private _getTypeConfig(type: string): SalienceConfig {
    const override = TYPE_SALIENCE_OVERRIDES[type as keyof typeof TYPE_SALIENCE_OVERRIDES];
    if (!override) return this.config;
    return { ...this.config, ...override };
  }
}
