# AUDIT: ListeningView

**Date**: 2026-03-25
**Auditor**: 3-pass automated audit (Truth / Interface Design / Modernization)

## Files Audited

| File | Lines | Role |
|------|-------|------|
| `src/renderer/views/ListeningView.tsx` | 829 | Primary orchestrator view |
| `src/renderer/hooks/useListening.ts` | 236 | Transcript, audio, Deepgram, wake word |
| `src/renderer/hooks/useAnalyst.ts` | 77 | Ambient coaching suggestions |
| `src/renderer/hooks/useChat.ts` | 139 | Chat agent IPC, messages, streaming |
| `src/renderer/hooks/useMeeting.ts` | 231 | Meeting lifecycle, coaching cards |
| `src/renderer/hooks/useStreamCoordinator.ts` | 185 | rAF stream batching and coordination |
| `src/renderer/components/AgentSessionsPanel.tsx` | 438 | Subprocess viewer (Agents tab) |
| `src/renderer/components/ViewRouter.tsx` | 330 | View switching + error boundaries |
| `src/renderer/App.tsx` | 545 | Root component, hook wiring |
| `src/preload/index.ts` | 699 | Context bridge (window.prism API) |
| `src/main/ipc-bridge.ts` | ~1400 | IPC handler registration |
| `src/renderer/lib/constants.ts` | 25 | Shared numeric constants |
| `src/renderer/lib/directives.ts` | 42 | Directive line stripping |
| `src/shared/types.ts` | 80+ | Core domain types |
| `src/core/api/routes/jira.ts` | ~100 | Jira HTTP API route |
| `src/core/api/server.ts` | ~120 | Hono server + token generation |

## Architecture Chain

```
ListeningView.tsx (React)
  |
  +-- Props from ViewRouter.tsx (lines 167-186)
  |     +-- All props sourced from App.tsx hook calls (lines 104-175)
  |
  +-- useListening hook
  |     +-- window.prism.audio.onTranscript -> IPC 'transcript:event' -> Deepgram client
  |     +-- window.prism.audio.onStatus -> IPC 'deepgram:status' -> Deepgram client
  |     +-- window.prism.audio.start/stop -> IPC 'audio:start/stop' -> Deepgram client
  |     +-- window.prism.listener.analyze -> IPC 'listener:analyze' -> ListenerAgent
  |     +-- window.prism.global.onToggleMicMute -> IPC 'prism:toggle-mic-mute' -> main process
  |
  +-- useAnalyst hook
  |     +-- window.prism.analyst.onSuggestion -> IPC 'analyst:suggestion' -> bus/ListenerAgent
  |
  +-- useChat hook
  |     +-- window.prism.chat.stream -> IPC 'chat:stream' -> ChatAgent
  |     +-- window.prism.chat.getHistory -> IPC 'chat:getHistory' -> SessionStore
  |     +-- window.prism.chat.onStream -> IPC 'chat:stream-delta' -> ChatAgent streaming
  |     +-- window.prism.chat.onMessageAdded -> IPC 'chat:message-added' -> broadcast
  |     +-- window.prism.chat.onError -> IPC 'chat:error' -> ChatAgent
  |
  +-- useStreamCoordinator hook (in-process rAF batching, no IPC)
  |
  +-- Internal MiniJiraPanel component (lines 696-792)
  |     +-- Direct HTTP fetch to localhost:3788/api/jira/search (bypasses IPC)
  |     +-- window.prism.api.getToken -> IPC 'api:getToken' -> server.ts token
  |
  +-- Internal tasks loading (lines 152-186)
  |     +-- window.prism.tasks.getAll -> IPC 'tasks:getAll' -> TaskStore.getAll()
  |     +-- window.prism.tasks.onNew -> IPC 'tasks:new' -> TaskStore 'new' event
  |
  +-- AgentSessionsPanel component (Agents tab)
        +-- window.prism.subprocess.list -> IPC 'subprocess:list'
        +-- window.prism.subprocess.onSpawned/onOutput/onStatusChanged/onExited
        +-- window.prism.subprocess.sendMessage/kill
```

---

## PASS 1: Truth Audit — Data Flow Classification

### Findings Table

| # | Severity | Category | Finding | Status |
|---|----------|----------|---------|--------|
| 1 | **Info** | Unused Prop | `startTime` (line 35) is declared in Props, passed from ViewRouter (line 179 `sessionStartTime`), but never referenced in the component body. It was destructured out at line 80 prior to the latest edit but the destructured name is absent from all JSX. | DEAD CODE |
| 2 | **Info** | Unused Prop | `deepgramStatus` (line 36) is declared in Props but never referenced in the component body or any JSX. The stats bar shows listening state but not the Deepgram connection status string. | DEAD CODE |
| 3 | **Info** | Unused Prop | `activeWindow` (line 40) is declared in Props with comment "reserved for future use" but never referenced. | DEAD CODE |
| 4 | **MODERATE** | Direct HTTP | `MiniJiraPanel` (lines 675-792) makes direct `fetch()` calls to `localhost:3788/api/jira/search` instead of using `window.prism.jira.search()`. This bypasses the standard IPC bridge pattern, introduces a separate auth flow (`_jiraToken` module-level cache via `window.prism.api.getToken()`), and couples the renderer directly to the HTTP API URL. | PARTIAL |
| 5 | **HIGH** | Token Caching | `_jiraToken` (line 686) is a module-level `let` that caches the API bearer token. If the token rotates (process restart, session change), the cached token becomes stale. There is no invalidation path. Also uses `(window as any).prism.api.getToken()` instead of `window.prism.api.getToken()` (line 689), indicating a type-safety gap. | MISLEADING |
| 6 | **MODERATE** | Type Safety | `MiniJiraPanel` `fetchIssues` (line 710-712) parses response with `json?.data ?? json` and `data?.issues ?? (Array.isArray(data) ? data : [])`. This loose parsing handles multiple potential shapes but has no validation; if the API changes shape, failures will be silent (empty list, no error). | PARTIAL |
| 7 | **LOW** | Duplicate `any` | Lines 158 and 172 both use `as any` casts for task data (`t: any`). These should use the existing `MiniTask` interface or a proper API response type. | MISMATCHED |
| 8 | **MODERATE** | Memory Leak Risk | `insightIdsRef` (line 236) maps suggestion text -> ID using a `Map` that grows unboundedly. If the suggestion list rotates (MAX_SUGGESTIONS = 50), old entries remain in the map forever. Over a long session, this map can accumulate thousands of entries. | REAL (leak) |
| 9 | **LOW** | Stable ID Fragility | `insightIdsRef` uses the full suggestion text as the map key (line 239). If two different suggestions have identical text, they share an ID, which would cause a React key collision. Unlikely but possible with short suggestions. | PARTIAL |
| 10 | **CRITICAL** | XSS Risk | `dangerouslySetInnerHTML` is used in 3 places (lines 463, 588, 604) with `renderMarkdown()`. The safety depends entirely on the markdown renderer's sanitization. If `renderMarkdown` does not sanitize, agent-generated suggestions or chat responses could inject arbitrary HTML. | Depends on `renderMarkdown` impl |
| 11 | **LOW** | Missing Error Boundary | `MiniJiraPanel` fetch errors show a string but have no retry button. The user must switch tabs or wait for the 60s auto-refresh to try again. | PARTIAL |
| 12 | **Info** | Polling Interval | `MiniJiraPanel` polls every 60s (`setInterval` line 724) with a `document.hidden` check. This is well-implemented. The interval is properly cleaned up. | REAL |
| 13 | **LOW** | Timer Drift | `listeningSecs` (line 106-113) increments by 1 every 1000ms using `setInterval`. Over long sessions, this drifts from wall clock time because `setInterval` is not precision-timed. Should compute elapsed from a start timestamp. | PARTIAL |
| 14 | **MODERATE** | Resize Leak Guard | Resize drag listeners (lines 204-225) attach to `document` on mousedown. The `resizeCleanupRef` guards against unmount during drag. This is correctly implemented. However, if the user scrolls mid-drag, `onMove` fires but the panel width is not clamped to the container width, potentially exceeding the viewport. | REAL (edge case) |
| 15 | **LOW** | `mountedRef` Guard | The `mountedRef` pattern (lines 98-103) is used in `listeningSecs` increment but NOT in `setMiniTasks` within `fetchIssues` or in `MiniJiraPanel` state updates. The `MiniJiraPanel` has its own `loading`/`error` state that could be set after unmount. | PARTIAL |
| 16 | **Info** | Event Cleanup | All IPC subscriptions in hooks (`useListening`, `useAnalyst`, `useChat`, `useMeeting`) properly return disposer functions and clean up on unmount. | REAL |
| 17 | **Info** | Task Events | `window.prism.tasks.onNew` (line 170) is wired to IPC `tasks:new` channel, which is emitted by `ipc-bridge.ts` line 669 from `taskStore.on('new', ...)`. The full chain is real and connected. | REAL |
| 18 | **Info** | Wake Word | Wake word detection in `useListening` (lines 104-118) uses a sliding window regex against recent transcript. Fires `onWakeWord` -> `useChat.handleChat`. The chain is REAL end-to-end. | REAL |
| 19 | **Info** | Transcript Analysis | Transcript buffer flushing uses both debounced (SILENCE_GAP_MS = 3500ms) and periodic (ANALYSIS_INTERVAL_MS = 15000ms) paths to `window.prism.listener.analyze()`. Both paths are REAL. | REAL |
| 20 | **MODERATE** | Suggestion Count Cap | `suggestionsWithIds` (line 237) shows only `.slice(-10)` of all suggestions, but the stats bar (line 288) shows `suggestions.length` which could be up to 50. The "Feed" panel badge also shows total count. The user sees "42 insights" in stats but only 10 in the feed. | MISLEADING |
| 21 | **LOW** | `handleChat` Wrapper | `handleChat` at line 228 wraps `onChat` in `useCallback` but adds no logic. It is a passthrough that creates an unnecessary intermediate function. | DEAD CODE (perf) |

### Items Verified Correct

- **Transcript rendering**: Final entries shown with timestamps, speakers color-coded, interim entries shown italic at bottom. Proper `key={entry.id}` usage.
- **Mode pills**: All 5 modes from `AssistantMode` type are represented. Active state styling is correct.
- **Chat message rendering**: Uses `ChatMessageBubble` with `React.memo`, proper key on `msg.id`, `showRetry` only for last assistant message.
- **Streaming display**: Analyst streaming in Feed panel, chat streaming in left panel, thinking indicator when no content yet. All sourced from `useStreamCoordinator` state.
- **Task grouping**: Active/Inbox/Done categories correctly filter on status strings. Task event subscription properly prepends new tasks.
- **Resize handle**: 3px transparent handle that highlights on hover. Min/max clamping (300-900px). Document-level mouse listeners for smooth drag.
- **Auto-scroll**: Three separate `scrollIntoView` calls for chat, feed, and transcript, each triggered by the correct dependency arrays.
- **Auto-open behaviors**: Transcript auto-opens on first content (one-shot ref). Feed panel auto-opens on first insight (one-shot ref). Both implemented correctly with guard refs.

---

## PASS 2: Interface Design Assessment

### Visual Hierarchy

**Rating: Good with gaps**

- Stats bar is well-organized: mic toggle, timer, word count, insight count, agent status. Clean left-to-right scan.
- Mode pills are compact and scannable. Active state has high contrast (accent bg + white text).
- Right panel tabs (Feed/Tasks/Jira/Agents) use clear pill selectors with badge counts.
- **Gap**: The left (chat) and right (feed/tasks) panels lack visual headers. When both are showing content, it is not immediately clear which panel is "primary".
- **Gap**: No visual separation between the empty state prompt buttons and the chat message area below.

### Information Density

**Rating: Appropriate**

- Transcript is collapsible, defaulting closed — good for reducing clutter.
- Feed insights are compact cards with accent border-left markers.
- Task rows are minimal (priority dot + title + time-ago).
- Jira rows show key, summary, priority dot, time-ago — efficient.
- **Gap**: Agent sessions panel is full-featured but dense; truncating messages at 500 chars is reasonable.

### Interaction Patterns

**Rating: Acceptable with issues**

- Click targets are adequate for most elements. Mode pills and tab pills have comfortable padding.
- Resize handle is only 3px wide, which can be difficult to target. Standard is 4-8px with a larger invisible hit area.
- **Gap**: No keyboard shortcut for switching right panel tabs.
- **Gap**: Prompt suggestion buttons in empty state have hover effects but no focus styles.
- **Gap**: Jira issue rows are not clickable (cursor: default). Users would expect to click to view issue details.

### Empty/Loading/Error States

**Rating: Good**

- Empty chat: "What can I help with?" + quick-action prompts. Well-designed.
- Empty feed: "Insights will stream here..." italic message.
- Empty tasks: Clear message about automatic extraction.
- Jira loading: Shows "Loading Jira issues..." with italic styling.
- Jira error: Shows error message but no retry button.
- Agent sessions empty: Shows explanation of how to spawn sessions.
- **Gap**: No loading state for the tasks tab (instant if TaskStore returns quickly, but no visual feedback during load).
- **Gap**: If the Jira panel encounters a network error, there is no manual retry; the user must wait 60s.

### Design System Compliance

**Rating: Good with exceptions**

- Consistently uses CSS variables: `--accent-primary`, `--bg-tertiary`, `--text-primary`, `--border-subtle`, etc.
- Font families referenced via `var(--font-ui)` and `var(--font-mono)`.
- Spacing uses rem units consistently.
- **Exception**: Line 345 uses `'#fff'` instead of `'var(--text-inverse)'` or equivalent token.
- **Exception**: `AgentSessionsPanel` line 47-51 uses fallback hex values `#d4a843`, `#b85c5c`, `#6b8f71`, `#5b8fb9` — these should reference design tokens only.
- **Exception**: `MiniJiraPanel` line 748-753 uses `var(--accent-error)` and `var(--text-tertiary)` correctly.

### Accessibility

**Rating: Poor**

- No ARIA labels on any buttons except `title` attributes on the mic toggle.
- Mode pill buttons have no `aria-pressed` attribute to indicate active state.
- Tab buttons in the right panel have no `role="tab"` / `role="tabpanel"` / `aria-selected` attributes.
- Resize handle has no keyboard alternative; it is mouse-only.
- Transcript toggle and Panels toggle buttons have no `aria-expanded` attribute.
- Empty state prompt buttons have no `aria-label`.
- No skip-to-content link.
- Jira panel priority dots use color-only differentiation (no text/icon fallback).
- Contrast: Many text elements use `var(--text-tertiary)` at `0.5625rem` (9px) which may fail WCAG AA for small text depending on actual color values.

---

## PASS 3: Modernization Assessment

### React Patterns

| Finding | Severity | Line(s) |
|---------|----------|---------|
| `ListeningView` is a large functional component (580 lines of JSX + logic). Should be split into sub-components (`StatsBar`, `TranscriptPanel`, `FeedPanel`, `ChatPanel`). | MODERATE | 76-657 |
| `suggestionsWithIds` is recomputed on every render. Should use `useMemo`. | LOW | 237-244 |
| `activeTasks`, `inboxTasks`, `doneTasks` are recomputed every render. Should use `useMemo`. | LOW | 247-249 |
| `handleChat` callback is an unnecessary wrapper around `onChat`. Should be removed. | LOW | 228-230 |
| `MiniJiraPanel` defines `priorityColor` as a new object literal every render. Should be a module-level constant. | LOW | 748-754 |
| `MiniTaskRow` also defines `priorityColor` as a new object literal every render. Same fix. | LOW | 797-801 |
| `nextInsightId()` uses a module-level counter (`insightIdCounter`). This persists across hot reloads in dev but resets on page reload. Acceptable but unconventional; `useId()` or `crypto.randomUUID()` would be more idiomatic. | Info | 16-19 |

### TypeScript

| Finding | Severity | Line(s) |
|---------|----------|---------|
| `as any` cast on task data in 2 places. Should define an API response interface. | LOW | 158, 172 |
| `(window as any).prism.api.getToken()` bypasses the type system. `window.prism.api.getToken()` exists in the preload types. | LOW | 689 |
| `useMeeting` uses `unknown` for `meetingPrep`, `meetingDebrief`, `meetingInfo`, `focusDebrief`. These should be properly typed. | MODERATE | useMeeting.ts:37-40 |
| `useAnalyst` casts `report as { type?: string; ... }` inline instead of using a defined interface. | LOW | useAnalyst.ts:41 |

### Performance

| Finding | Severity | Line(s) |
|---------|----------|---------|
| No virtualization for transcript (limited to 15 final entries via `.slice(-15)`), tasks (limited to 20), or Jira issues (limited to 20). These caps make virtualization unnecessary currently. | Info | N/A |
| `suggestions.slice(-10)` plus the `insightIdsRef` map + `suggestionsWithIds` mapping runs every render. For 10 items this is negligible. | Info | 237 |
| Inline style objects on every element create new objects every render. React can skip re-renders only when props are referentially stable. Not a real perf issue here since the parent re-renders on every transcript/streaming update anyway, but extracting to constants would be cleaner. | LOW | Throughout |
| `useStreamCoordinator` uses `requestAnimationFrame` for batching deltas — this is well-optimized. | Info | useStreamCoordinator.ts |

### Code Organization

| Finding | Severity | Description |
|---------|----------|-------------|
| File too large | MODERATE | `ListeningView.tsx` at 829 lines contains the main view + `SectionLabel` + `MiniJiraPanel` + `MiniTaskRow` — 4 components in one file. `MiniJiraPanel` alone is 96 lines with its own state management and HTTP calls. Should be extracted. |
| Mixed concerns | MODERATE | `MiniJiraPanel` does its own HTTP fetching with auth. This data-fetching logic should live in a hook or the existing `window.prism.jira` IPC namespace. |
| Duplicate priority color maps | LOW | `MiniJiraPanel` and `MiniTaskRow` each define their own `priorityColor` map. Should share one. |

### Modern CSS

- Good use of CSS custom properties throughout.
- Uses Tailwind utility classes (`flex`, `items-center`, `gap-4`, etc.) mixed with inline styles. This hybrid approach works but is inconsistent — some elements are all-inline, some are all-Tailwind, some are mixed.
- No CSS modules or scoped styles.

### Event Handling

- All IPC event subscriptions in hooks properly return and invoke disposer functions.
- `MiniJiraPanel` interval is cleaned up in `useEffect` return.
- `listeningSecs` interval is cleaned up.
- Resize drag listeners are cleaned up via `resizeCleanupRef`.
- No memory leak risks identified beyond the `insightIdsRef` map growth (Finding #8).

---

## Summary

### Critical/High Issues (Require Action)
1. **#5 (HIGH)**: Stale token cache in MiniJiraPanel's module-level `_jiraToken`
2. **#4 (MODERATE)**: MiniJiraPanel bypasses IPC bridge with direct HTTP fetch
3. **#8 (MODERATE)**: Unbounded `insightIdsRef` map growth
4. **#10 (Depends)**: `dangerouslySetInnerHTML` XSS safety depends on `renderMarkdown` sanitization
5. **#20 (MODERATE)**: Misleading insight count (stats shows all, feed shows last 10)
6. **Accessibility**: Poor across the board — no ARIA roles, labels, or keyboard nav patterns

### Architecture Health
The data flow chain from `ListeningView` -> hooks -> preload -> IPC bridge -> core services is **solid and well-connected**. The hook system is clean, IPC cleanup is thorough, and streaming coordination via `useStreamCoordinator` is well-engineered. The main architectural debt is the `MiniJiraPanel` breaking the IPC pattern with direct HTTP calls.

### Design System
Claude Cowork tokens are used consistently with minor exceptions (3 raw hex values). The visual design is clean and functional. The main gap is accessibility, which is uniformly absent.
