# AUDIT: DigestView.tsx

**File**: `src/renderer/views/DigestView.tsx` (165 lines, unchanged)
**Audited**: 2026-03-11
**Backend**: `src/main/ipc-bridge.ts` (digest IPC handlers), `src/core/agents/summary-agent.ts`
**Preload**: `src/preload/index.ts` (digest namespace)
**Hook**: `src/renderer/hooks/useDigest.ts` (201 lines -> 217 lines, 3 bugs fixed)
**Shared types**: `src/shared/types.ts` (TranscriptEntry)

---

## Summary

DigestView is a presentational component that receives all state via props from `useDigest` through `App.tsx -> ViewRouter -> DigestView`. The view itself is clean -- no direct backend calls, no state management. All bugs live in `useDigest.ts`, where three data flow issues prevent digests from ever reaching the UI:

1. **Critical**: The `digest:complete` event payload uses field name `digest` but the handler checks for `text`, so bus-pushed digests are silently dropped.
2. **Critical**: The IPC `digest:generate` returns `{ success, response: DigestResult }` where `DigestResult` is an object with a `.rawText` field, but the hook extracts it as a plain string, resulting in `[object Object]` being rendered as the digest.
3. **Low**: `getSuggestionsSnapshot` listed as a dependency in `runBackgroundDigest` but never called inside it, causing unnecessary re-creations.

The backend has separate issues (documented below, not fixed): the IPC handler ignores the transcript/conversation payload entirely, and there is a dual-path race between IPC response and bus event.

---

## Frontend Bugs Found & Fixed

### CRITICAL: `digest:complete` event field name mismatch

- **Severity**: Critical (digest from bus events never displayed)
- **Root cause**: `ipc-bridge.ts` line 823 broadcasts `{ digest: payload.digest, sessionId, contextUpdates, timestamp }` when a `digest-report` arrives via the bus. But `useDigest.ts` line 53 (old) casts the data as `{ text?: string; error?: string }` and checks `d.text`. The field is named `digest` on the wire but the code looks for `text` -- so `d.text` is always `undefined`, and the digest is silently dropped.
- **Impact**: Any digest generated periodically by the SummaryAgent (30-minute timer) that arrives via the bus event path would never update the UI. Only the IPC response path (`digest:generate` return value) could populate the digest text, and that path had its own bug (see next).
- **Fix**: Changed the type cast to `{ digest?: string; text?: string; error?: string }` and uses `d.digest ?? d.text` to accept either field name.
- **File**: `src/renderer/hooks/useDigest.ts` lines 54-56

### CRITICAL: IPC response data shape mismatch -- DigestResult treated as string

- **Severity**: Critical (digest renders as `[object Object]`)
- **Root cause**: The IPC handler `digest:generate` in `ipc-bridge.ts` line 198 calls `agents.summary.generateDigest()` which returns `DigestResult | null`. The handler wraps this in `{ success: true, response: result }`. Back in `useDigest.ts`, the old code did:
  ```typescript
  const digest = typeof result === 'string' ? result : (result as { response?: string })?.response || '';
  ```
  `result` is `{ success: true, response: DigestResult }`. `DigestResult` is an object with fields `decisions`, `actionItems`, `keyQuotes`, `contextUpdates`, `connectionsAndPatterns`, `rawText`, `timestamp`. The code extracts `.response` (the DigestResult object), which is truthy, so `|| ''` is not triggered. `setDigestText(digest)` is called with the DigestResult object. When `renderMarkdown()` receives this, it calls `.split('\n')` on `"[object Object]"`, rendering garbage.
- **Impact**: Manual digest generation via the "Stop Session" button would always show `[object Object]` instead of the actual digest markdown.
- **Fix**: Added proper type-aware extraction that handles three cases: raw string, `{ response: string }`, and `{ response: DigestResult }` (extracts `.rawText`).
- **File**: `src/renderer/hooks/useDigest.ts` lines 103-115

### LOW: Stale dependency in `runBackgroundDigest` useCallback

- **Severity**: Low (unnecessary re-creation, no crash)
- **Root cause**: `runBackgroundDigest` listed `getSuggestionsSnapshot` in its `useCallback` dependency array, but never calls it in the function body. This causes the callback to be recreated whenever `getSuggestionsSnapshot` changes, which in turn re-creates the `setInterval` in the auto-digest `useEffect`.
- **Impact**: Unnecessary garbage collection pressure and interval restarts. No functional bug, but violates the exhaustive-deps contract in the wrong direction (listing unused deps).
- **Fix**: Removed `getSuggestionsSnapshot` from the dependency array.
- **File**: `src/renderer/hooks/useDigest.ts` line 173

---

## Backend Issues Found (NOT Fixed -- Document Only)

### HIGH: IPC handler ignores transcript/conversation payload

- **Severity**: High (frontend data is wasted)
- **Location**: `src/main/ipc-bridge.ts` line 198
- **Issue**: The `digest:generate` handler receives `_payload: { transcript: string; conversation?: string }` (note the underscore prefix indicating intentionally unused). The frontend carefully builds a formatted transcript (up to 8000 chars) and conversation log (up to 4000 chars) in `useDigest.generateDigest()` and sends them via `window.prism.digest.generate(transcript, conversation)`. The handler ignores both and calls `agents.summary.generateDigest()` with no arguments, which reads its own memory blocks instead.
- **Impact**: The transcript text accumulated by the renderer (from Deepgram STT) and the conversation insights from the analyst are never used by the summary agent. The digest quality depends entirely on what data other agents have already written to memory blocks. If no agents have run (e.g., early in a session), the digest will contain no transcript data even though the renderer has a full transcript buffer.
- **Recommendation**: Either (a) pass the transcript/conversation into `generateDigest()` as additional context sections, or (b) remove the payload from the preload API to avoid confusion. The preload and global.d.ts both define the `generate` signature with these parameters, creating a false contract.

### MEDIUM: Dual-path race between IPC response and bus event

- **Severity**: Medium (double-set, potential flicker)
- **Location**: `src/main/ipc-bridge.ts` lines 198-209 and 819-829
- **Issue**: When `digest:generate` is called via IPC:
  1. The IPC handler calls `agents.summary.generateDigest()` and returns `{ success, response }` to the renderer.
  2. Inside `generateDigest()`, the summary agent posts a `digest-report` to the bus.
  3. The bus subscription in `ipc-bridge.ts` line 820 catches this report and broadcasts `digest:complete` to the renderer.
  4. `useDigest` receives both: the IPC return value (processed in `generateDigest` callback) AND the `digest:complete` event (processed in the `useEffect` subscription).
  This means `setDigestText` is called twice with the same content. The IPC path sets it synchronously in the `generateDigest` callback; the bus path sets it again via the event listener.
- **Impact**: Potential UI flicker as the digest text is set, then the pipeline steps update, then the digest text is set again. Also triggers `addSuggestion('Digest generated successfully.')` from the bus path, so the user sees a duplicate success notification.
- **Recommendation**: Either (a) suppress the bus-path `setDigestText` when `isDigesting` is true (indicating an active manual generation), or (b) remove the IPC return value processing and rely solely on the bus event, or (c) add a dedup guard based on content hash.

### MEDIUM: Background digest generates but result is dropped

- **Severity**: Medium (wasted API calls)
- **Location**: `src/renderer/hooks/useDigest.ts` lines 144-173
- **Issue**: `runBackgroundDigest` calls `window.prism.digest.generate(transcript)` but does not process the IPC return value -- it calls `await` but discards the result. The digest text only reaches the UI via the `digest:complete` bus event. This means background digests only work if the bus event path is functioning correctly (which it was NOT, before the field name fix above).
- **Impact**: Before the fix, background auto-digests were completely silent -- the API call succeeded, the summary agent wrote to the digest block, but the UI never showed the result. After the fix, the bus event path will work, but there's still a missed opportunity to use the IPC return value as a fallback.
- **Recommendation**: Process the IPC return value in `runBackgroundDigest` as a primary path, with the bus event as backup.

### LOW: SummaryAgent model declaration vs CLAUDE.md

- **Severity**: Low (documentation inconsistency)
- **Location**: `src/core/agents/summary-agent.ts` line 66
- **Issue**: The CLAUDE.md architecture documentation states the Summary Agent uses "Haiku" model, and the code comment on line 8 says "Haiku 4.5". But the actual code declares `readonly model = 'claude-sonnet-4-6'` (Sonnet). The model was likely upgraded at some point without updating the documentation.
- **Impact**: No functional impact, but misleading documentation. Sonnet is significantly more expensive than Haiku for a task that runs every 30 minutes.

### LOW: No `chat:getHistory` call for existing session digest

- **Severity**: Low (missing feature)
- **Location**: `src/renderer/hooks/useDigest.ts`
- **Issue**: When the app starts, if there was a previous session with a digest, the digest text is not loaded. The hook starts with `useState('')`. There is no `useEffect` that calls `window.prism.sessions.get()` or reads the `digest` memory block to restore a previously generated digest.
- **Impact**: If the user navigates to the Digest view after app restart, they see "No digest yet" even if one was generated in the previous session and is stored in the digest memory block.

---

## DigestView.tsx Component Analysis (No Changes Needed)

The view component itself is well-structured:

- **Pure presentational**: No `useState`, no `useEffect`, no direct backend calls. All data comes via props.
- **Proper null handling**: Correctly handles three states (`isDigesting && !digestText`, `digestText`, `!isDigesting && !digestText`).
- **XSS via dangerouslySetInnerHTML**: Uses `renderMarkdown(digestText)` which calls `escapeHtml()` on all input before formatting. The custom markdown renderer properly escapes `<`, `>`, `&`, `"` before applying formatting rules. Safe.
- **Memory-safe export**: `handleExportMd` creates a blob URL and revokes it immediately after triggering download. No leak.
- **Clipboard**: `handleCopyDigest` uses `navigator.clipboard.writeText` which is the modern async API. No fallback for HTTP contexts, but Electron renderer runs in a secure context, so this is fine.
- **Pipeline rendering**: Uses array index as React key (`key={i}`), which is acceptable here since the pipeline array is static once created (steps are mutated in place via spread, never reordered or filtered).

---

## Data Flow Diagram

```
User clicks "Stop Session"
  -> App.tsx handleStopSession()
    -> listening.pauseListening()
    -> setView('digest')
    -> digest.generateDigest()

useDigest.generateDigest():
  1. Sets isDigesting=true, creates pipeline steps
  2. Builds transcript + conversation from snapshots
  3. Calls window.prism.digest.generate(transcript, conversation)
     -> preload: ipcRenderer.invoke('digest:generate', { transcript, conversation })
     -> ipc-bridge: agents.summary.generateDigest()  [IGNORES payload]
       -> SummaryAgent reads memory blocks, queries Claude
       -> Writes to 'digest' block
       -> Posts 'digest-report' to bus
       -> Returns DigestResult { rawText, decisions, ... }
     -> ipc-bridge returns { success: true, response: DigestResult }
  4. [PATH A - IPC return] Extracts rawText from response, calls setDigestText()
  5. [PATH B - Bus event] Bus subscription catches digest-report
     -> broadcasts 'digest:complete' with { digest: rawText, ... }
     -> useDigest onComplete listener receives event
     -> Extracts digest field, calls setDigestText() [DUPLICATE]

ViewRouter passes digestText/isDigesting/pipeline/onBack to DigestView
DigestView renders markdown via renderMarkdown(digestText)
```

---

## Files Modified

| File | Changes |
|------|---------|
| `src/renderer/hooks/useDigest.ts` | Fixed 3 bugs: event field name mismatch, DigestResult object extraction, stale dependency |
