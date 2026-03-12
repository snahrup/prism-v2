/**
 * InterventionStore — Audit trail of AI vs human actions.
 *
 * Tracks every significant action (AI-initiated or human-initiated),
 * records decisions (accepted/modified/declined), and provides stats
 * for monitoring AI autonomy vs human oversight.
 *
 * Persists to PersistentStore under category 'intervention'.
 */

import { EventEmitter } from 'events';
import type { PersistentStore } from './persistent-store';

const CATEGORY = 'intervention';

// ── Types ──────────────────────────────────────────────────────

export type InterventionActor = 'ai' | 'human';
export type InterventionDecision = 'accepted' | 'modified' | 'declined';
export type InterventionImpact = 'positive' | 'neutral' | 'negative';

export type InterventionDomain =
  | 'transcript-analysis'
  | 'suggestion'
  | 'digest'
  | 'context-update'
  | 'mode-change'
  | 'approval'
  | 'cortex-insight'
  | 'action-engine'
  | 'task-extraction'
  | 'proactive-rule';

export interface InterventionEntry {
  id: string;
  actor: InterventionActor;
  domain: InterventionDomain;
  action: string;
  detail: string;
  decision?: InterventionDecision;
  modification?: string;
  impact?: InterventionImpact;
  timestamp: number;
  approvalId?: string;
  insightId?: string;
}

export interface InterventionStats {
  total: number;
  byActor: { ai: number; human: number };
  byDecision: { accepted: number; modified: number; declined: number; pending: number };
  autonomyRate: number;   // % of AI actions accepted without modification
  acceptanceRate: number; // % of AI actions accepted (including modified)
}

// ── Store ──────────────────────────────────────────────────────

export class InterventionStore extends EventEmitter {
  private entries: InterventionEntry[] = [];
  private maxEntries = 1000;

  constructor(private persistentStore: PersistentStore) {
    super();
    this._loadFromPersistent();
  }

  // ── Queries ──────────────────────────────────────────────────

  getAll(limit = 100, offset = 0): InterventionEntry[] {
    return this.entries
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(offset, offset + limit);
  }

  get(id: string): InterventionEntry | undefined {
    return this.entries.find(e => e.id === id);
  }

  getByDomain(domain: InterventionDomain, limit = 50): InterventionEntry[] {
    return this.entries
      .filter(e => e.domain === domain)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }

  getStats(): InterventionStats {
    const total = this.entries.length;
    const ai = this.entries.filter(e => e.actor === 'ai').length;
    const human = total - ai;
    const accepted = this.entries.filter(e => e.decision === 'accepted').length;
    const modified = this.entries.filter(e => e.decision === 'modified').length;
    const declined = this.entries.filter(e => e.decision === 'declined').length;
    const pending = total - accepted - modified - declined;

    const aiActions = this.entries.filter(e => e.actor === 'ai');
    const aiAccepted = aiActions.filter(e => e.decision === 'accepted').length;
    const aiAcceptedOrModified = aiActions.filter(e => e.decision === 'accepted' || e.decision === 'modified').length;

    return {
      total,
      byActor: { ai, human },
      byDecision: { accepted, modified, declined, pending },
      autonomyRate: aiActions.length > 0 ? (aiAccepted / aiActions.length) * 100 : 0,
      acceptanceRate: aiActions.length > 0 ? (aiAcceptedOrModified / aiActions.length) * 100 : 0,
    };
  }

  // ── Mutations ────────────────────────────────────────────────

  /** Record a new intervention entry. */
  record(input: {
    actor: InterventionActor;
    domain: InterventionDomain;
    action: string;
    detail: string;
    decision?: InterventionDecision;
    modification?: string;
    impact?: InterventionImpact;
    approvalId?: string;
    insightId?: string;
  }): InterventionEntry {
    const entry: InterventionEntry = {
      id: `intv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...input,
      timestamp: Date.now(),
    };

    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }

    this._persist(entry);
    this.emit('new', entry);
    return entry;
  }

  /** Update the decision on an existing entry. */
  resolve(id: string, decision: InterventionDecision, modification?: string): InterventionEntry | null {
    const entry = this.entries.find(e => e.id === id);
    if (!entry) return null;

    entry.decision = decision;
    if (modification) entry.modification = modification;

    this._persist(entry);
    this.emit('updated', entry);
    return entry;
  }

  // ── Internal ─────────────────────────────────────────────────

  private _persist(entry: InterventionEntry): void {
    try {
      this.persistentStore.save(CATEGORY, entry.id, JSON.stringify(entry), 'intervention-store');
    } catch (err) {
      console.error('[InterventionStore] Persist failed:', err);
    }
  }

  private _loadFromPersistent(): void {
    try {
      const records = this.persistentStore.getByCategory(CATEGORY, this.maxEntries);
      for (const record of records) {
        try {
          const entry = JSON.parse(record.value) as InterventionEntry;
          if (entry.id && entry.domain) {
            this.entries.push(entry);
          }
        } catch { /* skip */ }
      }
      console.log(`[InterventionStore] Loaded ${this.entries.length} entries.`);
    } catch (err) {
      console.error('[InterventionStore] Load failed:', err);
    }
  }
}
