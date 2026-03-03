import type { TranscriptEntry, Suggestion, ChatMessage, CortexInsight, CortexHypothesis, CalendarEvent } from '@shared/types';
import type { AgentReport } from '@shared/message-types';

/**
 * Tier 1: Working Memory — in-process volatile caches.
 * Replaces v1's SharedState with cleaner TTL semantics and change notifications.
 * Everything here is lost on restart (intentional — volatile by design).
 */

type ChangeListener = (key: string) => void;

interface TTLEntry<T> {
  data: T;
  cachedAt: number;
  ttlMs: number;
}

export class WorkingMemory {
  // ── Live data (no TTL, updated in real-time) ───────────────
  private transcript: TranscriptEntry[] = [];
  private chatHistory: ChatMessage[] = [];
  private suggestions: Map<string, Suggestion[]> = new Map(); // keyed by agent
  private pendingReports: AgentReport[] = [];
  private listeners: ChangeListener[] = [];

  // ── TTL-cached data ────────────────────────────────────────
  private cache = new Map<string, TTLEntry<unknown>>();

  // ── Change Notification ────────────────────────────────────

  onChange(listener: ChangeListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify(key: string): void {
    for (const listener of this.listeners) {
      try { listener(key); } catch { /* swallow */ }
    }
  }

  // ── Transcript ─────────────────────────────────────────────

  appendTranscript(entry: TranscriptEntry): void {
    this.transcript.push(entry);
    // Keep last 2000 entries in memory
    if (this.transcript.length > 2000) {
      this.transcript = this.transcript.slice(-1500);
    }
    this.notify('transcript');
  }

  getTranscript(limit?: number): TranscriptEntry[] {
    if (limit) return this.transcript.slice(-limit);
    return [...this.transcript];
  }

  getTranscriptText(limit = 50): string {
    return this.transcript
      .slice(-limit)
      .map(e => `[${e.speaker}] ${e.text}`)
      .join('\n');
  }

  clearTranscript(): void {
    this.transcript = [];
    this.notify('transcript');
  }

  // ── Chat History ───────────────────────────────────────────

  appendChat(message: ChatMessage): void {
    this.chatHistory.push(message);
    if (this.chatHistory.length > 500) {
      this.chatHistory = this.chatHistory.slice(-400);
    }
    this.notify('chatHistory');
  }

  getChatHistory(limit?: number): ChatMessage[] {
    if (limit) return this.chatHistory.slice(-limit);
    return [...this.chatHistory];
  }

  clearChat(): void {
    this.chatHistory = [];
    this.notify('chatHistory');
  }

  // ── Suggestions (per-agent namespaced) ─────────────────────

  addSuggestion(agentId: string, suggestion: Suggestion): void {
    const list = this.suggestions.get(agentId) || [];
    list.push(suggestion);
    // Keep last 100 per agent
    if (list.length > 100) list.splice(0, list.length - 80);
    this.suggestions.set(agentId, list);
    this.notify(`suggestions:${agentId}`);
  }

  getSuggestions(agentId: string, limit?: number): Suggestion[] {
    const list = this.suggestions.get(agentId) || [];
    if (limit) return list.slice(-limit);
    return [...list];
  }

  // ── Memory Blocks (in-memory mirror of SQLite state) ─────────
  private blocks = new Map<string, { value: string; updatedAt: number; updatedBy: string; version: number }>();

  getBlock(label: string): string {
    return this.blocks.get(label)?.value ?? '';
  }

  getBlockState(label: string): { value: string; updatedAt: number; updatedBy: string; version: number } | null {
    return this.blocks.get(label) ?? null;
  }

  getAllBlocks(): Map<string, { value: string; updatedAt: number; updatedBy: string; version: number }> {
    return new Map(this.blocks);
  }

  setBlock(label: string, value: string, agentId: string): void {
    const existing = this.blocks.get(label);
    const version = (existing?.version ?? 0) + 1;
    this.blocks.set(label, { value, updatedAt: Date.now(), updatedBy: agentId, version });
    this.notify(`block:${label}`);
  }

  // ── Agent Reports Queue ────────────────────────────────────

  pushReport(report: AgentReport): void {
    this.pendingReports.push(report);
    if (this.pendingReports.length > 200) {
      this.pendingReports = this.pendingReports.slice(-150);
    }
    this.notify('reports');
  }

  consumeReports(): AgentReport[] {
    const reports = this.pendingReports;
    this.pendingReports = [];
    return reports;
  }

  getRecentReports(limit = 20): AgentReport[] {
    return this.pendingReports.slice(-limit);
  }

  // ── TTL Cache (generic) ────────────────────────────────────

  setCache<T>(key: string, data: T, ttlMs = 300_000): void {
    this.cache.set(key, { data, cachedAt: Date.now(), ttlMs });
    this.notify(`cache:${key}`);
  }

  getCache<T>(key: string): T | null {
    const entry = this.cache.get(key) as TTLEntry<T> | undefined;
    if (!entry) return null;
    if (Date.now() - entry.cachedAt > entry.ttlMs) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  invalidateCache(key: string): void {
    this.cache.delete(key);
  }

  // ── Output Cache (prevents context bloat from large tool results) ──
  private outputCache = new Map<string, { preview: string; fullOutput: string; createdAt: number }>();
  private static OUTPUT_CACHE_THRESHOLD = 1500; // chars

  cacheOutput(toolName: string, output: string): string | null {
    if (output.length <= WorkingMemory.OUTPUT_CACHE_THRESHOLD) return null;
    const refId = `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const preview = output.slice(0, 160).replace(/\n/g, ' ');
    this.outputCache.set(refId, { preview, fullOutput: output, createdAt: Date.now() });
    return refId;
  }

  getFullOutput(refId: string): string | null {
    return this.outputCache.get(refId)?.fullOutput ?? null;
  }

  getCachedOutputPreview(refId: string): string | null {
    const entry = this.outputCache.get(refId);
    return entry ? `[CACHED: ${refId} — "${entry.preview}..."]` : null;
  }

  pruneOutputCache(maxAge = 3600_000): void {
    const cutoff = Date.now() - maxAge;
    for (const [key, entry] of this.outputCache) {
      if (entry.createdAt < cutoff) this.outputCache.delete(key);
    }
  }

  // ── Convenience: commonly cached data ──────────────────────

  setCortexInsights(insights: CortexInsight[]): void {
    this.setCache('cortexInsights', insights, 600_000); // 10 min TTL
  }

  getCortexInsights(): CortexInsight[] {
    return this.getCache<CortexInsight[]>('cortexInsights') || [];
  }

  setHypotheses(hypotheses: CortexHypothesis[]): void {
    this.setCache('hypotheses', hypotheses, 600_000);
  }

  getHypotheses(): CortexHypothesis[] {
    return this.getCache<CortexHypothesis[]>('hypotheses') || [];
  }

  setCalendarEvents(events: CalendarEvent[]): void {
    this.setCache('calendarEvents', events, 300_000); // 5 min TTL
  }

  getCalendarEvents(): CalendarEvent[] {
    return this.getCache<CalendarEvent[]>('calendarEvents') || [];
  }

  setNotionContext(markdown: string): void {
    this.setCache('notionContext', markdown, 300_000);
  }

  getNotionContext(): string | null {
    return this.getCache<string>('notionContext');
  }

  // ── Full Context Snapshot (for system prompts) ─────────────

  getContextSnapshot(): {
    recentTranscript: string;
    recentChat: ChatMessage[];
    cortexInsights: CortexInsight[];
    hypotheses: CortexHypothesis[];
    calendarEvents: CalendarEvent[];
    notionContext: string | null;
    memoryBlocks: Record<string, string>;  // label → value
  } {
    const blockEntries: Record<string, string> = {};
    for (const [label, state] of this.blocks) {
      blockEntries[label] = state.value;
    }
    return {
      recentTranscript: this.getTranscriptText(30),
      recentChat: this.getChatHistory(20),
      cortexInsights: this.getCortexInsights(),
      hypotheses: this.getHypotheses(),
      calendarEvents: this.getCalendarEvents(),
      notionContext: this.getNotionContext(),
      memoryBlocks: blockEntries,
    };
  }

  // ── Reset ──────────────────────────────────────────────────

  reset(): void {
    this.transcript = [];
    this.chatHistory = [];
    this.suggestions.clear();
    this.pendingReports = [];
    this.cache.clear();
    this.blocks.clear();
    this.outputCache.clear();
    this.notify('reset');
  }
}
