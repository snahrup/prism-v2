# AUDIT: AgentMonitor (Dashboard View)

**Audited**: 2026-03-25
**Files**:
- `src/dashboard/views/AgentMonitor.tsx` (349 lines)
- `src/dashboard/lib/api-client.ts` — `agents` namespace (lines 41-45)
- `src/core/api/routes/agents.ts` (84 lines)
- `src/core/agents/runtime.ts` — `AgentSupervisor` (331 lines)
- `src/core/agents/base-agent.ts` — `getHealth()` (lines 635-649)
- `src/core/api/routes/events.ts` — SSE health event wiring (lines 133-153)
- `src/dashboard/lib/sse-client.ts` — SSE client (150 lines)
- `src/dashboard/App.tsx` — event routing to AgentMonitor (line 155)

---

## PASS 1: TRUTH AUDIT

### Data Flow Trace

```
AgentMonitor.tsx
  -> api.agents.list()                    [api-client.ts:42]
  -> GET /prism-api/api/agents            [proxied to localhost:3788]
  -> agentRoutes GET /                    [routes/agents.ts:39-50]
  -> SELECT * FROM agent_health           [SQLite]
  -> rowToHealth() maps DB row -> AgentHealth
  -> response: { agents: AgentHealth[] }
```

```
AgentMonitor restart button
  -> api.agents.restart(agentId)          [api-client.ts:44]
  -> POST /prism-api/api/agents/:id/restart  [routes/agents.ts:70-81]
  -> deps.supervisor.restart(agentId)     [runtime.ts:136-187]
  -> agent.abort() + agent.setStatus('healthy') + _persistHealth()
```

```
SSE health events
  -> App.tsx filters sseEvents for type 'agent:health'  [App.tsx:155]
  -> events.ts subscribes to supervisor.on('agent:health-changed')  [events.ts:135-153]
  -> AgentMonitor debounces SSE events, re-fetches agent list
```

### Verdict by Data Element

| Data Element | Source | Verdict | Notes |
|---|---|---|---|
| Agent list | `agent_health` SQLite table | **REAL** | Populated by supervisor `_persistHealth()` on register, start, stop, health poll, restart. |
| Agent status | `base-agent._health.status` | **REAL** | Set by supervisor via `agent.setStatus()`. Polled every 30s. |
| Circuit state | `CircuitBreaker.getStats().state` | **REAL** | Managed per-agent in base-agent. 5-failure threshold, 60s reset. |
| Queries total / failed | `base-agent._health` counters | **REAL** | Incremented on every `streamQuery()` call and caught errors. |
| Avg response time | `base-agent._health.avgResponseMs` | **REAL** | Exponential moving average (0.8/0.2 weighting) updated per query. |
| Uptime | Computed: `now - started_at` | **REAL** | `started_at` persisted to DB; `rowToHealth()` recomputes on read (line 28). |
| Error count | `base-agent._health.errorCount` | **PARTIAL** | Resets to 0 on successful query (line 337). Also reset on circuit breaker reset (line 668). Only counts consecutive errors, not lifetime. The label "Errors" is misleading -- it's "consecutive errors since last success". |
| Last activity | `base-agent._health.lastActivity` | **REAL** | Updated on query success and failure. |
| Restart action | `supervisor.restart()` | **REAL** | Full implementation: abort, status cycle, circuit reset, restart tracking with window limits (3 per 10min). |
| SSE health events | events.ts supervisor subscription | **BROKEN** | `AgentSupervisor` does NOT extend `EventEmitter`. It has no `.on()` method. The guard `typeof deps.supervisor.on === 'function'` (events.ts:135) silently fails. SSE `agent:health` events from the supervisor path are **never emitted**. |
| SSE health events (fallback) | events.ts observation log | **PARTIAL** | `failure` and `recovery` observation types DO emit `agent:health` SSE events (events.ts:45-52). This partially compensates, but misses status transitions (healthy->degraded->unhealthy) and restarts. |

### Critical Findings

**F1. SSE health events are broken (events.ts:135-153)**
The `AgentSupervisor` class (runtime.ts) does not extend `EventEmitter` and has no `.on()` method. The SSE event route attempts to subscribe to `deps.supervisor.on('agent:health-changed', ...)` but the type guard `typeof deps.supervisor.on === 'function'` fails silently. Result: the dashboard never receives real-time health change notifications from the supervisor. The 10s polling interval compensates, but the SSE events section at the bottom of the view will only show `failure`/`recovery` observations, not status transitions.

**F2. "Errors" label is misleading (AgentMonitor.tsx:311)**
`errorCount` in `base-agent.ts` is reset to 0 after every successful query (line 337) and on circuit breaker reset (line 668). It represents "consecutive errors since last success", not total errors. The UI shows it as "Errors" without qualification, which implies lifetime count. The `queriesFailed` field IS a lifetime counter but is only shown indirectly via success rate.

**F3. sseKeyCounter is a module-level mutable counter (AgentMonitor.tsx:33)**
`let sseKeyCounter = 0` is defined outside the component. It increments monotonically across renders AND across unmount/remount cycles. This means keys are never recycled, which is correct for React key stability, but the counter will grow unbounded across hot reloads in dev mode. Minor -- not a production issue, but atypical.

**F4. Restart response is fire-and-forget on the UI side (AgentMonitor.tsx:91-105)**
`handleRestart` calls `api.agents.restart()`, then waits 2000ms before re-fetching. But `setRestarting(null)` is in the `finally` block, which runs immediately after the POST completes -- not after the 2s delay. The button stops showing "Restarting..." before the re-fetch confirms the new state.

**F5. No validation of agentId on restart route (routes/agents.ts:71)**
The route casts `c.req.param('id') as AgentId` without validation. A request to `POST /agents/garbage/restart` will hit the supervisor, which returns silently when the agent isn't found (runtime.ts:138 `if (!agent) return;`), and the route responds `{ restarted: true }` -- a lie.

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy

| Aspect | Assessment | Notes |
|---|---|---|
| Page title | Good | "Agent Monitor" with subtitle showing agent count. |
| Grid layout | Good | `auto-fill, minmax(380px, 1fr)` responsive grid. |
| Card structure | Good | Agent color bar at top (3px), header row with dot + name + restart button, stats grid below. |
| Information density | Appropriate | 8 stats in a 2x4 grid per card. Not overwhelming. |
| SSE events section | Weak | Flat list at the bottom, limited to 10 items, no expand/collapse, no filtering. |

### Design System Compliance

| Element | Compliant | Issue |
|---|---|---|
| Typography: `ui-text`, `mono-text` classes | Yes | Correctly uses design system font classes. |
| Colors: CSS variables | Yes | All colors via `var(--*)`. Agent colors via `var(--agent-*)`. |
| Cards: `prism-card` class | Yes | Uses standard card class with custom padding override. |
| Radii: `var(--radius-sm)`, `var(--radius-md)` | Yes | Restart button uses `radius-sm`, cards use `radius-lg` via class. |
| Transitions: `var(--duration-fast)`, `var(--ease-default)` | Yes | Restart button has transition. |
| Shadows: inherited from `.prism-card` | Yes | |
| Spacing | Mostly | Inline styles use px/rem values directly rather than design token spacing, but values are consistent with the token scale. |
| Dark mode | Inherited | All vars have dark mode overrides in globals.css. Component inherits. |

### Missing States

**S1. No `starting` status dot style**
`globals.css` defines `.agent-dot.healthy`, `.degraded`, `.unhealthy`, `.stopped` but NOT `.starting`. The component generates class `starting` (line 238) which has no CSS rule -- the dot renders with no background color (transparent).

**S2. No empty state**
If `agents` array is empty after loading (e.g., supervisor not started), the grid renders nothing with no message. Should show "No agents registered" or similar.

**S3. Error banner has no dismiss**
The error banner (lines 139-150) shows but cannot be dismissed. It persists until the next successful fetch.

**S4. No loading state on individual cards during restart**
The card shows a disabled button text "Restarting..." but no visual change on the card itself (no spinner, no opacity change, no skeleton).

### Accessibility

| Check | Status | Issue |
|---|---|---|
| Button semantics | OK | Uses `<button>` for restart. |
| Color-only indicators | **Fail** | Agent status is communicated ONLY via dot color. No text label or icon distinguishes healthy/degraded/unhealthy dots for colorblind users. The status IS shown as text in the stats grid, but the dot is the primary indicator. |
| Keyboard navigation | **Partial** | Restart button is focusable. No focus-visible styles defined. No keyboard shortcut for quick restart. |
| Screen reader | **Fail** | Dot has no `aria-label`. Agent cards have no ARIA landmark or role. Status is visually conveyed but not announced. |
| Contrast | OK | Design system colors meet WCAG AA on their respective backgrounds. |

---

## PASS 3: MODERNIZATION

### React Patterns

| Pattern | Status | Notes |
|---|---|---|
| Functional components | Yes | All three components are function components. |
| Hooks usage | Good | `useState`, `useEffect`, `useCallback`, `useRef` used appropriately. |
| Memoization | **Missing** | `AgentCard` is rendered in a `.map()` but is not wrapped in `React.memo`. Every 10s poll or SSE event re-renders ALL cards even if only one changed. |
| Cleanup | Good | All timers and intervals have cleanup in useEffect returns. `mountedRef` guards async state updates. |
| Key stability | OK | Keys use `agent.agentId` which is stable. SSE event keys use monotonic counter. |
| State colocation | Good | State is local to the component, no unnecessary lifting. |

### TypeScript

| Check | Status | Notes |
|---|---|---|
| Props interface | Good | `Props` interface is explicit. |
| Type imports | Good | Uses `import type` for `AgentHealth`, `AgentId`, `SSEEvent`. |
| Type assertions | **Weak** | `event.data as Record<string, unknown>` (line 183) and `data.agentId as AgentId` (line 185) are unsafe casts. SSE event data shape is not validated. |
| Nullish handling | Good | Uses `??` and nullish coalescing throughout. |
| Return types | Implicit | Helper functions lack explicit return types. Not a problem, but could improve readability. |

### Performance

| Area | Status | Notes |
|---|---|---|
| Re-render frequency | **High** | Parent `App.tsx` stores ALL SSE events in state (up to 500). Every SSE event triggers App re-render -> AgentMonitor re-render -> all cards re-render, even though AgentMonitor only uses `agent:health` filtered events. The `eventsByType` callback in App.tsx creates a new array on every call (no memoization). |
| Fetch storms | Mitigated | SSE-triggered refreshes debounced to 500ms. Good. |
| Memory | OK | SSE buffer capped at 500 events in App.tsx. Local state cleanup on unmount. |
| Bundle | Light | No heavy dependencies. Pure React + fetch. |

### Code Organization

| Aspect | Status | Notes |
|---|---|---|
| File size | OK | 349 lines for 3 components + 2 helpers is acceptable. |
| Component decomposition | Good | `AgentMonitor` (orchestrator), `AgentCard` (per-agent), `StatCell` (reusable). |
| Inline styles | **Heavy** | All styling is inline via `style={{}}` objects. No CSS modules, no Tailwind classes (despite Tailwind being available). This creates style objects on every render and makes the JSX harder to scan. |
| Hardcoded values | Some | `380px` min card width, `10_000` poll interval, `2000` restart delay, `500` debounce -- all hardcoded. Should be constants or configurable. |

### Specific Issues

**M1. Inline style objects created on every render**
Every `style={{...}}` in JSX creates a new object on each render. For the stats grid alone, 8 StatCell calls each create 2 style objects = 16 objects per card, times 6 agents = 96 style objects per render. Not catastrophic, but easily avoidable by hoisting to module-level constants or using CSS classes.

**M2. `eventsByType` in App.tsx is not memoized correctly**
```tsx
const eventsByType = useCallback((type: string) => {
  return sseEvents.filter(e => e.type === type);
}, [sseEvents]);
```
This returns a NEW filtered array every time `sseEvents` changes (which is every SSE event). The `useCallback` only memoizes the function reference, not its return value. Combined with AgentMonitor's `useEffect` dependency on `sseEvents.length`, this causes unnecessary effect triggers even when the `agent:health` subset hasn't changed.

**M3. Module-level mutable state (`sseKeyCounter`)**
While functionally correct, module-level mutable state (`let sseKeyCounter = 0` at line 33) is an anti-pattern in React. It survives component unmount/remount and grows unbounded. In StrictMode (dev), double-rendering will increment it faster than expected. A `useRef` counter inside the component would be cleaner.

---

## Summary Scorecard

| Dimension | Score | Key Issue |
|---|---|---|
| Data truth | 7/10 | All health data is real from SQLite via supervisor. SSE health events are broken (supervisor lacks EventEmitter). Error count label is misleading. |
| Interface design | 7/10 | Clean card layout, good density, solid design system compliance. Missing `starting` dot style, no empty state, no a11y on status dots. |
| Modernization | 6/10 | Good hook patterns and cleanup. Heavy inline styles, missing memo on AgentCard, SSE filtering creates unnecessary re-renders. |
| **Overall** | **7/10** | Solid foundation with real data plumbing. The SSE gap is the biggest functional issue. Performance and a11y are the main upgrade paths. |
