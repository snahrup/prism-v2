// ── Agent Identity & Lifecycle ────────────────────────────────

export type AgentId = 'chat' | 'listener' | 'memory' | 'summary' | 'task' | 'vision';

export type AgentStatus = 'starting' | 'healthy' | 'degraded' | 'unhealthy' | 'stopped';

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface AgentHealth {
  agentId: AgentId;
  status: AgentStatus;
  lastActivity: number;
  errorCount: number;
  circuitState: CircuitState;
  circuitOpenedAt?: number;
  uptime: number;
  queriesTotal: number;
  queriesFailed: number;
  avgResponseMs: number;
}

export interface AgentConfig {
  agentId: AgentId;
  model: string;
  maxTurns: number;
  persistSession: boolean;
  systemPromptBuilder: () => string;
  tools?: unknown[];
  healthCheckIntervalMs: number;
  restartPolicy: 'always' | 'on-failure' | 'never';
  maxRestarts: number;
  restartBackoffMs: number;
}

// ── Agent Runtime Events ─────────────────────────────────────

export type AgentEvent =
  | { type: 'agent:started'; agentId: AgentId; timestamp: number }
  | { type: 'agent:stopped'; agentId: AgentId; reason: string; timestamp: number }
  | { type: 'agent:error'; agentId: AgentId; error: string; timestamp: number }
  | { type: 'agent:health-changed'; agentId: AgentId; from: AgentStatus; to: AgentStatus; timestamp: number }
  | { type: 'agent:circuit-changed'; agentId: AgentId; from: CircuitState; to: CircuitState; timestamp: number }
  | { type: 'agent:restarting'; agentId: AgentId; attempt: number; maxAttempts: number; timestamp: number };

// ── Memory Blocks ───────────────────────────────────────────

export interface MemoryBlockSchema {
  label: string;          // e.g. 'meeting_context', 'user_profile'
  description: string;    // tells agents how to use this block
  maxChars: number;       // hard character limit (forces conciseness)
  owner: AgentId;         // which agent has primary write access
  readers: AgentId[];     // which agents can read
  persistent: boolean;    // survives session restart?
}

export interface MemoryBlockState {
  label: string;
  value: string;
  updatedAt: number;
  updatedBy: AgentId;
  version: number;
  charCount: number;
}

export interface MemoryBlockModification {
  label: string;
  agentId: AgentId;
  oldValue: string;
  newValue: string;
  reason: string;         // REQUIRED — agent must explain why
  timestamp: number;
  version: number;
}

// Default block schemas for the system
export const DEFAULT_MEMORY_BLOCKS: MemoryBlockSchema[] = [
  { label: 'user_profile', description: 'Facts about Steve: role, preferences, communication style, current priorities. Updated rarely.', maxChars: 2000, owner: 'memory', readers: ['chat', 'listener', 'summary', 'task', 'vision'], persistent: true },
  { label: 'meeting_context', description: 'Current/recent meeting context: who is present, what is being discussed, key decisions, action items mentioned. Updated in real-time by listener.', maxChars: 3000, owner: 'listener', readers: ['chat', 'memory', 'summary', 'task'], persistent: false },
  { label: 'active_projects', description: 'Current projects Steve is working on with status, blockers, and recent activity. Cross-referenced with Jira.', maxChars: 3000, owner: 'memory', readers: ['chat', 'listener', 'task'], persistent: true },
  { label: 'people_network', description: 'Key people Steve interacts with: name, role, relationship context, last interaction, important notes.', maxChars: 2000, owner: 'memory', readers: ['chat', 'listener'], persistent: true },
  { label: 'screen_context', description: 'What is currently on screen: active applications, visible content summaries, detected context (email being read, Jira board, IDE file). Updated by vision agent.', maxChars: 2000, owner: 'vision', readers: ['chat', 'listener', 'memory'], persistent: false },
  { label: 'transcript_summary', description: 'Rolling compressed summary of transcript so far. Newest entries verbatim at bottom, older entries summarized. Updated by listener every 20s.', maxChars: 4000, owner: 'listener', readers: ['chat', 'memory', 'summary', 'task'], persistent: false },
  { label: 'coaching', description: 'Current coaching suggestions and real-time tips for active conversation. Updated by listener agent.', maxChars: 1500, owner: 'listener', readers: ['chat'], persistent: false },
  { label: 'action_items', description: 'Extracted action items from all sources with owner, deadline, status, source reference.', maxChars: 2000, owner: 'task', readers: ['chat', 'memory', 'summary'], persistent: true },
  { label: 'decisions_made', description: 'Key decisions made in meetings/conversations with context, rationale, who decided, and timestamp.', maxChars: 2000, owner: 'memory', readers: ['chat', 'summary', 'task'], persistent: true },
  { label: 'open_questions', description: 'Unresolved questions and ambiguities detected from transcript and context that may need follow-up.', maxChars: 1500, owner: 'memory', readers: ['chat', 'listener'], persistent: false },
  { label: 'calendar_awareness', description: 'Upcoming meetings/events in next 24h with prep context, attendee notes, and relevant background.', maxChars: 2000, owner: 'memory', readers: ['chat', 'listener', 'task'], persistent: false },
  { label: 'communication_threads', description: 'Active email/Teams threads that need attention, with status and context summaries.', maxChars: 2000, owner: 'memory', readers: ['chat', 'task'], persistent: false },
  { label: 'strategic_insights', description: 'Cross-session patterns, hypotheses, and strategic observations. The memory agent writes its deep analysis here.', maxChars: 3000, owner: 'memory', readers: ['chat'], persistent: true },
  { label: 'chat_context', description: 'Summary of recent chat conversation with the user for continuity across agent invocations.', maxChars: 2000, owner: 'chat', readers: ['memory', 'summary'], persistent: false },
  { label: 'digest', description: 'Latest session digest/summary. Written by summary agent.', maxChars: 3000, owner: 'summary', readers: ['chat', 'memory'], persistent: false },
  { label: 'graphrag_context', description: 'Cached GraphRAG knowledge graph context. Contains recent query results, entity highlights, and enriched context from periodic knowledge graph warming. Read by agents to get relational intelligence without querying directly.', maxChars: 3000, owner: 'chat', readers: ['memory', 'listener', 'summary'], persistent: false },
];

// ── Observation Log ─────────────────────────────────────────

export type ObservationType =
  | 'block-modified'
  | 'agent-message'
  | 'tool-invoked'
  | 'tool-result'
  | 'agent-decision'
  | 'failure'
  | 'recovery'
  | 'vision-capture'
  | 'context-budget-trim'
  | 'subprocess-spawn'
  | 'subprocess-exit'
  | 'knowledge-extraction'
  | 'soul-update';

export interface ObservationEntry {
  id: string;
  timestamp: number;
  agentId: AgentId;
  type: ObservationType;
  summary: string;        // human-readable one-liner
  detail: string;         // full structured data (JSON)
  reasoning?: string;     // WHY the agent did this
}

// ── Context Budget ──────────────────────────────────────────

export interface ContextBudgetConfig {
  maxTokens: number;
  reservedForResponse: number;   // tokens reserved for model output
  staticPrefixTokens: number;    // measured once, cached
  blockBudget: number;           // tokens allocated to memory blocks
  transcriptBudget: number;      // tokens for transcript/history
}

// ── Vision Captures ─────────────────────────────────────────

export interface VisionCapture {
  id: string;
  timestamp: number;
  monitors: VisionMonitorCapture[];
  analysis?: VisionAnalysis;
}

export interface VisionMonitorCapture {
  monitorIndex: number;
  width: number;
  height: number;
  screenshotPath: string;   // path to saved screenshot
  thumbnailDataUrl?: string; // base64 data URL for thumbnail rendering (optional, not persisted to DB)
  ocrText: string;
  activeWindow: string;     // foreground window title
}

export interface VisionAnalysis {
  applications: string[];        // detected apps on screen
  contextSummary: string;        // "User is viewing Jira board for FMD_FRAMEWORK"
  detectedEntities: string[];    // people, projects, tickets mentioned on screen
  changeFromPrevious: string;    // what changed since last capture
  confidence: number;
}
