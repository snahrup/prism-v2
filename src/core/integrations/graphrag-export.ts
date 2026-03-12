/**
 * GraphRAG Export Pipeline
 *
 * Periodic service that exports Prism v2 knowledge (memory blocks, session
 * digests, observation summaries) to GraphRAG Workbench's corpus as markdown
 * documents. Optionally triggers re-indexing after uploads.
 *
 * Runs on a configurable interval (default 30 minutes). Only exports data
 * that has changed since the last export cycle to avoid unnecessary uploads.
 */

import type { GraphRAGClient } from './graphrag';
import type { MemoryBlockManager } from '../storage/memory-blocks';
import type { ObservationLog } from '../storage/observation-log';
import type { ObservationEntry } from '@shared/agent-types';
import type { WorkingMemory } from '../storage/working-memory';

// ── Config ──────────────────────────────────────────────────────

export interface GraphRAGExportConfig {
  client: GraphRAGClient;
  memoryBlocks: MemoryBlockManager;
  observationLog: ObservationLog;
  workingMemory: WorkingMemory;
  exportIntervalMs: number;       // Default: 30 * 60_000
  autoReindexOnExport: boolean;   // Default: true
}

// ── Labels of persistent blocks worth exporting ────────────────

const EXPORTABLE_BLOCKS = [
  'user_profile',
  'active_projects',
  'people_network',
  'action_items',
  'decisions_made',
  'strategic_insights',
];

// ── Service ─────────────────────────────────────────────────────

export class GraphRAGExportService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastExportTimestamp = 0;
  private lastBlockVersions: Record<string, number> = {};
  private config: GraphRAGExportConfig;

  constructor(config: GraphRAGExportConfig) {
    this.config = config;
  }

  // ── Lifecycle ─────────────────────────────────────────────────

  start(): void {
    // First export after a short delay to let agents populate blocks
    setTimeout(() => this.runExport(), 60_000);
    this.timer = setInterval(() => this.runExport(), this.config.exportIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  // ── Export Cycle ──────────────────────────────────────────────

  private async runExport(): Promise<void> {
    try {
      let documentsUploaded = 0;

      documentsUploaded += await this.exportMemoryBlocks();
      documentsUploaded += await this.exportSessionDigest();
      documentsUploaded += await this.exportObservationSummary();

      if (documentsUploaded > 0 && this.config.autoReindexOnExport) {
        console.log(`[GraphRAG Export] ${documentsUploaded} documents uploaded — triggering re-index.`);
        await this.config.client.triggerIndex();
      }

      this.lastExportTimestamp = Date.now();
    } catch (err: any) {
      // Suppress ECONNREFUSED — GraphRAG server simply isn't running
      const cause = err?.cause;
      if (cause?.code === 'ECONNREFUSED' || err?.message?.includes('fetch failed')) {
        // Silent — GraphRAG is optional
        return;
      }
      console.error('[GraphRAG Export] Export cycle failed:', err);
    }
  }

  // ── Memory Blocks ─────────────────────────────────────────────

  private async exportMemoryBlocks(): Promise<number> {
    const sections: string[] = [];
    let hasChanges = false;

    for (const label of EXPORTABLE_BLOCKS) {
      const block = this.config.memoryBlocks.getBlock(label);
      if (!block?.value) continue;

      // Check if this block has changed since last export
      const prevVersion = this.lastBlockVersions[label] ?? -1;
      if (block.version !== prevVersion) {
        hasChanges = true;
      }
      this.lastBlockVersions[label] = block.version;

      sections.push(`## ${label.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}\n\n${block.value}`);
    }

    if (!hasChanges || sections.length === 0) return 0;

    const doc = `# Prism v2 — Memory Blocks Export\n\nExported: ${new Date().toISOString()}\n\n${sections.join('\n\n---\n\n')}`;

    await this.config.client.uploadDocument('prism-memory-blocks.txt', doc);
    return 1;
  }

  // ── Session Digest ────────────────────────────────────────────

  private async exportSessionDigest(): Promise<number> {
    const digestBlock = this.config.memoryBlocks.getBlock('digest');
    if (!digestBlock?.value || digestBlock.value.trim().length < 50) return 0;

    // Only export if digest changed since last export
    const prevVersion = this.lastBlockVersions['digest'] ?? -1;
    if (digestBlock.version === prevVersion) return 0;
    this.lastBlockVersions['digest'] = digestBlock.version;

    const doc = `# Prism v2 — Session Digest\n\nGenerated: ${new Date().toISOString()}\n\n${digestBlock.value}`;
    const name = `prism-digest-${Date.now()}.txt`;

    await this.config.client.uploadDocument(name, doc);
    return 1;
  }

  // ── Observation Summary ───────────────────────────────────────

  private async exportObservationSummary(): Promise<number> {
    if (this.lastExportTimestamp === 0) return 0; // Skip first run

    // Get recent observations and filter by timestamp
    const allRecent = this.config.observationLog.getRecent(200);
    const recent = allRecent.filter((o: ObservationEntry) => o.timestamp > this.lastExportTimestamp);

    if (!recent || recent.length < 5) return 0; // Not enough to be worth exporting

    // Focus on significant observations
    const significant = recent.filter((o: ObservationEntry) =>
      o.type === 'agent-decision' ||
      o.type === 'tool-invoked' ||
      o.type === 'block-modified',
    );

    if (significant.length === 0) return 0;

    const lines = significant.map((o: ObservationEntry) =>
      `- [${o.agentId}] ${o.summary}${o.reasoning ? ` (${o.reasoning})` : ''}`,
    );

    const doc = `# Prism v2 — Observation Summary\n\nPeriod: ${new Date(this.lastExportTimestamp).toISOString()} to ${new Date().toISOString()}\nEvents: ${significant.length}\n\n${lines.join('\n')}`;
    const name = `prism-observations-${Date.now()}.txt`;

    await this.config.client.uploadDocument(name, doc);
    return 1;
  }
}
