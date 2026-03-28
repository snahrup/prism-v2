// ── Core Application Types ───────────────────────────────────

export type AssistantMode = 'proactive' | 'attentive' | 'laid-back' | 'meeting' | 'focus';

export type AppView =
  | 'listening'
  | 'settings'
  | 'digest'
  | 'cortex'
  | 'tasks'
  | 'memory'
  | 'actions'
  | 'activity'
  | 'jira-board'
  | 'email'
  | 'calendar'
  | 'teams'
  | 'workflows'
  | 'meeting'
  | 'vision'
  | 'email-templates'
  | 'status-jobs';

export interface PrismSettings {
  deepgramApiKey: string;
  notionApiKey: string;
  notionFeedPageId: string;
  defaultMode: AssistantMode;
  selectedMicDeviceId?: string;
  elevenLabsApiKey?: string;
  elevenLabsAgentId?: string;
  openaiApiKey?: string;
  visionEnabled?: boolean;
  visionIgnoredWindows?: string[];
  outlookClientId?: string;
  outlookTenantId?: string;
  jiraBaseUrl?: string;
  jiraEmail?: string;
  jiraApiToken?: string;
  jiraDefaultProject?: string;
  jiraProjects?: string;
  actionEngineEnabled?: boolean;
  actionAutoExecuteThreshold?: number;
  actionMaxConcurrentAgents?: number;
  actionDefaultModel?: string;
  // GraphRAG Workbench
  graphragBaseUrl?: string;          // Default: 'http://localhost:3000'
  graphragExportIntervalMs?: number; // Default: 30 * 60_000 (30 min)
  graphragWarmingEnabled?: boolean;  // Default: false (opt-in)
}

// ── Transcript & Chat ────────────────────────────────────────

export interface TranscriptEntry {
  id: string;
  speaker: string;
  text: string;
  timestamp: number;
  isFinal: boolean;
}

export interface Suggestion {
  id: string;
  type: 'suggest' | 'correction' | 'data' | 'redirect' | 'status';
  content: string;
  timestamp: number;
}

export type ChatMessageRole = 'user' | 'assistant' | 'system';

export interface ChatImageAttachment {
  id: string;
  base64: string;
  mediaType: string;
  filename: string;
  width?: number;
  height?: number;
  sizeBytes: number;
}

export interface ChatFileAttachment {
  id: string;
  filename: string;
  content: string;
  language?: string;
  sizeBytes: number;
}

export interface ChatMessage {
  id: string;
  role: ChatMessageRole;
  content: string;
  timestamp: number;
  images?: ChatImageAttachment[];
  files?: ChatFileAttachment[];
  thinking?: string;
  source?: string;
  metadata?: Record<string, unknown>;
}

export interface ChatPayload {
  text: string;
  images?: Array<{ base64: string; mediaType: string; filename: string }>;
  files?: Array<{ filename: string; content: string; language?: string }>;
}

export const CHAT_LIMITS = {
  MAX_IMAGE_BYTES: 5 * 1024 * 1024,
  MAX_IMAGES_PER_MESSAGE: 5,
  MAX_FILE_BYTES: 100 * 1024,
  MAX_FILES_PER_MESSAGE: 3,
  MAX_TOTAL_PAYLOAD_BYTES: 20 * 1024 * 1024,
} as const;

// ── Session ──────────────────────────────────────────────────

export interface PrismSession {
  id: string;
  startTime: number;
  endTime?: number;
  context: string;
  transcript: TranscriptEntry[];
  suggestions: Suggestion[];
  chatMessages?: ChatMessage[];
  aiConversation: Array<{ role: 'user' | 'assistant'; content: string }>;
  digest?: string;
  contextUpdates?: string;
  mode: AssistantMode;
}

// ── Outlook / Email ──────────────────────────────────────────

export interface OutlookEmail {
  id: string;
  subject: string;
  from: { name: string; address: string };
  toRecipients: Array<{ name: string; address: string }>;
  ccRecipients: Array<{ name: string; address: string }>;
  bodyPreview: string;
  body: { contentType: string; content: string };
  receivedDateTime: string;
  isRead: boolean;
  hasAttachments: boolean;
  importance: 'low' | 'normal' | 'high';
  flag: { flagStatus: string };
  conversationId: string;
  parentFolderId: string;
  webLink: string;
}

export interface OutlookDraft {
  subject: string;
  body: string;
  bodyType?: 'text' | 'html';
  toRecipients: string[];
  ccRecipients?: string[];
  importance?: 'low' | 'normal' | 'high';
}

export type OutlookAuthStatus = {
  authenticated: boolean;
  userEmail: string;
  error?: string;
};

// ── Calendar ─────────────────────────────────────────────────

export type BusyStatus = 'free' | 'tentative' | 'busy' | 'oof' | 'working-elsewhere';
export type MeetingResponse = 'accept' | 'tentative' | 'decline';

export interface CalendarEvent {
  entryId: string;
  subject: string;
  start: string;
  end: string;
  duration: number;
  location: string;
  body: string;
  organizer: string;
  busyStatus: BusyStatus;
  isRecurring: boolean;
  allDayEvent: boolean;
  meetingStatus: 'non-meeting' | 'meeting' | 'received' | 'canceled';
  responseStatus: 'none' | 'organized' | 'tentative' | 'accepted' | 'declined';
  attendees: CalendarAttendee[];
  categories: string[];
  reminder: number;
}

export interface CalendarAttendee {
  name: string;
  email: string;
  type: 'required' | 'optional';
  responseStatus: 'none' | 'organized' | 'tentative' | 'accepted' | 'declined';
}

export interface CalendarCreateRequest {
  subject: string;
  start: string;
  end: string;
  location?: string;
  body?: string;
  attendees?: { required?: string[]; optional?: string[] };
  busyStatus?: BusyStatus;
  reminder?: number;
  categories?: string[];
  isMeeting?: boolean;
}

// ── Jira ─────────────────────────────────────────────────────

export interface JiraIssue {
  key: string;
  summary: string;
  description: string;
  status: { name: string; id: string };
  priority: { name: string };
  assignee: { displayName: string; emailAddress: string } | null;
  created: string;
  updated: string;
  duedate: string | null;
  labels: string[];
  issuetype: { name: string };
  project: { key: string; name: string };
  parentKey: string | null;
  subtaskCount: number;
  transitions?: Array<{ id: string; name: string; to: { name: string } }>;
  timeTracking?: JiraTimeTracking;
  attachments?: JiraAttachment[];
}

export interface JiraAttachment {
  id: string;
  filename: string;
  mimeType: string;
  content: string;
  thumbnail: string;
  size: number;
}

export interface JiraTimeTracking {
  originalEstimate?: string;
  remainingEstimate?: string;
  timeSpent?: string;
  originalEstimateSeconds?: number;
  remainingEstimateSeconds?: number;
  timeSpentSeconds?: number;
}

export interface JiraComment {
  id: string;
  author: { displayName: string; emailAddress: string };
  body: string;
  created: string;
  updated: string;
}

export interface JiraWorklog {
  id: string;
  author: { displayName: string; emailAddress: string };
  comment?: string;
  timeSpent: string;
  timeSpentSeconds: number;
  started: string;
  created: string;
}

export interface JiraProject {
  key: string;
  name: string;
  id: string;
}

export interface JiraProjectStatus {
  name: string;
  id: string;
  categoryKey: string;
  categoryName: string;
}

export interface JiraConnectionStatus {
  connected: boolean;
  serverUrl?: string;
  userEmail?: string;
  error?: string;
}

// ── Email Templates ──────────────────────────────────────────

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  htmlBody: string;
  variables: string[];
  created: number;
  updated: number;
  lastUsed?: number;
}

// ── Workflow Engine ──────────────────────────────────────────

export type WorkflowTriggerType = 'cron' | 'interval' | 'event' | 'manual';

export interface WorkflowTrigger {
  type: WorkflowTriggerType;
  cron?: string;
  intervalMs?: number;
  event?: string;
}

export type VariableSource =
  | { source: 'date'; format: string }
  | { source: 'jira'; jql: string; maxResults?: number; outputFormat?: 'summary' | 'full' | 'count' }
  | { source: 'calendar'; hoursAhead?: number; hoursBehind?: number; maxEvents?: number }
  | { source: 'email'; folder?: string; maxItems?: number; unreadOnly?: boolean }
  | { source: 'transcript'; maxChars?: number }
  | { source: 'static'; value: string }
  | { source: 'cortex'; maxInsights?: number; insightType?: string }
  | { source: 'ai'; prompt: string; includeContext?: ('transcript' | 'calendar' | 'jira')[] };

export interface WorkflowAction {
  type: 'email-send' | 'teams-message' | 'jira-update' | 'custom';
  templateId?: string;
  recipients?: string[];
  variableSources: Record<string, VariableSource>;
  requiresApproval: boolean;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description?: string;
  trigger: WorkflowTrigger;
  actions: WorkflowAction[];
  enabled: boolean;
  created: number;
  updated: number;
  lastRun?: number;
  nextRun?: number;
  runCount: number;
}

export type WorkflowExecutionStatus = 'running' | 'completed' | 'failed' | 'awaiting-approval' | 'cancelled';

export interface WorkflowExecution {
  id: string;
  workflowId: string;
  status: WorkflowExecutionStatus;
  started: number;
  completed?: number;
  resolvedVariables: Record<string, string>;
  actionResults: Array<{
    actionIndex: number;
    type: string;
    status: 'success' | 'failed' | 'skipped' | 'awaiting-approval';
    actionId?: string;
    error?: string;
  }>;
  error?: string;
}

// ── Tasks ────────────────────────────────────────────────────

export type TaskSource = 'transcript' | 'email' | 'jira' | 'screen' | 'cortex' | 'manual';
export type TaskPriority = 'critical' | 'high' | 'medium' | 'low';
export type TaskStatus = 'inbox' | 'active' | 'blocked' | 'done' | 'deferred';

export interface PrismTask {
  id: string;
  title: string;
  detail: string;
  source: TaskSource;
  sourceRef?: string;
  status: TaskStatus;
  priority: TaskPriority;
  created: number;
  updated: number;
  dueDate?: number;
  tags: string[];
  jiraKey?: string;
  jiraStatus?: string;
  blockedBy?: string[];
  history: Array<{
    timestamp: number;
    type: 'created' | 'status-change' | 'priority-change' | 'jira-sync' | 'inferred-update';
    detail: string;
    actor: 'ai' | 'human';
  }>;
  confidence: number;
  surfacedCount: number;
}

// ── Actions ──────────────────────────────────────────────────

export type ActionType =
  | 'spawn-agent'
  | 'jira-create'
  | 'jira-transition'
  | 'jira-comment'
  | 'nexus-message'
  | 'nexus-memory'
  | 'notion-update'
  | 'email-draft'
  | 'email-reply'
  | 'email-send'
  | 'calendar-create'
  | 'calendar-respond'
  | 'calendar-cancel'
  | 'task-create'
  | 'task-update'
  | 'teams-send'
  | 'pr-create'
  | 'build-run'
  | 'custom';

export type ActionRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type ActionStatus = 'pending-approval' | 'approved' | 'running' | 'completed' | 'failed' | 'rejected' | 'cancelled';
export type ActionSource = 'cortex' | 'task-agent' | 'chat' | 'transcript' | 'widget' | 'approval-chain';

export interface ActionCard {
  id: string;
  type: ActionType;
  source: ActionSource;
  title: string;
  description: string;
  riskLevel: ActionRiskLevel;
  status: ActionStatus;
  payload: Record<string, unknown>;
  reasoning?: string;
  created: number;
  resolved?: number;
  resolvedBy?: 'human' | 'auto';
  result?: string;
  error?: string;
}

// ── Cortex ───────────────────────────────────────────────────

export type CortexInsightType = 'connection' | 'pattern' | 'recommendation' | 'hypothesis' | 'contradiction' | 'opportunity';
export type HypothesisStatus = 'forming' | 'strengthening' | 'weakening' | 'confirmed' | 'rejected';

export interface CortexInsight {
  id: string;
  type: CortexInsightType;
  title: string;
  summary: string;
  reasoning: {
    trigger: string;
    observations: string[];
    connections: Array<{ from: string; to: string; relationship: string; significance: string }>;
    chain: string[];
    alternatives_considered: string[];
    confidence: number;
    confidence_factors: string[];
  };
  action: string;
  structured_actions?: Array<{
    type: ActionType;
    payload: Record<string, unknown>;
    reasoning: string;
  }>;
  tags: string[];
  related_hypotheses: string[];
  timestamp: number;
  meta: {
    context_sources_used: string[];
    context_window_minutes: number;
    total_data_points_analyzed: number;
    analysis_run_id: string;
  };
}

export interface CortexHypothesis {
  id: string;
  title: string;
  status: HypothesisStatus;
  evidence_for: string[];
  evidence_against: string[];
  next_test: string;
  created: number;
  updated: number;
  history: Array<{ timestamp: number; status: HypothesisStatus; reason: string }>;
}

// ── Focus Mode ───────────────────────────────────────────────

export interface FocusDebrief {
  summary: string;
  missedMessages: string[];
  calendarEvents: string[];
  keyTranscriptMoments: string[];
  rawText: string;
  durationMinutes: number;
  timestamp: number;
}

// ── Teams ────────────────────────────────────────────────────

export interface TeamsChat {
  id: string;
  name: string;
  lastMessage?: string;
  lastMessageTime?: string;
  unreadCount?: number;
}

export interface TeamsMessage {
  id: string;
  sender: string;
  content: string;
  timestamp: string;
  isMine: boolean;
}
