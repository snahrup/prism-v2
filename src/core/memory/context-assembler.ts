import { EventEmitter } from 'events';
import type { AgentId } from '../../shared/agent-types';
import type {
  ContextPacket,
  ContextSignal,
  SoulDocument,
  KnowledgeItem,
  KnowledgeCategory,
} from '../../shared/knowledge-types';
import { SalienceRanker } from './salience-ranker';
import type { KnowledgeStore } from '../storage/knowledge-store';
import type { PersistentStore } from '../storage/persistent-store';
import type { WorkingMemory } from '../storage/working-memory';
import type { MemoryBlockManager } from '../storage/memory-blocks';
import type { ObservationLog } from '../storage/observation-log';
import { estimateTokens } from '../agents/context-budget';
import type { SufficiencyJudge } from './sufficiency-judge';

// ── Constants ───────────────────────────────────────────────────

const TICK_INTERVAL_MS = 30_000;
const MAX_ITEMS_PER_PACKET = 20;
const MAX_CATEGORIES_PER_PACKET = 5;
const TARGET_PACKET_TOKENS = 6000;
const AGENT_IDS: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

// ── ContextAssembler ────────────────────────────────────────────

/**
 * ContextAssembler — the key innovation in Prism's knowledge layer.
 *
 * Runs on a 30-second tick, reads environmental signals, evaluates
 * category triggers, and pushes pre-built context packets to each agent
 * BEFORE they need them. Agents pull from _packets rather than querying
 * storage at inference time — zero-latency context delivery.
 *
 * Emits 'packet' event with { agentId, packet } on each assembly cycle.
 */
export class ContextAssembler extends EventEmitter {
  private _timer: ReturnType<typeof setInterval> | null = null;
  private _warmupTimer: ReturnType<typeof setTimeout> | null = null;
  private _packets: Map<AgentId, ContextPacket> = new Map();
  private readonly _ranker = new SalienceRanker();

  constructor(
    private readonly knowledgeStore: KnowledgeStore,
    private readonly persistentStore: PersistentStore,
    private readonly workingMemory: WorkingMemory,
    private readonly memoryBlocks: MemoryBlockManager,
    private readonly observationLog: ObservationLog,
    private readonly sufficiencyJudge?: SufficiencyJudge,
  ) {
    super();
  }

  // ── Lifecycle ────────────────────────────────────────────────

  /**
   * Start the assembly cycle.
   * First tick is delayed by 10 seconds to let the system warm up,
   * then runs every 30 seconds.
   */
  start(): void {
    if (this._timer || this._warmupTimer) return;

    this._warmupTimer = setTimeout(() => {
      this._warmupTimer = null;
      void this.tick();
      this._timer = setInterval(() => void this.tick(), TICK_INTERVAL_MS);
    }, 10_000);
  }

  /**
   * Stop the assembly cycle and clear pending timers.
   */
  stop(): void {
    if (this._warmupTimer) {
      clearTimeout(this._warmupTimer);
      this._warmupTimer = null;
    }
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  // ── Public accessors ─────────────────────────────────────────

  /** Returns the most recently assembled packet for the given agent, or undefined. */
  getPacket(agentId: AgentId): ContextPacket | undefined {
    return this._packets.get(agentId);
  }

  /** Returns all assembled packets as a Map<AgentId, ContextPacket>. */
  getAllPackets(): Map<AgentId, ContextPacket> {
    return new Map(this._packets);
  }

  // ── Main assembly cycle ──────────────────────────────────────

  /**
   * Main assembly cycle — called every 30 seconds.
   * NEVER throws; all errors are caught and logged to console.error.
   */
  async tick(): Promise<void> {
    try {
      // 1. Gather environmental signals
      const signals = this._gatherSignals();

      // 2. Evaluate category triggers — updates salience scores in DB
      const boostedCategories = this.knowledgeStore.evaluateTriggers(signals);

      // 3. Assemble a context packet for each agent
      for (const agentId of AGENT_IDS) {
        const packet = await this._assembleForAgent(agentId, signals, boostedCategories);
        this._packets.set(agentId, packet);
        this.emit('packet', { agentId, packet });
      }
    } catch (err) {
      console.error('[ContextAssembler] tick() error:', err);
    }
  }

  // ── Private: signal gathering ────────────────────────────────

  /**
   * Reads environmental signals from the current moment and memory blocks.
   */
  private _gatherSignals(): ContextSignal[] {
    const signals: ContextSignal[] = [];
    const now = new Date();

    // time_of_day: HH:MM format
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    signals.push({ type: 'time_of_day', value: `${hh}:${mm}` });

    // day_of_week: full day name
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    signals.push({ type: 'day_of_week', value: days[now.getDay()] });

    // app_detected: from screen_context memory block (parse JSON)
    try {
      const screenBlock = this.memoryBlocks.getBlock('screen_context');
      if (screenBlock?.value) {
        const parsed = JSON.parse(screenBlock.value) as Record<string, unknown>;
        const app =
          (parsed['activeApp'] as string) ||
          (parsed['app'] as string) ||
          (parsed['application'] as string);
        if (app && typeof app === 'string') {
          signals.push({ type: 'app_detected', value: app });
        }
      }
    } catch {
      // Non-JSON or missing block — silently skip
    }

    // meeting_active: from meeting_context block (truthy = 'true')
    try {
      const meetingBlock = this.memoryBlocks.getBlock('meeting_context');
      if (meetingBlock?.value) {
        const parsed = JSON.parse(meetingBlock.value) as Record<string, unknown>;
        const active =
          parsed['active'] || parsed['meetingActive'] || parsed['inMeeting'];
        if (active) {
          signals.push({ type: 'meeting_active', value: 'true' });
        }
      }
    } catch {
      // Non-JSON or missing block — check for simple truthy string
      const meetingBlock = this.memoryBlocks.getBlock('meeting_context');
      if (meetingBlock?.value && meetingBlock.value.trim().length > 0) {
        signals.push({ type: 'meeting_active', value: 'true' });
      }
    }

    // recent_topics: from transcript_summary block (first 200 chars)
    try {
      const transcriptBlock = this.memoryBlocks.getBlock('transcript_summary');
      if (transcriptBlock?.value) {
        const summary = transcriptBlock.value.slice(0, 200);
        if (summary.trim().length > 0) {
          signals.push({ type: 'recent_topics', value: summary });
        }
      }
    } catch {
      // Missing block — skip
    }

    return signals;
  }

  // ── Private: packet assembly ─────────────────────────────────

  /**
   * Assembles a ContextPacket for the given agent.
   * Uses boostedCategories from evaluateTriggers as the primary signal,
   * supplemented by all categories with salience > 0.6 or proactiveFor match.
   */
  private async _assembleForAgent(
    agentId: AgentId,
    signals: ContextSignal[],
    boostedCategories: KnowledgeCategory[],
  ): Promise<ContextPacket> {
    // 1. Load soul from persistentStore
    const soulRecord = this.persistentStore.get('soul', agentId);
    let soul: SoulDocument | null = null;
    if (soulRecord?.value) {
      try {
        soul = JSON.parse(soulRecord.value) as SoulDocument;
      } catch {
        soul = null;
      }
    }

    // 2. Get all categories, then filter to ones relevant to this agent
    const allCategories = this.knowledgeStore.listCategories(200);
    const relevantCategories = allCategories
      .filter(cat =>
        cat.proactiveFor.includes(agentId) || cat.salience > 0.6
      )
      .sort((a, b) => b.salience - a.salience)
      .slice(0, MAX_CATEGORIES_PER_PACKET);

    // Merge in boosted categories that aren't already included
    const relevantIds = new Set(relevantCategories.map(c => c.id));
    for (const boosted of boostedCategories) {
      if (relevantIds.has(boosted.id)) continue;
      if (relevantCategories.length >= MAX_CATEGORIES_PER_PACKET) break;
      relevantCategories.push(boosted);
      relevantIds.add(boosted.id);
    }

    // 3. Sufficiency check: do we need item-level detail?
    let skipItemRetrieval = false;
    if (this.sufficiencyJudge && relevantCategories.length >= 2) {
      const result = await this.sufficiencyJudge.judge(
        relevantCategories,
        agentId === 'memory' || agentId === 'listener' ? 'background-tick' : 'context-assembly',
      );
      if (result.verdict === 'enough') {
        skipItemRetrieval = true;
      }
    }

    // 4. Collect items from relevant categories ranked by salience
    //    (only if sufficiency check says MORE, or no judge present)
    const collectedItems: KnowledgeItem[] = [];
    if (!skipItemRetrieval) {
      const itemIdSet = new Set<string>();
      const candidateItems: KnowledgeItem[] = [];

      // Gather candidate items from relevant categories
      for (const cat of relevantCategories) {
        for (const itemId of cat.itemIds) {
          if (itemIdSet.has(itemId)) continue;
          const item = this.knowledgeStore.getItem(itemId);
          if (item) {
            candidateItems.push(item);
            itemIdSet.add(itemId);
          }
        }
      }

      // Add top items by importance as additional candidates
      const topItems = this.knowledgeStore.listByImportance(MAX_ITEMS_PER_PACKET * 2);
      for (const item of topItems) {
        if (itemIdSet.has(item.id)) continue;
        candidateItems.push(item);
        itemIdSet.add(item.id);
      }

      // Rank all candidates by salience and take top N
      const ranked = this._ranker.rankItems(candidateItems);
      collectedItems.push(...ranked.slice(0, MAX_ITEMS_PER_PACKET).map(r => r.item));
    }

    // 5. Touch accessed items to update last_accessed + access_count
    for (const item of collectedItems) {
      this.knowledgeStore.touchItem(item.id);
    }

    // 6. Find contradictions to surface
    const contradictions: Array<[KnowledgeItem, KnowledgeItem]> = [];
    for (const item of collectedItems) {
      if (item.contradicts.length === 0) continue;
      for (const contradictedId of item.contradicts) {
        const contradicted = this.knowledgeStore.getItem(contradictedId);
        if (contradicted) {
          contradictions.push([item, contradicted]);
          break; // surface at most one contradiction per item
        }
      }
    }

    // 7. Estimate tokens for all items and soul
    let totalTokens = 0;
    const soulText = soul ? JSON.stringify(soul) : '';
    totalTokens += estimateTokens(soulText);
    for (const item of collectedItems) {
      totalTokens += estimateTokens(item.content);
    }
    for (const cat of relevantCategories) {
      totalTokens += estimateTokens(cat.description);
    }

    // 8. Trim items if over TARGET_PACKET_TOKENS
    if (totalTokens > TARGET_PACKET_TOKENS) {
      // Remove lowest-importance items first until we're under budget
      const sortedByImportance = [...collectedItems].sort(
        (a, b) => a.importance - b.importance,
      );
      for (const item of sortedByImportance) {
        if (totalTokens <= TARGET_PACKET_TOKENS) break;
        const idx = collectedItems.indexOf(item);
        if (idx !== -1) {
          collectedItems.splice(idx, 1);
          totalTokens -= estimateTokens(item.content);
        }
      }
    }

    // 9. Build assembly reason
    const reason = this._buildAssemblyReason(signals, relevantCategories);

    return {
      agentId,
      soul,
      relevantCategories,
      recentItems: collectedItems,
      contradictions,
      totalTokens,
      assembledAt: Date.now(),
      reason,
    };
  }

  // ── Private: reason string ───────────────────────────────────

  /**
   * Builds a human-readable reason string summarising why this context
   * was selected for this tick.
   */
  private _buildAssemblyReason(
    signals: ContextSignal[],
    categories: KnowledgeCategory[],
  ): string {
    const parts: string[] = [];

    const timeSignal = signals.find(s => s.type === 'time_of_day');
    const daySignal = signals.find(s => s.type === 'day_of_week');
    const appSignal = signals.find(s => s.type === 'app_detected');
    const meetingSignal = signals.find(s => s.type === 'meeting_active');
    const topicsSignal = signals.find(s => s.type === 'recent_topics');

    if (timeSignal && daySignal) {
      parts.push(`${daySignal.value} at ${timeSignal.value}`);
    }

    if (meetingSignal) {
      parts.push('meeting in progress');
    }

    if (appSignal) {
      parts.push(`active app: ${appSignal.value}`);
    }

    if (topicsSignal) {
      const snippet = topicsSignal.value.slice(0, 80).replace(/\n/g, ' ');
      parts.push(`recent topics: "${snippet}"`);
    }

    if (categories.length > 0) {
      const catNames = categories.slice(0, 3).map(c => c.name).join(', ');
      const more = categories.length > 3 ? ` (+${categories.length - 3} more)` : '';
      parts.push(`triggered categories: ${catNames}${more}`);
    } else {
      parts.push('no categories triggered — using high-importance fallback');
    }

    return parts.join('; ');
  }
}
