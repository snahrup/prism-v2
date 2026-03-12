# AUDIT: CortexView.tsx

**File**: `src/renderer/views/CortexView.tsx` (579 lines -> 715 lines)
**Audited**: 2026-03-11
**Backend**: `src/main/ipc-bridge.ts` (cortex IPC handlers), `src/core/storage/persistent-store.ts`
**Preload**: `src/preload/index.ts` (cortex namespace)
**Hooks**: N/A (self-contained view, no custom hook)
**Shared types**: `src/shared/types.ts` (CortexInsight, CortexHypothesis, CortexInsightType)

---

## Summary

The CortexView had a fundamental data shape mismatch. The IPC handlers (`cortex:getInsights`, `cortex:getHypotheses`) return `MemoryRecord[]` from `PersistentStore.getByCategory()`, where the actual `CortexInsight`/`CortexHypothesis` data is serialized JSON inside the `value` string field. The view blindly cast the raw response as `CortexInsight[]` and accessed deeply nested properties (`.reasoning.confidence`, `.reasoning.chain`, `.tags`, `.meta.context_sources_used`), which would all be `undefined` -- causing crashes and empty renders. Additionally, the view lacked loading state, unmount guards, and had stale closure issues.

---

## Frontend Bugs Found & Fixed

### CRITICAL: Data shape mismatch -- MemoryRecord[] treated as CortexInsight[]

- **Severity**: Critical (guaranteed crash on real data)
- **Root cause**: `cortex:getInsights` IPC handler calls `persistentStore.getByCategory('cortex-insight', 50)` which returns `MemoryRecord[]` (shape: `{id, category, key, value, source, confidence, createdAt, ...}`). The view cast this directly as `CortexInsight[]` and accessed `.type`, `.title`, `.summary`, `.reasoning.confidence`, `.reasoning.chain`, `.tags`, `.meta.context_sources_used` -- none of which exist on `MemoryRecord`.
- **Impact**: Would crash when accessing `.reasoning.confidence` on `undefined`, or render empty cards with no title/summary/type. The `.tags.length` access would throw `TypeError: Cannot read properties of undefined`.
- **Fix**: Added `parseInsight()` and `isMemoryRecord()` functions. When the response items are `MemoryRecord` objects, the parser extracts and `JSON.parse()`s the `value` field. If the items are already `CortexInsight` objects (e.g., from real-time events), they pass through directly. Malformed entries are filtered out.

### CRITICAL: Data shape mismatch -- MemoryRecord[] treated as CortexHypothesis[]

- **Severity**: Critical (same issue as insights)
- **Root cause**: `cortex:getHypotheses` IPC handler calls `persistentStore.getByCategory('cortex-hypothesis', 50)` returning `MemoryRecord[]`. View cast as `CortexHypothesis[]` and accessed `.status`, `.evidence_for.length`, `.evidence_against.length`, `.history`.
- **Impact**: Same crash pattern -- `.evidence_for.length` on `undefined` would throw.
- **Fix**: Added `parseHypothesis()` with the same MemoryRecord-aware parsing strategy.

### HIGH: setState after unmount -- no mountedRef guard

- **Severity**: High (memory leak / React warning)
- **Root cause**: `loadData()` is async and could resolve after the component unmounts. Multiple `setState` calls (`setInsights`, `setHypotheses`, `setStats`, `setIsLoading`) fire after unmount.
- **Impact**: React warning "Can't perform a React state update on an unmounted component" and potential memory leaks.
- **Fix**: Added `mountedRef` tracking. All async callbacks and event handlers check `mountedRef.current` before calling `setState`. The ref is cleaned up via a dedicated `useEffect` cleanup.

### HIGH: Real-time event handlers also need MemoryRecord parsing

- **Severity**: High (event handlers would also crash)
- **Root cause**: `onNewInsight` and `onHypothesisUpdate` event handlers cast incoming data directly as `CortexInsight`/`CortexHypothesis` without parsing. The bus event forwarding in `ipc-bridge.ts` broadcasts the payload directly from bus messages, which could be either raw objects or MemoryRecords depending on the code path.
- **Fix**: Event handlers now use `parseInsight()` and `parseHypothesis()` for safe parsing, and skip `null` results.

### HIGH: selectedHyp goes stale on real-time hypothesis update

- **Severity**: High (detail panel shows outdated data)
- **Root cause**: When `onHypothesisUpdate` fires, the `hypotheses` list is updated, but `selectedHyp` state is not. If the user is viewing a hypothesis detail panel and that hypothesis gets a status change, the detail panel shows stale data.
- **Fix**: Added `setSelectedHyp((prev) => prev?.id === hyp.id ? hyp : prev)` after updating the list.

### MEDIUM: No loading state -- anti-flash empty state shown before data loads

- **Severity**: Medium (UX issue)
- **Root cause**: On mount, the view shows "No insights yet" empty state immediately before `loadData()` resolves. This is misleading -- the user might think there are no insights when the data simply hasn't loaded yet.
- **Fix**: Added `isLoading` state (default `true`). Shows "Loading insights..." spinner during initial fetch. Empty state only appears after loading completes.

### MEDIUM: Analysis status event shape mismatch

- **Severity**: Medium (stale data display)
- **Root cause**: The `onAnalysisStatus` handler expected `{running?, error?, last_run?, skipped?, stale_skips?}` but the `ipc-bridge.ts` bus event forwarding broadcasts `{analysisRunId, insightCount, hypothesesUpdated, timestamp}` -- no `running` or `last_run` field. The handler would never set `isAnalyzing(false)` from bus events.
- **Fix**: Added `timestamp` to the expected fields. Now reads `status.timestamp` as a fallback for `lastRun`. Changed `setIsAnalyzing` to only fire when `running` is explicitly a boolean (avoids incorrectly setting `false` when the field is absent).

### MEDIUM: Null-safe access for nested insight/hypothesis properties

- **Severity**: Medium (crash prevention)
- **Root cause**: Multiple locations accessed nested arrays and objects without null guards: `insight.reasoning.confidence`, `insight.tags.length`, `selected.reasoning.chain`, `selected.meta.context_sources_used`, `selectedHyp.evidence_for.length`, `selectedHyp.history.length`.
- **Impact**: If any parsed insight has a partial structure (e.g., missing `reasoning` or `tags`), the view would crash.
- **Fix**: All nested property accesses now use `??` fallbacks. The detail panel extracts `reasoning`, `selTags`, `selMeta`, `hypEvFor`, `hypEvAgainst`, `hypHistory` with safe defaults before rendering.

### LOW: Unused imports -- RefreshCw, ChevronDown, ChevronRight

- **Severity**: Low (dead code)
- **Root cause**: Three lucide-react icons imported but never used.
- **Fix**: Removed `RefreshCw`, `ChevronDown`, `ChevronRight` from imports.

### LOW: Unused onBack prop

- **Severity**: Low (dead code)
- **Root cause**: `onBack` is declared as required in Props but never used in the JSX. Other views that use it have a back button in the header.
- **Fix**: Made `onBack` optional (`onBack?: () => void`) to avoid forcing callers to pass it unnecessarily.

### LOW: useCallback dependency arrays missing cortexApi

- **Severity**: Low (correctness)
- **Root cause**: `loadData` and `handleTrigger` both reference `cortexApi` but did not include it in their dependency arrays. The `useEffect` for event subscriptions also had an empty dep array.
- **Fix**: Added `cortexApi` to dependency arrays of `loadData`, `handleTrigger`, and the event subscription `useEffect`.

---

## Backend Issues (Documented, NOT Fixed)

### CRITICAL: cortex:getInsights returns raw MemoryRecord[], not CortexInsight[]

- **File**: `src/main/ipc-bridge.ts` (line 413)
- **Issue**: `persistentStore.getByCategory('cortex-insight', limit)` returns `MemoryRecord[]` where the insight data is JSON-serialized in the `value` field. The handler should parse `JSON.parse(record.value)` before returning to the renderer.
- **Impact**: Frontend must do the parsing (which we've now added), but this is a data contract violation -- the IPC layer should return the correct type.
- **Recommended fix**: In the IPC handler, map records: `records.map(r => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean)`

### CRITICAL: cortex:getHypotheses returns raw MemoryRecord[], not CortexHypothesis[]

- **File**: `src/main/ipc-bridge.ts` (line 419)
- **Issue**: Same as above -- raw `MemoryRecord[]` returned instead of parsed `CortexHypothesis[]`.
- **Recommended fix**: Same JSON.parse mapping.

### HIGH: cortex:analysis-status broadcast shape does not match frontend expectations

- **File**: `src/main/ipc-bridge.ts` (lines 874-879)
- **Issue**: When a cortex-report bus message arrives, the handler broadcasts `{analysisRunId, insightCount, hypothesesUpdated, timestamp}` as the analysis status. The frontend expects `{running, error, last_run, skipped, stale_skips}`. These shapes are completely disjoint.
- **Impact**: The frontend's `onAnalysisStatus` handler cannot extract `running` or `error` from the broadcast, so `isAnalyzing` never resets from bus events (only from the local `handleTrigger` finally block).
- **Recommended fix**: Broadcast a second `cortex:analysis-status` event with `{running: false, last_run: timestamp}` after a cortex-report arrives. Or unify the event shape.

### MEDIUM: No dedicated cortex route in HTTP API

- **File**: `src/core/api/routes/` (missing `cortex.ts`)
- **Issue**: The cortex functionality is only accessible via IPC (Electron). The standalone web dashboard (`src/dashboard/`) has no HTTP route to fetch insights, hypotheses, or trigger analysis. The `messages.ts` and `directives.ts` routes are unrelated to cortex data.
- **Impact**: Web dashboard cannot display cortex data.
- **Recommended fix**: Create `src/core/api/routes/cortex.ts` with GET /cortex/insights, GET /cortex/hypotheses, GET /cortex/stats, POST /cortex/trigger endpoints mirroring the IPC handlers.

### LOW: Memory agent stores insights as opaque JSON strings in KV store

- **File**: `src/core/storage/persistent-store.ts`
- **Issue**: Insights and hypotheses are stored via `persistentStore.save('cortex-insight', id, JSON.stringify(insight))`. This means full-text search only works on the raw JSON string, and querying by insight type, confidence, or tags requires parsing every record.
- **Impact**: No efficient filtering or sorting at the storage layer. All filtering must happen in memory after loading all records.
- **Recommended fix**: Consider a dedicated `cortex_insights` table with typed columns for frequently queried fields (type, confidence, timestamp).
