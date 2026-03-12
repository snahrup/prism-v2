/**
 * TaskStore — In-memory task store with PersistentStore backing.
 *
 * Stores PrismTask objects in a Map, persists each to PersistentStore
 * under category 'task'. Emits events for real-time IPC forwarding.
 */

import { EventEmitter } from 'events';
import type { PersistentStore } from './persistent-store';
import type { PrismTask, TaskPriority, TaskStatus } from '../../shared/types';

const CATEGORY = 'task';

export class TaskStore extends EventEmitter {
  private tasks = new Map<string, PrismTask>();

  constructor(private persistentStore: PersistentStore) {
    super();
    this._loadFromPersistent();
  }

  // ── Queries ──────────────────────────────────────────────────

  getAll(): PrismTask[] {
    return Array.from(this.tasks.values())
      .sort((a, b) => b.updated - a.updated);
  }

  get(id: string): PrismTask | undefined {
    return this.tasks.get(id);
  }

  // ── Mutations ────────────────────────────────────────────────

  /** Add one or more tasks (from AI extraction or manual creation). */
  addTasks(tasks: PrismTask[]): PrismTask[] {
    for (const task of tasks) {
      this.tasks.set(task.id, task);
      this._persist(task);
      this.emit('new', task);
    }
    return tasks;
  }

  /** Update fields on a task. Returns updated task or null. */
  update(id: string, patch: Partial<Pick<PrismTask, 'status' | 'priority' | 'jiraKey' | 'jiraStatus'>>): PrismTask | null {
    const task = this.tasks.get(id);
    if (!task) return null;

    const now = Date.now();
    const historyEntries: PrismTask['history'][number][] = [];

    if (patch.status && patch.status !== task.status) {
      historyEntries.push({
        timestamp: now,
        type: 'status-change',
        detail: `${task.status} → ${patch.status}`,
        actor: 'human',
      });
      task.status = patch.status;
    }

    if (patch.priority && patch.priority !== task.priority) {
      historyEntries.push({
        timestamp: now,
        type: 'priority-change',
        detail: `${task.priority} → ${patch.priority}`,
        actor: 'human',
      });
      task.priority = patch.priority;
    }

    if (patch.jiraKey && patch.jiraKey !== task.jiraKey) {
      historyEntries.push({
        timestamp: now,
        type: 'jira-sync',
        detail: `Linked to Jira: ${patch.jiraKey}`,
        actor: 'ai',
      });
      task.jiraKey = patch.jiraKey;
    }

    if (patch.jiraStatus && patch.jiraStatus !== task.jiraStatus) {
      task.jiraStatus = patch.jiraStatus;
    }

    task.updated = now;
    task.history.push(...historyEntries);

    this._persist(task);
    this.emit('updated', task);
    return task;
  }

  /** Remove a task entirely. */
  dismiss(id: string): boolean {
    const existed = this.tasks.delete(id);
    if (existed) {
      // Remove from persistent store
      const record = this.persistentStore.get(CATEGORY, id);
      if (record) this.persistentStore.delete(record.id);
      this.emit('removed', id);
    }
    return existed;
  }

  /** Create a manual task from user input. */
  createManual(input: { title: string; detail: string; priority: TaskPriority }): PrismTask {
    const now = Date.now();
    const task: PrismTask = {
      id: `task-${now}-manual-${Math.random().toString(36).slice(2, 6)}`,
      title: input.title.slice(0, 120),
      detail: input.detail,
      source: 'manual',
      status: 'inbox',
      priority: input.priority,
      created: now,
      updated: now,
      tags: [],
      history: [{
        timestamp: now,
        type: 'created',
        detail: 'Manually created',
        actor: 'human',
      }],
      confidence: 1.0,
      surfacedCount: 0,
    };

    this.tasks.set(task.id, task);
    this._persist(task);
    this.emit('new', task);
    return task;
  }

  // ── Internal ─────────────────────────────────────────────────

  private _persist(task: PrismTask): void {
    try {
      this.persistentStore.save(CATEGORY, task.id, JSON.stringify(task), 'task-store', task.confidence);
    } catch (err) {
      console.error('[TaskStore] Persist failed:', err);
    }
  }

  private _loadFromPersistent(): void {
    try {
      const records = this.persistentStore.getByCategory(CATEGORY, 500);
      for (const record of records) {
        try {
          const task = JSON.parse(record.value) as PrismTask;
          if (task.id && task.title) {
            this.tasks.set(task.id, task);
          }
        } catch {
          // Skip malformed records
        }
      }
      console.log(`[TaskStore] Loaded ${this.tasks.size} tasks from persistent store.`);
    } catch (err) {
      console.error('[TaskStore] Load failed:', err);
    }
  }
}
