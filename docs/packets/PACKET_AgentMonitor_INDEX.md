# PACKET INDEX: AgentMonitor

**Source audit**: `docs/audits/AUDIT-AgentMonitor.md`
**Created**: 2026-03-25
**Packets**: 6, sequenced by dependency and impact

---

## Packet Sequence

| # | Packet | Priority | Est. | Dependency | Summary |
|---|--------|----------|------|------------|---------|
| 1 | Fix SSE health events | **P0** | 30min | None | Make AgentSupervisor extend EventEmitter so the SSE event route receives health change broadcasts. |
| 2 | Restart route validation + UI timing | P1 | 20min | None | Validate agentId on restart route; fix "Restarting..." button timing to match actual refresh. |
| 3 | Missing UI states | P1 | 25min | None | Add `starting` dot CSS, empty state, error dismiss, loading indicator during restart. |
| 4 | Accessibility pass | P1 | 30min | Pkt 3 | Add aria-labels to status dots, screen reader announcements, focus-visible styles. |
| 5 | Performance: memo + SSE filtering | P2 | 25min | None | Wrap AgentCard in React.memo, memoize SSE event filtering in App.tsx, hoist inline style objects. |
| 6 | Label accuracy + minor cleanup | P2 | 15min | None | Rename "Errors" to "Consecutive Errors", extract hardcoded constants, convert sseKeyCounter to useRef. |

---

## Packet 1: Fix SSE Health Events

**Problem**: `AgentSupervisor` (runtime.ts) does not extend `EventEmitter`. The SSE route (events.ts:135-153) tries to subscribe via `deps.supervisor.on(...)` but the guard check fails silently. No real-time health change events reach the dashboard.

**Changes**:
1. `src/core/agents/runtime.ts`: Make `AgentSupervisor` extend `EventEmitter`. Emit `agent:health-changed`, `agent:circuit-changed`, and `agent:restarting` events wherever `bus.broadcast('system', 'session-event', ...)` is already called (lines 99, 122, 169, 182, 297).
2. Verify `events.ts` subscription logic works with the now-emitting supervisor.
3. Test: start system, observe SSE stream for `agent:health` events on status transitions.

**Validation**: Connect to `GET /api/stream/events` via curl or browser EventSource. Restart an agent via `POST /api/agents/chat/restart`. Confirm `agent:health` SSE event appears in the stream.

---

## Packet 2: Restart Route Validation + UI Timing

**Problem A**: `POST /agents/:id/restart` (routes/agents.ts:71) casts the param as `AgentId` without validation. Supervisor silently no-ops on unknown agents but the route returns `{ restarted: true }`.

**Problem B**: `handleRestart` (AgentMonitor.tsx:91-105) sets `restarting` to null in `finally` (immediately after POST resolves) but the re-fetch happens 2s later. The "Restarting..." state disappears before confirmation.

**Changes**:
1. `src/core/api/routes/agents.ts`: Add agentId validation. Check the DB row exists before calling supervisor. Return 404 if not found.
2. `src/dashboard/views/AgentMonitor.tsx`: Move `setRestarting(null)` into the setTimeout callback after re-fetch completes, not in `finally`.

---

## Packet 3: Missing UI States

**Problem**: No CSS for `starting` status dot. No empty state when agents array is empty. Error banner has no dismiss. No visual feedback on card during restart.

**Changes**:
1. `src/shared/globals.css`: Add `.agent-dot.starting { background: var(--accent-info); }` (blue-gray pulsing dot).
2. `src/dashboard/views/AgentMonitor.tsx`: Add empty state below loading check: "No agents registered. Is the supervisor running?"
3. Add dismiss button (`x`) to error banner. Clear error state on click.
4. Add `opacity: 0.6` and subtle pulse animation to the card wrapper when `isRestarting` is true.

---

## Packet 4: Accessibility Pass

**Problem**: Status dots convey information via color only. No ARIA labels. No focus-visible styles on the restart button.

**Changes**:
1. Add `aria-label` to status dots: `aria-label={`${agent.agentId} status: ${agent.status}`}`.
2. Add `role="status"` to the stat cell showing agent status.
3. Add `role="region"` and `aria-label="Agent health cards"` to the card grid container.
4. Add `:focus-visible` outline style to restart button matching design system accent color.
5. Add `aria-live="polite"` to the error banner so screen readers announce errors.

---

## Packet 5: Performance -- Memo + SSE Filtering

**Problem**: Every SSE event triggers full App re-render, which re-renders AgentMonitor + all AgentCards. `eventsByType` creates a new array reference every time. AgentCard is not memoized.

**Changes**:
1. `src/dashboard/views/AgentMonitor.tsx`: Wrap `AgentCard` in `React.memo` with a custom comparator that checks `agent.status`, `agent.circuitState`, `agent.queriesTotal`, `agent.errorCount`, `agent.lastActivity`, and `isRestarting`.
2. `src/dashboard/App.tsx`: Replace `eventsByType` callback with `useMemo` that produces a stable object of filtered event arrays. Or pass the full events array and let child components filter (avoids new array allocation in App).
3. Hoist frequently-used inline style objects to module-level constants in AgentMonitor.tsx (header styles, grid styles, stat cell styles).

---

## Packet 6: Label Accuracy + Minor Cleanup

**Problem**: "Errors" stat label implies lifetime count but shows consecutive errors. Module-level `sseKeyCounter`. Hardcoded magic numbers.

**Changes**:
1. `AgentMonitor.tsx`: Change `label="Errors"` to `label="Consec. Errors"` (line 311). Add a title/tooltip with full explanation.
2. Extract constants: `POLL_INTERVAL_MS = 10_000`, `RESTART_REFRESH_DELAY_MS = 2000`, `SSE_DEBOUNCE_MS = 500`, `MIN_CARD_WIDTH = '380px'`, `MAX_SSE_EVENTS_SHOWN = 10`.
3. Move `sseKeyCounter` into the component as a `useRef(0)`.
4. Add explicit return types to `formatTimestamp` and `formatDuration` (already have them, just confirming).
