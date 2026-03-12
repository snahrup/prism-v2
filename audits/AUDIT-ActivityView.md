# AUDIT: ActivityView.tsx

**File**: `src/renderer/views/ActivityView.tsx` (413 lines -> 441 lines)
**Audited**: 2026-03-11
**Backend**: `src/core/api/routes/observations.ts`, `src/core/storage/observation-log.ts`
**Preload**: `src/preload/index.ts` (observations namespace)
**IPC Bridge**: `src/main/ipc-bridge.ts` (section 5: Observations, line 924: event forwarding)
**Desired end-state**: `audits/desired-endstate/client/src/pages/Timeline.tsx`

---

## Summary

The ActivityView had a critical data shape mismatch that silently broke all agent filtering, agent name display, and agent color rendering. The SQLite `observations` table uses `agent_id` (snake_case), but the `ObservationEntry` TypeScript interface expects `agentId` (camelCase). The IPC handler returns raw SQLite rows without any mapping, so every row arrived in the frontend with `agent_id` set and `agentId` undefined. Additionally, the real-time subscription can never fire due to a backend event name mismatch (`'entry'` vs `'observation'`). The component also lacked unmount guards on its async data loading.

---

## Frontend Bugs Found & Fixed

### CRITICAL: Data shape mismatch -- `agent_id` vs `agentId`
- **Severity**: Critical (agent filters, colors, and names silently broken)
- **Root cause**: `ObservationLog.getRecent()` runs `SELECT * FROM observations`, returning raw SQLite rows with the column name `agent_id` (snake_case). The return type is cast as `ObservationEntry[]`, but `ObservationEntry` has `agentId` (camelCase). The IPC handler `'observations:recent'` in `ipc-bridge.ts` line 266-271 returns these raw rows directly without any snake_case-to-camelCase mapping. The HTTP route in `observations.ts` has a `rowToEntry()` mapper that handles this correctly, but the IPC path does not.
- **Impact**: `entry.agentId` is always `undefined`. Agent filter (`e.agentId !== agentFilter`) never matches, so filtering appears broken. `AGENT_COLORS[entry.agentId]` always falls through to the `|| 'var(--text-tertiary)'` fallback, so every row appears gray. The agent name display shows nothing (undefined renders as empty string in JSX).
- **Fix**: Added `normalizeEntry()` function that normalizes both snake_case (`agent_id`) and camelCase (`agentId`) into a proper `ObservationEntry`. Applied to both the initial load results and real-time subscription entries.

### HIGH: No unmount guard on async data load
- **Severity**: High (setState on unmounted component)
- **Root cause**: The initial load `useEffect` fires an async IIFE that calls `window.prism.observations.recent()`. If the user navigates away before the IPC response arrives, `setEntries()` and `setLoading(false)` fire on an unmounted component.
- **Impact**: React warning "Can't perform a React state update on an unmounted component." Potential memory leak from the retained closure.
- **Fix**: Added `mountedRef` with a cleanup effect. Both the initial load callback and the real-time subscription callback check `mountedRef.current` before calling `setState`.

### MEDIUM: `tryPrettyJson` only accepts string, but `detail` could be non-string
- **Severity**: Medium (defensive programming)
- **Root cause**: `tryPrettyJson` was typed as `(s: string): string`. The `ObservationEntry.detail` field is typed as `string`, but the normalizer accepts `Record<string, unknown>`, and if the backend ever sends a pre-parsed object (e.g., from the real-time emission which constructs a full `ObservationEntry` in-memory), `detail` could arrive as an object.
- **Impact**: Would call `JSON.parse()` on a non-string, throwing.
- **Fix**: Changed `tryPrettyJson` to accept `unknown`. If input is not a string, it tries `JSON.stringify` directly; if that fails, falls back to `String()`.

### LOW: Unused import `useCallback`
- **Severity**: Low (dead code)
- **Root cause**: `useCallback` was imported from React but never used in the component.
- **Fix**: Removed from import list.

### LOW: `onBack` prop destructured but never used
- **Severity**: Low (dead prop)
- **Root cause**: The `Props` interface declares `onBack: () => void` and it is passed by `ViewRouter` as `onBack={goHome}`, but the component never renders a back button or uses the callback.
- **Impact**: No runtime impact, just dead code. Kept in interface for consistency with other views' contracts.

---

## Backend Issues (DOCUMENTED ONLY -- not fixed)

### B1: IPC bridge subscribes to wrong event name -- real-time observation forwarding is dead
- **File**: `src/main/ipc-bridge.ts` line 924
- **Issue**: The IPC bridge registers `observationLog.on('entry', ...)` to forward new observations to the renderer via `broadcast('observation:new', ...)`. However, `ObservationLog.log()` emits `this.emit('observation', full)` (line 28 of `observation-log.ts`). The event name is `'observation'`, not `'entry'`. The listener never fires.
- **Impact**: `window.prism.observations.onNew()` callbacks in the renderer NEVER receive data. The ActivityView's real-time subscription (line 118-126) is effectively dead code. Users must refresh or re-navigate to see new observations.
- **Fix needed**: Change `observationLog.on('entry', ...)` to `observationLog.on('observation', ...)` in `ipc-bridge.ts` line 924.
- **Note**: The SSE route in `events.ts` line 81 correctly uses `deps.observationLog.on('observation', onObservation)`, so the web dashboard's SSE stream works fine. Only the Electron IPC path is broken.

### B2: `ObservationLog.getRecent()` returns raw SQLite rows without snake_case mapping
- **File**: `src/core/storage/observation-log.ts` line 120-130
- **Issue**: `getRecent()` does `SELECT * FROM observations` and casts the result as `ObservationEntry[]`. But the SQLite column is `agent_id` (snake_case), while `ObservationEntry.agentId` is camelCase. The cast is a lie -- the runtime objects have `agent_id`, not `agentId`.
- **Impact**: Any consumer of `getRecent()` that accesses `.agentId` gets `undefined`. The HTTP route (`observations.ts`) has a `rowToEntry()` mapper that handles this correctly. The IPC path does not.
- **Fix needed**: Either (a) add a `rowToEntry`-style mapper in `getRecent()` and `search()`, or (b) use `SELECT id, timestamp, agent_id AS agentId, type, summary, detail, reasoning FROM observations` to alias the column at the SQL level.

### B3: `ObservationLog.search()` has the same snake_case problem
- **File**: `src/core/storage/observation-log.ts` line 132-138
- **Issue**: Same as B2. `search()` does `SELECT o.* FROM observations o` and casts as `ObservationEntry[]`. Same `agent_id` vs `agentId` mismatch.
- **Impact**: FTS search results via IPC will also have `agent_id` instead of `agentId`.

### B4: `ObservationLog.getRecent()` return type lies about the shape
- **File**: `src/core/storage/observation-log.ts` line 129
- **Issue**: The return type is declared as `ObservationEntry[]` but the actual runtime shape is `ObservationRow` (with `agent_id` and `reasoning` as `null` instead of `undefined`). This is a type-level lie that TypeScript cannot catch because it's a runtime SQLite result.
- **Recommendation**: Add a mapping function like the HTTP route's `rowToEntry()`, or use SQL column aliases.

### B5: HTTP observation route returns dual-key response for backward compatibility
- **File**: `src/core/api/routes/observations.ts` line 63
- **Issue**: `return c.json({ ...ok(observations), observations, total: countRow.total })` creates a response with both `data` (from `ok()`) and `observations` as top-level keys pointing to the same array. The comment says "TC027 looks for 'observations' key, others look for 'data' key." This is technical debt from test compatibility.
- **Impact**: API consumers may be confused by the dual-key response. Not a bug, but should be consolidated.

---

## Gap Analysis vs Desired End-State (Timeline.tsx)

The desired end-state (`Timeline.tsx`) is a fundamentally different component -- it's a unified event timeline with evidence navigation, workspace filtering, confidence scores, entity extraction, source blend badges, and a modal evidence viewer with tabs. The current `ActivityView` is a simpler observation log viewer. Key gaps:

| Feature | ActivityView | Timeline.tsx (desired) |
|---------|-------------|----------------------|
| Data source | Observation log (agent audit trail) | Unified timeline events (meetings, emails, Jira, etc.) |
| Evidence system | None | Per-event evidence cards with confidence scores |
| Entity extraction | None | People, projects, systems with typed icons |
| Source blending | Single agent source | Multi-source blend badges |
| Confidence scoring | None | ConfidenceBar per event |
| Uncertainty flagging | None | Amber uncertainty badges + detail text |
| Detail viewer | Inline expand (reasoning + detail) | Modal dialog with Evidence / Entities / Metadata tabs |
| Workspace filtering | None | Workspace-aware filtering |
| Animations | None | Framer Motion (stagger, fade, hover) |
| Copy to clipboard | None | Evidence snippet copy with toast |

The ActivityView serves a different purpose (agent observability) than the Timeline (unified event stream). These may coexist as separate views rather than one replacing the other.
