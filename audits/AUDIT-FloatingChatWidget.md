# AUDIT: FloatingChatWidget.tsx

**File**: `src/renderer/components/FloatingChatWidget.tsx`
**Auditor**: Claude Opus 4 (automated)
**Date**: 2026-03-11
**Lines (pre-fix)**: 508
**Lines (post-fix)**: 565

---

## Summary

The `LiquidGlassWidget` is the floating chat companion rendered in Electron's acrylic widget window. It manages its own local message state (separate from `useChat` hook used by the main window), connects to the same IPC stream/broadcast channels, and renders a frosted-glass chat UI with streaming, thinking blocks, and markdown rendering.

The component had several issues ranging from crash-on-unmount to unbounded memory growth. All frontend bugs were fixed in-place. Backend issues are documented below but not fixed.

---

## Frontend Bugs Found & Fixed

### FIX-01: State updates after unmount (HIGH)

**Problem**: All three IPC listeners (`onMessageAdded`, `onStream`, `onError`) and the `handleSend` catch handler set React state without checking if the component is still mounted. When the widget window is closed while streaming, this causes React warnings and potential memory leaks.

**Fix**: Added `mountedRef` (initialized `true`, set `false` on cleanup). All IPC callbacks and the `handleSend` catch now early-return if `!mountedRef.current`.

### FIX-02: Unbounded message list and dedup Set growth (HIGH)

**Problem**: `messages` state array and `knownIdsRef` Set grow without limit. The widget is designed to stay open all day; after hundreds of messages, this becomes a memory leak. The dedup Set in particular never sheds entries.

**Fix**: Added `MAX_MESSAGES = 200` constant. Introduced `appendMessage()` helper that:
- Caps the messages array at `MAX_MESSAGES` (slices from the end)
- Trims the dedup Set when it exceeds `MAX_MESSAGES * 2`
- History load also slices to `MAX_MESSAGES`

### FIX-03: Missing `window.prism` guard in `handleSend` (CRITICAL)

**Problem**: `handleSend` (line 166 original) calls `window.prism.chat.stream()` without checking if `window.prism` exists. Unlike every `useEffect` in the component which guards with `if (!window.prism) return`, this callback would crash if run outside Electron (e.g., during development/testing in a plain browser).

**Fix**: Added `!window.prism` to the early-return guard in `handleSend`.

### FIX-04: Missing `window.prism` guard in event handlers (HIGH)

**Problem**: `handleOpenDashboard` and `handleClose` access `window.prism.window.*` without null checks, causing crashes outside Electron.

**Fix**: Changed to optional chaining: `window.prism?.window.openDashboard()` and `window.prism?.window.setWidgetVisible(false)`.

### FIX-05: Stale `timeAgo` timestamps never refresh (MEDIUM)

**Problem**: The `timeAgo()` function computes relative time from `Date.now()`, but the component only re-renders when messages/streaming state changes. A message showing "just now" stays "just now" forever until the next re-render trigger.

**Fix**: Added `setTimestampTick` state with a 60-second `setInterval` that forces re-renders, keeping relative timestamps accurate.

### FIX-06: Missing CSS `@keyframes` for animations (LOW)

**Problem**: The `Loader2` spinner uses `animation: 'spin 1s linear infinite'` and the streaming cursor uses `animation: 'pulse 1s infinite'`. These require `@keyframes spin` and `@keyframes pulse` to be defined in CSS. If the widget window's CSS bundle doesn't include them (e.g., Tailwind purge, isolated window context), the animations silently fail.

**Fix**: The background-setup `useEffect` now injects a `<style>` element with both `@keyframes` definitions, guarded by ID to prevent duplicates.

### FIX-07: Missing ARIA labels on interactive elements (MEDIUM)

**Problem**: The expand/collapse, dashboard, and close buttons had `title` attributes but no `aria-label`. The chat input and send button also lacked `aria-label`. Screen readers cannot identify these controls.

**Fix**: Added `aria-label` to all five interactive elements:
- Expand/collapse button: dynamic label based on state
- Dashboard button: "Open dashboard"
- Close button: "Hide widget"
- Input: "Chat message input"
- Send button: "Send message"

### FIX-08: Async history load race condition (MEDIUM)

**Problem**: `getHistory().then()` sets state unconditionally. If the component unmounts before the promise resolves (e.g., widget window closed quickly after opening), React warns about state updates on unmounted components.

**Fix**: Added `if (!mountedRef.current) return` at the top of the `.then()` callback.

---

## Backend Issues (DOCUMENTED ONLY -- NOT FIXED)

### BACKEND-01: `messages.ts` route serves bus/cross-session messages, not chat messages

**Location**: `src/core/api/routes/messages.ts`

The `/messages` route serves `BusMessage` and `CrossSessionMessage` data from the agent bus and cross-session tables. It does NOT serve chat messages (the `ChatMessage` type from `shared/types.ts`). Chat messages are served via IPC (`chat:getHistory`, `chat:stream`). The route name is confusing and could mislead dashboard consumers into expecting chat history.

### BACKEND-02: No chat history HTTP endpoint exists

**Location**: `src/core/api/routes/` (missing)

Chat history is only available via Electron IPC (`chat:getHistory`). The standalone web dashboard (`localhost:3790`) has no HTTP route to fetch chat messages. If the dashboard ever needs to display chat history, a new route would be needed.

### BACKEND-03: `messages.ts` uses `any` casts in sort comparator

**Location**: `src/core/api/routes/messages.ts`, lines 114-117

The sort comparator for merging bus and cross-session messages uses `(a as any).createdAt` and `(a as any).created`. This bypasses TypeScript's type system and would silently produce `NaN` if the property names ever change.

### BACKEND-04: No pagination on cross-session messages query

**Location**: `src/core/api/routes/messages.ts`, line 101

The cross-session messages query applies `LIMIT ?` but no `OFFSET ?`, unlike the bus messages query which uses both. This means paginating through cross-session messages is not possible.

### BACKEND-05: Chat stream error events lack structured error info

**Location**: `src/preload/index.ts`, line 40-41

The `chat:error` channel transmits a plain string. There is no error code, no indication of whether the error is retryable, and no correlation to the message that triggered it. The widget can only show the raw error string to the user.

---

## Type Observations

### Local `WidgetMessage` vs shared `ChatMessage`

The widget defines its own `WidgetMessage` interface (lines 26-32) that is a strict subset of `ChatMessage` from `shared/types.ts`. The key differences:
- `WidgetMessage.role` is `'user' | 'assistant'` (missing `'system'`)
- Missing optional fields: `images`, `files`, `source`

This is intentional (the widget doesn't render system messages or attachments), but means that casting `unknown[]` from `getHistory()` to `WidgetMessage[]` silently drops any system messages from the history. This is likely acceptable behavior.

### Token count estimation

Line 416 shows `Math.round(msg.thinking.length / 4)` as a token count approximation. This is a rough heuristic (characters / 4) and will be inaccurate for non-English text or heavily formatted content. Consider it cosmetic, not a bug.

---

## Architecture Notes

- The widget maintains its own isolated state rather than sharing with the main window via `useChat`. This is correct -- the widget runs in a separate `BrowserWindow` and cannot share React state.
- Cross-window sync relies on IPC broadcasts (`chat:message-added`), which is the right pattern for Electron multi-window apps.
- The dedup mechanism (`knownIdsRef`) is necessary because both `getHistory()` on mount and `onMessageAdded` broadcasts could deliver the same message if timing is tight.

---

## Files Modified

| File | Changes |
|------|---------|
| `src/renderer/components/FloatingChatWidget.tsx` | 8 fixes applied (see above) |

## Files Read (Not Modified)

| File | Purpose |
|------|---------|
| `src/renderer/hooks/useChat.ts` | Main window chat hook -- verified IPC contract |
| `src/core/api/routes/messages.ts` | Backend route -- documented issues only |
| `src/preload/index.ts` | IPC bridge -- verified API surface |
| `src/shared/types.ts` | Shared types -- verified `ChatMessage` shape |
| `src/renderer/lib/markdown.ts` | Markdown renderer -- verified `renderWidgetMarkdown` exists |
| `src/global.d.ts` | Window type declarations -- verified `window.prism` shape |
