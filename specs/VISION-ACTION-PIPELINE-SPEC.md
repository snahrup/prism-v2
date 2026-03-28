# Vision Action Pipeline — Closing the See→Do Loop

**Author:** Steve Nahrup (true-echo session)
**Date:** 2026-03-25
**Status:** DRAFT — Awaiting Review

---

## Problem Statement

The Vision agent captures screenshots every 30s, runs OCR, detects significant changes, analyzes screen content with Claude, and writes structured observations to the `screen_context` memory block + the observation log. Other agents (Chat, Listener, Memory) are declared as **readers** of `screen_context`.

**But nothing happens.**

The system sees, analyzes, and logs — but never acts. There is no mechanism to translate "Steve is looking at a stale Jira ticket" into "offer to update the ticket." Vision is an input-only system with no output loop.

### Specific Gaps Identified

| Gap | Description |
|-----|-------------|
| **Report routing** | `bus.postReport()` sends VisionReports to `message:orchestrator`. ChatAgent subscribes to `message:chat`. Reports never reach Chat. |
| **ProactiveEngine broadcast** | `bus.broadcast()` emits to `message` channel only. ChatAgent subscribes to `message:chat`. Proactive-notify messages never reach Chat. |
| **No push-on-change** | ChatAgent reads `screen_context` only when a user message arrives. No mechanism pushes vision updates proactively. |
| **No action classification** | Vision analysis produces `contextSummary` and `detectedEntities` but no `suggestedActions` or `actionability` score. |
| **No risk gating** | No framework to decide which vision-triggered actions need confirmation vs. fire silently. |

---

## Design: Vision→Chat Action Pipeline

### Architecture Overview

```
VisionAgent                    VisionActionRouter                ChatAgent
    │                                │                              │
    ├── captureAndAnalyze()          │                              │
    │   ├── OCR + analysis           │                              │
    │   ├── write screen_context     │                              │
    │   └── postReport(vision)  ───► │                              │
    │                                ├── classifyActionability()    │
    │                                │   ├── NONE → log + stop      │
    │                                │   ├── LOW_RISK → act silently│
    │                                │   └── HIGH_RISK ──────────► │
    │                                │                    sendTo    │
    │                                │                    (chat)    │
    │                                │                              ├── _handleVisionAction()
    │                                │                              │   ├── reasoning pass
    │                                │                              │   ├── confirm or auto-act
    │                                │                              │   └── execute directive/tool
    │                                │                              │
    │                                ├── LOW_RISK auto-actions:     │
    │                                │   ├── Update memory blocks   │
    │                                │   ├── Extract entities       │
    │                                │   └── Log observations       │
    │                                │                              │
```

### New Component: VisionActionRouter

**File:** `src/core/agents/vision-action-router.ts`

A lightweight, non-LLM router that classifies vision reports and dispatches them. It is **not** an agent — it's a service instantiated at bootstrap that subscribes to VisionReports on the bus.

```typescript
interface VisionActionRouter {
  constructor(deps: {
    bus: AgentBus;
    memoryBlocks: MemoryBlockManager;
    observationLog: ObservationLog;
    config: VisionActionConfig;
  });

  start(): void;   // subscribes to bus
  stop(): void;    // unsubscribes
}
```

#### Why a Router, Not Direct Vision→Chat?

1. **Separation of concerns**: Vision agent focuses on capture + analysis. It shouldn't know about action execution.
2. **Filterability**: Most vision captures are not actionable. A router prevents flooding the Chat agent with noise.
3. **Testability**: The router is a pure function of VisionReport → ActionClassification. Easy to unit test without LLM calls.
4. **Low-risk auto-actions**: Some actions (memory block updates, entity extraction) don't need Chat agent reasoning at all.

---

### Action Classification

The router classifies each VisionReport into one of three tiers:

```typescript
type ActionTier = 'none' | 'low_risk' | 'high_risk';

interface ActionClassification {
  tier: ActionTier;
  reason: string;
  suggestedActions: SuggestedAction[];
  confidence: number;      // 0.0–1.0
}

interface SuggestedAction {
  type: 'directive' | 'tool' | 'memory-update' | 'notification';
  target: string;           // directive name, tool name, block label, or notification text
  params?: Record<string, unknown>;
  riskLevel: 'silent' | 'suggest' | 'confirm';
  reasoning: string;
}
```

#### Classification Rules (Deterministic — No LLM)

The router uses pattern matching on VisionAnalysis fields. Rules are evaluated in order; first match wins tier escalation.

```typescript
const VISION_ACTION_RULES: VisionActionRule[] = [
  // --- HIGH RISK: Suggest via Chat agent ---
  {
    id: 'jira-stale-ticket',
    condition: (analysis) =>
      analysis.detectedEntities.some(e => /^[A-Z]+-\d+$/.test(e)) &&
      analysis.contextSummary.match(/jira|board|backlog|sprint/i),
    tier: 'high_risk',
    suggestAction: {
      type: 'directive',
      target: 'jira',
      riskLevel: 'suggest',
      reasoning: 'Jira ticket visible on screen — offer to check status or update',
    },
  },
  {
    id: 'calendar-invite-pending',
    condition: (analysis) =>
      analysis.contextSummary.match(/calendar|invite|meeting|rsvp/i) &&
      analysis.applications.some(a => /outlook|calendar/i.test(a)),
    tier: 'high_risk',
    suggestAction: {
      type: 'directive',
      target: 'calendar',
      riskLevel: 'suggest',
      reasoning: 'Calendar/invite visible — offer to check upcoming or respond',
    },
  },
  {
    id: 'email-unread',
    condition: (analysis) =>
      analysis.applications.some(a => /outlook|mail|gmail/i.test(a)) &&
      analysis.contextSummary.match(/unread|inbox|new mail/i),
    tier: 'high_risk',
    suggestAction: {
      type: 'directive',
      target: 'email',
      riskLevel: 'suggest',
      reasoning: 'Email client visible with unread indicators — offer to summarize or draft reply',
    },
  },
  {
    id: 'teams-message',
    condition: (analysis) =>
      analysis.applications.some(a => /teams/i.test(a)) &&
      analysis.contextSummary.match(/message|chat|notification/i),
    tier: 'high_risk',
    suggestAction: {
      type: 'directive',
      target: 'teams',
      riskLevel: 'suggest',
      reasoning: 'Teams message visible — offer to read or draft response',
    },
  },
  {
    id: 'code-error-visible',
    condition: (analysis) =>
      analysis.applications.some(a => /code|ide|terminal/i.test(a)) &&
      analysis.contextSummary.match(/error|exception|fail|stack trace|traceback/i),
    tier: 'high_risk',
    suggestAction: {
      type: 'notification',
      target: 'I noticed an error on your screen. Want me to help debug it?',
      riskLevel: 'suggest',
      reasoning: 'Error/exception visible in IDE or terminal',
    },
  },

  // --- LOW RISK: Auto-execute silently ---
  {
    id: 'entity-extraction',
    condition: (analysis) => analysis.detectedEntities.length > 0,
    tier: 'low_risk',
    suggestAction: {
      type: 'memory-update',
      target: 'active_projects',
      riskLevel: 'silent',
      reasoning: 'Update entity tracking from screen context',
    },
  },
  {
    id: 'app-context-update',
    condition: (analysis) => analysis.applications.length > 0,
    tier: 'low_risk',
    suggestAction: {
      type: 'memory-update',
      target: 'screen_context',
      riskLevel: 'silent',
      reasoning: 'Refresh screen context block (already done by Vision — this is a no-op confirmation)',
    },
  },
];
```

#### Cooldown System

Each rule has an independent cooldown (default: 5 minutes). The router tracks `lastFired: Map<ruleId, timestamp>` to prevent spamming the Chat agent with repeated suggestions for the same screen content.

```typescript
interface VisionActionConfig {
  enabled: boolean;
  defaultCooldownMs: number;          // 5 * 60 * 1000
  ruleCooldowns?: Record<string, number>;  // per-rule overrides
  confidenceThreshold: number;         // 0.6 — skip low-confidence analyses
  maturityGate: {
    minKnowledgeItems: number;         // 50
    minAgeMs: number;                  // 5 * 24 * 60 * 60 * 1000 (5 days)
  };
}
```

#### Maturity Gate

Inherits the existing ProactiveEngine maturity concept. Before the system is "mature" (50 knowledge items + 5 days), the router:
- **LOW_RISK actions**: Execute normally (memory updates are always safe).
- **HIGH_RISK actions**: Suppressed. Observations are logged but no suggestions surface. This prevents the system from making dumb suggestions before it has enough context about Steve's workflow.

---

### Bus Wiring Fixes

#### Fix 1: ChatAgent Receives VisionAction Messages

The router sends actionable vision events to Chat via `bus.sendTo()`:

```typescript
// In VisionActionRouter, after classification:
if (classification.tier === 'high_risk') {
  this.bus.sendTo('vision-router', 'chat', 'vision-action', {
    kind: 'vision-action-request',
    classification,
    visionReport: report,
    suggestedActions: classification.suggestedActions,
    timestamp: Date.now(),
  });
}
```

This hits `message:chat` — ChatAgent already subscribes to that channel.

#### Fix 2: ChatAgent Handles `vision-action` Message Type

Add to `ChatAgent._handleBusMessage()`:

```typescript
case 'vision-action':
  await this._handleVisionAction(msg.payload as VisionActionRequest);
  break;
```

#### Fix 3: ProactiveEngine Broadcasts Reach Chat

Separate from the Vision pipeline, fix the existing ProactiveEngine routing:

```typescript
// In bootstrap.ts, after creating ProactiveEngine and ChatAgent:
bus.subscribeAll((msg) => {
  if (msg.type === 'proactive-notify' && msg.fromAgent !== 'chat') {
    // Forward proactive notifications to chat agent
    bus.sendTo('system', 'chat', 'proactive-notify', msg.payload);
  }
});
```

---

### ChatAgent: Vision Action Handler

New method on ChatAgent that reasons about vision-triggered suggestions:

```typescript
private async _handleVisionAction(request: VisionActionRequest): Promise<void> {
  const { classification, suggestedActions } = request;

  // Log the incoming request
  this.observe('agent-decision', {
    summary: `Vision action received: ${classification.reason}`,
    detail: { classification, suggestedActions },
    reasoning: 'VisionActionRouter classified screen content as actionable',
  });

  // Build a focused prompt for the LLM
  const screenContext = this.readBlock('screen_context');
  const chatContext = this.readBlock('chat_context');
  const calendarAwareness = this.readBlock('calendar_awareness');

  const reasoningPrompt = `
## Vision Action Request

The Vision system detected something actionable on Steve's screen.

**What was seen:** ${classification.reason}
**Suggested action:** ${suggestedActions.map(a => `${a.type}:${a.target} — ${a.reasoning}`).join('\n')}
**Confidence:** ${classification.confidence}

**Current screen context:**
${screenContext}

**Recent chat context:**
${chatContext || 'No recent conversation'}

**Calendar awareness:**
${calendarAwareness || 'No calendar data'}

## Your Task

Decide whether to surface this to Steve. Consider:
1. Is this genuinely useful right now, or would it be annoying?
2. Is Steve clearly busy with something else? (Don't interrupt deep work.)
3. Has something similar been suggested recently?
4. Can you add value beyond what Steve can already see?

If you decide to surface it, compose a SHORT (1-2 sentence) natural suggestion.
If you decide NOT to surface it, respond with exactly: SUPPRESS

Do NOT be a pop-up notification. Be a thoughtful colleague who speaks up when it matters.
`;

  const response = await this.query(reasoningPrompt, {
    maxTokens: 256,
    thinking: false,  // Keep fast — this is a micro-decision
  });

  if (response.trim() === 'SUPPRESS') {
    this.observe('agent-decision', {
      summary: `Vision action suppressed: ${classification.reason}`,
      detail: { reason: 'LLM decided not actionable in current context' },
      reasoning: response,
    });
    return;
  }

  // Surface as a proactive chat message
  this.bus.broadcast('chat', 'proactive-suggestion', {
    source: 'vision',
    message: response.trim(),
    actions: suggestedActions.map(a => ({
      label: a.target,
      type: a.type,
      params: a.params,
    })),
    timestamp: Date.now(),
  });

  this.observe('agent-decision', {
    summary: `Vision suggestion surfaced: ${response.trim().slice(0, 80)}`,
    detail: { suggestion: response, actions: suggestedActions },
    reasoning: `VisionActionRouter classified as ${classification.tier}, LLM approved surfacing`,
  });
}
```

---

### UI: Proactive Suggestion Cards

When a `proactive-suggestion` message arrives at the renderer (via IPC bridge → SSE), it renders as a **coaching card** in the chat panel — not a modal, not a toast. It appears inline in the conversation flow.

```typescript
interface ProactiveSuggestionCard {
  source: 'vision' | 'proactive-engine' | 'listener';
  message: string;
  actions: Array<{
    label: string;
    type: 'directive' | 'tool' | 'notification';
    params?: Record<string, unknown>;
  }>;
  timestamp: number;
}
```

**Card UI behavior:**
- Appears as a subtle card in the chat stream (not the user's message, not the assistant's — a third "system suggestion" style).
- Each action has a clickable button: "Check Jira", "Open Calendar", "Summarize Email", etc.
- Clicking a button sends the corresponding directive to the Chat agent as if the user typed it.
- Card auto-dismisses after 2 minutes if not interacted with (configurable).
- Dismissed cards are logged as `vision-action-dismissed` observations for future learning.

**Design (Claude Cowork system):**
- Background: `rgba(196, 112, 75, 0.08)` (terracotta tint)
- Left border: `2px solid #c4704b` (terracotta accent)
- Icon: Eye icon (vision source) or Brain icon (proactive engine)
- Text: Spectral font (AI-generated text uses Spectral per design system)
- Action buttons: Ghost buttons with terracotta hover state

---

### IPC Bridge: Proactive Message Forwarding

Add to `ipc-bridge.ts`:

```typescript
// In bootstrap, after bus is created:
bus.subscribeAll((msg) => {
  if (msg.type === 'proactive-suggestion') {
    mainWindow?.webContents.send('prism:proactive-suggestion', {
      source: msg.payload.source,
      message: msg.payload.message,
      actions: msg.payload.actions,
      timestamp: msg.payload.timestamp,
    });
  }
});
```

Add to `preload/index.ts`:

```typescript
proactive: {
  onSuggestion: (cb: (suggestion: ProactiveSuggestionCard) => void) =>
    ipcRenderer.on('prism:proactive-suggestion', (_e, data) => cb(data)),
}
```

---

### Observation Trail (Anti-Black-Box)

Every step in the pipeline logs to the ObservationLog:

| Step | Type | Agent | Summary |
|------|------|-------|---------|
| Vision captures screen | `vision-capture` | `vision` | "Captured 2 monitors: VS Code, Chrome" |
| Router classifies | `agent-decision` | `vision-router` | "Classified as high_risk: Jira ticket PROJ-123 visible" |
| Router sends to Chat | `agent-message` | `vision-router` | "Sent vision-action to chat: jira directive suggested" |
| Chat LLM reasons | `agent-decision` | `chat` | "Vision suggestion surfaced: I see PROJ-123 on your board..." |
| User clicks action | `tool-invoked` | `chat` | "User accepted vision suggestion → jira.get PROJ-123" |
| User dismisses | `agent-decision` | `chat` | "Vision action dismissed by user after 45s" |

This gives full traceability in the Observation Viewer dashboard.

---

### Configuration

Added to the existing config system:

```typescript
interface PrismConfig {
  // ... existing config ...
  visionActions: {
    enabled: boolean;                    // default: true
    defaultCooldownMs: number;           // default: 300000 (5 min)
    confidenceThreshold: number;         // default: 0.6
    suppressDuringDeepWork: boolean;     // default: true
    deepWorkApps: string[];              // default: ['VS Code', 'IntelliJ', 'Terminal']
    deepWorkSilenceMinutes: number;      // default: 10 (suppress if no app switch for 10 min)
    maturityGate: {
      minKnowledgeItems: number;         // default: 50
      minAgeDays: number;                // default: 5
    };
    ruleCooldowns: Record<string, number>;  // per-rule cooldown overrides
  };
}
```

**Deep Work Detection:** If Steve has been in the same application (e.g., VS Code) for >10 minutes with no significant screen changes, the router suppresses all HIGH_RISK suggestions. LOW_RISK memory updates continue silently. This prevents the "helpful assistant that interrupts your flow" anti-pattern.

---

### Implementation Plan

#### Phase 1: Bus Fixes + Router (Core Only)
1. Add `'vision-action'` and `'proactive-suggestion'` to `MessageType` union in `message-types.ts`
2. Add `VisionActionRequest` and `ProactiveSuggestionCard` types to `shared/types.ts`
3. Create `VisionActionRouter` service in `src/core/agents/vision-action-router.ts`
4. Wire router in `bootstrap.ts`: subscribe to vision reports, inject deps
5. Fix ProactiveEngine broadcast → Chat forwarding in bootstrap
6. Add `_handleVisionAction()` to ChatAgent
7. Add `visionActions` config section to config store

**Estimated effort:** ~4-6 hours

#### Phase 2: IPC + UI
8. Add `prism:proactive-suggestion` IPC channel in `ipc-bridge.ts`
9. Add `proactive.onSuggestion` to preload API
10. Create `ProactiveSuggestionCard` React component
11. Wire into chat panel (FloatingChatWidget or dedicated suggestion slot)
12. Add dismiss tracking + observation logging

**Estimated effort:** ~3-4 hours

#### Phase 3: Deep Work + Learning
13. Implement deep work detection (app switch tracking + silence timer)
14. Track dismiss rates per rule → auto-adjust cooldowns
15. Add "Don't suggest this again" option on cards → persists to config
16. Dashboard: Vision Action analytics view (suggestion rate, accept rate, dismiss rate)

**Estimated effort:** ~3-4 hours

#### Phase 4: Rule Expansion
17. Add Notion-aware rules (detect Notion in screen → offer page operations)
18. Add meeting-prep rules (calendar visible + meeting in <30 min → offer prep)
19. Add code-context rules (detect repo/file → cross-reference with active tasks)
20. Allow user-defined rules via config (pattern → directive mapping)

**Estimated effort:** ~4-6 hours

---

### What This Does NOT Do

- **Does not add new tools or directives.** The entire existing tool/directive ecosystem is reused.
- **Does not modify the Vision agent.** VisionAgent's capture pipeline is unchanged. The router subscribes to its reports downstream.
- **Does not bypass user agency.** HIGH_RISK actions always get LLM reasoning + user confirmation. No auto-sending emails or transitioning Jira tickets.
- **Does not replace ProactiveEngine.** The router handles vision-specific triggers. ProactiveEngine continues handling time-based and transcript-based proactive behaviors. They complement each other.
- **Does not require new LLM capabilities.** Uses existing `ChatAgent.query()` for the reasoning pass. No new model calls needed beyond the single micro-decision per actionable vision event.

---

### Success Criteria

1. When Steve is looking at a Jira board, Prism offers to check ticket status within 30 seconds.
2. When Steve has an unresponded calendar invite visible, Prism offers to accept/decline.
3. When Steve is deep in VS Code for 15 minutes, Prism stays silent.
4. Every suggestion is traceable in the Observation Viewer (full pipeline: capture → classify → reason → suggest → accept/dismiss).
5. Dismiss rate < 30% after first week (measured via observation analytics).
6. Zero false-positive actions executed without user confirmation.
