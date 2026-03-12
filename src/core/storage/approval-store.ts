/**
 * ApprovalStore — Human-in-the-loop approval queue.
 *
 * Manages approval cards where AI proposes actions that need human sign-off.
 * Auto-expires after 30 minutes. Tracks approval rates and response times.
 *
 * Persists to PersistentStore under category 'approval'.
 */

import { EventEmitter } from 'events';
import type { PersistentStore } from './persistent-store';

const CATEGORY = 'approval';
const EXPIRY_MS = 30 * 60_000; // 30 minutes

// ── Types ──────────────────────────────────────────────────────

export type ApprovalCategory =
  | 'ai-action'
  | 'digest-publish'
  | 'context-update'
  | 'mode-change'
  | 'intervention'
  | 'proactive-rule'
  | 'subprocess-spawn';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export interface ApprovalItem {
  id: string;
  category: ApprovalCategory;
  title: string;
  description: string;
  proposedAction: string;
  source: string;
  confidence: number;
  status: ApprovalStatus;
  created: number;
  resolved?: number;
  resolvedBy?: 'human' | 'auto';
  reasoning?: string;
  relatedInsights?: string[];
}

export interface ApprovalStats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  expired: number;
  approvalRate: number;
  avgResponseTimeMs: number;
}

// ── Store ──────────────────────────────────────────────────────

export class ApprovalStore extends EventEmitter {
  private items = new Map<string, ApprovalItem>();
  private resolvingIds = new Set<string>();

  constructor(private persistentStore: PersistentStore) {
    super();
    this.setMaxListeners(20);
    this._loadFromPersistent();
  }

  // ── Queries ──────────────────────────────────────────────────

  getAll(filter?: ApprovalStatus): ApprovalItem[] {
    this._expireStale();
    let items = [...this.items.values()];
    if (filter) items = items.filter(i => i.status === filter);
    return items.sort((a, b) => b.created - a.created);
  }

  get(id: string): ApprovalItem | undefined {
    this._expireStale();
    return this.items.get(id);
  }

  getPending(): ApprovalItem[] {
    this._expireStale();
    return [...this.items.values()]
      .filter(i => i.status === 'pending')
      .sort((a, b) => b.created - a.created);
  }

  getStats(): ApprovalStats {
    this._expireStale();
    const all = [...this.items.values()];
    const total = all.length;
    const pending = all.filter(i => i.status === 'pending').length;
    const approved = all.filter(i => i.status === 'approved').length;
    const rejected = all.filter(i => i.status === 'rejected').length;
    const expired = all.filter(i => i.status === 'expired').length;

    const resolved = all.filter(i => i.resolved && (i.status === 'approved' || i.status === 'rejected'));
    const totalResponseTime = resolved.reduce((sum, i) => sum + (i.resolved! - i.created), 0);
    const approvalRate = (approved + rejected) > 0 ? (approved / (approved + rejected)) * 100 : 0;
    const avgResponseTimeMs = resolved.length > 0 ? totalResponseTime / resolved.length : 0;

    return { total, pending, approved, rejected, expired, approvalRate, avgResponseTimeMs };
  }

  // ── Mutations ────────────────────────────────────────────────

  /** Create a new approval request. */
  create(input: {
    category: ApprovalCategory;
    title: string;
    description: string;
    proposedAction: string;
    source: string;
    confidence: number;
    reasoning?: string;
    relatedInsights?: string[];
  }): ApprovalItem {
    const item: ApprovalItem = {
      id: `appr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...input,
      confidence: Math.min(1, Math.max(0, input.confidence)),
      status: 'pending',
      created: Date.now(),
    };

    this.items.set(item.id, item);
    this._persist(item);
    this.emit('new', item);
    return item;
  }

  /** Resolve an approval (approve or reject). */
  resolve(id: string, status: 'approved' | 'rejected'): ApprovalItem | null {
    if (this.resolvingIds.has(id)) return null; // Prevent concurrent resolves
    this.resolvingIds.add(id);

    try {
      const item = this.items.get(id);
      if (!item || item.status !== 'pending') return null;

      item.status = status;
      item.resolved = Date.now();
      item.resolvedBy = 'human';

      this._persist(item);
      this.emit('updated', item);
      return item;
    } finally {
      this.resolvingIds.delete(id);
    }
  }

  // ── Internal ─────────────────────────────────────────────────

  private _expireStale(): void {
    const now = Date.now();
    const expiredIds: string[] = [];

    for (const item of this.items.values()) {
      if (item.status === 'pending' && (now - item.created) > EXPIRY_MS) {
        item.status = 'expired';
        item.resolved = now;
        item.resolvedBy = 'auto';
        this._persist(item);
        this.emit('updated', item);
        expiredIds.push(item.id);
      }
    }

    if (expiredIds.length > 0) {
      this.emit('expired', expiredIds);
    }
  }

  private _persist(item: ApprovalItem): void {
    try {
      this.persistentStore.save(CATEGORY, item.id, JSON.stringify(item), 'approval-store');
    } catch (err) {
      console.error('[ApprovalStore] Persist failed:', err);
    }
  }

  private _loadFromPersistent(): void {
    try {
      const records = this.persistentStore.getByCategory(CATEGORY, 500);
      for (const record of records) {
        try {
          const item = JSON.parse(record.value) as ApprovalItem;
          if (item.id && item.category) {
            this.items.set(item.id, item);
          }
        } catch { /* skip */ }
      }
      console.log(`[ApprovalStore] Loaded ${this.items.size} items.`);
    } catch (err) {
      console.error('[ApprovalStore] Load failed:', err);
    }
  }
}
