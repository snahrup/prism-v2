# AUDIT: ConstellationView + ConstellationGraph

**Date**: 2025-03-25
**Scope**: `src/dashboard/views/ConstellationView.tsx`, `src/dashboard/components/ConstellationGraph.tsx`
**Supporting files**: `src/dashboard/lib/sse-client.ts`, `src/dashboard/lib/api-client.ts`, `src/core/api/routes/events.ts`, `src/core/api/routes/agents.ts`, `src/core/api/routes/sessions.ts`, `src/core/api/middleware/sse.ts`, `src/shared/agent-types.ts`, `src/shared/message-types.ts`, `src/shared/design-system.ts`

---

## PASS 1: TRUTH AUDIT

### Data Flow Summary

```
ObservationLog ──┐
AgentBus ────────┤  events.ts (SSE route)     EventSource       ConstellationGraph.tsx
WorkingMemory ───┤  /api/stream/events  ────> (named events) ──> Canvas rendering
Supervisor ──────┘                                              + ConstellationView.tsx
                                                                  (details panel)
```

The ConstellationGraph maintains its own `EventSource` directly to `/prism-api/api/stream/events`. The parent ConstellationView opens a second SSE connection via the shared `createReconnectingSSE` helper.

### Item-by-Item Classification

| # | Data Element | Classification | Evidence |
|---|-------------|----------------|----------|
| 1 | **Hub node ("Prism")** | **REAL (static)** | Always created at center. Represents the Prism system. Not fetched from backend but architecturally correct -- it IS the system. |
| 2 | **6 internal agent nodes** | **REAL (initial status stubbed)** | Nodes are created from the hardcoded `INTERNAL_AGENTS` array (`chat`, `listener`, `memory`, `vision`, `summary`, `task`). Initial status is hardcoded to `'healthy'` (line 214). Real status updates arrive via SSE `agent:health` events from the supervisor, which overwrites the hardcoded value. **If no SSE events arrive (backend down), all agents appear permanently healthy.** |
| 3 | **Agent health status changes** | **REAL** | `agent:health` SSE events originate from two sources: (a) `ObservationLog` entries of type `failure`/`recovery` (events.ts lines 44-52), (b) `AgentSupervisor` health-changed/circuit-changed/restarting events (events.ts lines 133-153). Both are wired to real backend EventEmitters. Graph handler (line 958-974) correctly updates node status and triggers visual feedback (flashFailure for failures, status property update for transitions). |
| 4 | **Inter-agent message particles** | **REAL** | `message:new` SSE events come from `AgentBus.on('message')` (events.ts lines 88-113). The graph handler (lines 912-930) extracts `fromAgent`/`toAgent`, maps to node IDs, and fires visual particles. Also handles broadcast messages (single agent to hub). The AgentBus is a real hybrid EventEmitter + SQLite system, so these represent actual inter-agent communication. |
| 5 | **Memory block update pulses** | **REAL** | `memory:update` SSE events come from two sources: (a) `ObservationLog` entries of type `block-modified` (events.ts lines 28-35), (b) `WorkingMemory.onChange()` notifications (events.ts lines 116-131). The graph handler (lines 934-944) pulses the owning agent node and fires a particle to hub. |
| 6 | **Tool activity pulses** | **REAL** | `tool:activity` SSE events come from `ObservationLog` entries of type `tool-invoked`/`tool-result` (events.ts lines 62-72). NOTE: the events.ts route emits these as `message:new` with `source: 'tool-activity'`, NOT as `tool:activity`. The graph's `tool:activity` listener (lines 947-955) **will never receive events** because the backend emits them under a different event name. |
| 7 | **External session nodes** | **REAL** | `session:registered` SSE events originate from `sessions.ts` POST handler (lines 102-112), which broadcasts via AgentBus. The events.ts route (lines 93-99) forwards these as typed SSE events. The graph handler (lines 976-983) calls `addExternalNode()` to place them in the outer ring. `session:ended` (lines 986-997) correctly marks them ended. |
| 8 | **Suggestion/discovery particles** | **REAL** | `suggestion:new` SSE events come from `ObservationLog` entries of type `agent-decision` (events.ts lines 36-42). Graph handler (lines 999-1010) pulses the agent and fires a discovery particle to hub. |
| 9 | **Generic observation pulses** | **REAL** | The generic `observation` event listener (lines 1013-1021) pulses nodes for any observation type. However, looking at events.ts, all observations are mapped to *named* SSE event types (`memory:update`, `agent:health`, `message:new`, `suggestion:new`), so the generic `observation` handler acts as a fallback that currently receives nothing. |
| 10 | **Demo particles on mount** | **STUBBED/DECORATIVE** | Lines 1071-1079 fire 4 hardcoded particles 500ms after mount: listener->hub, hub->chat, memory->chat, vision->hub. This is purely cosmetic to make the view look alive on load. |
| 11 | **Node count badge** | **PARTIAL** | ConstellationView displays `nodeCount` (initially 7). The graph exposes `onNodeCountChange` callback, but ConstellationView does NOT pass it (line 443-445). The badge is stuck at 7 and never updates when external sessions join. |
| 12 | **SSE connection indicator** | **REAL** | The view's own `createReconnectingSSE` connection status drives the green/red dot and "Live"/"Connecting..." label. Accurately reflects whether the SSE stream is open. |
| 13 | **Details panel observations** | **REAL** | The view's SSE handler (lines 370-383) collects observation entries from events that include both `agentId` and `observationId` fields. These come from ObservationLog-sourced events (memory:update, message:new, suggestion:new, agent:health). Filtered by selected node's agentId. Capped at 100 total, 20 displayed. |
| 14 | **Physics simulation** | **REAL (visual only)** | Force-directed layout with repulsion, spring forces, center gravity, damping. Not data-driven -- purely visual. Nodes are draggable. Hub gravitates to center. |
| 15 | **Observation type colors** | **REAL** | Color mapping in `observationType()` style function uses `colors.agents.*` tokens. However, several observation types from the backend (`context-budget-trim`, `subprocess-spawn`, `subprocess-exit`, `knowledge-extraction`, `soul-update`) have no specific color mapping and fall to the default gray. |

### Critical Findings

**FINDING 1: tool:activity SSE events are never received.** The graph listens for `tool:activity` named events, but events.ts emits tool-invoked/tool-result observations as `message:new` events. The graph's `message:new` handler only processes messages with `fromAgent`+`toAgent` fields, which tool events don't have (they have `agentId` + `source: 'tool-activity'`). Net effect: tool invocations pulse the node via the `observation` generic handler in sse-client.ts `onmessage` fallback, but never trigger dedicated visual feedback or particles in the graph. **Severity: Medium -- tool activity is visually muted.**

**FINDING 2: Node count badge is stuck at 7.** `onNodeCountChange` prop is defined on ConstellationGraph but never wired in ConstellationView. External sessions joining are invisible in the badge count. **Severity: Low -- cosmetic.**

**FINDING 3: Initial agent status is always "healthy".** No initial HTTP fetch to `/api/agents` to get real health state. If an agent is unhealthy when the dashboard loads, it shows as healthy until the next SSE health event. **Severity: Medium -- stale state on load.**

**FINDING 4: Duplicate SSE connections.** ConstellationView opens its own SSE via `createReconnectingSSE`, and ConstellationGraph opens a separate `EventSource` directly. Both connect to the same endpoint. The view's connection collects observations for the details panel; the graph's drives canvas animations. This is wasteful but not broken. **Severity: Low -- resource waste.**

**FINDING 5: Demo particles are deceptive.** Hardcoded particles fire on mount regardless of actual system state. A user seeing particles might believe agents are communicating when the backend is offline. **Severity: Low -- misleading but minor.**

**FINDING 6: `vision-capture` events not handled in graph.** events.ts maps `vision-capture` observations to `memory:update` SSE events, but the payload has no `agentId` field -- it uses `source: 'vision-capture'` instead. The graph's `memory:update` handler checks for `agentId` and will skip these. The ConstellationView observation collector also requires `agentId` + `observationId`. **Severity: Low -- vision captures are invisible in constellation.**

### Verdict: Is the Graph Decorative?

**No -- the graph is wired to real backend data.** Agent health, inter-agent messages, memory block updates, and session lifecycle all flow through real SSE events from actual backend EventEmitters. The physics simulation is cosmetic but the data driving node status, glow, and particles is live. The caveats are: (1) demo particles on mount are fake, (2) tool activity is silently dropped, (3) initial state requires an SSE event to become accurate, (4) vision captures are invisible.

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy

| Level | Element | Assessment |
|-------|---------|------------|
| Primary | Hub node (center, largest, 34px radius) | Good. Clear focal point. Terracotta border + "P" initial. |
| Secondary | 6 agent nodes (inner ring, 24px radius) | Good. Hexagonal arrangement, color-coded, labeled. |
| Tertiary | External session nodes (outer ring, 18-22px) | Good. Smaller radius, HSL-generated colors, project name subtitle. |
| Edges | L-shaped orthogonal connections | Good. Dashed lines with animated dash offset. Corner dots add visual interest. Data pulse particles along active connections. |
| Status | Status indicator dots (top-right of nodes) | Good. Green/yellow/red with dark stroke for contrast against any background. |
| Ambient | Engineering grid, radial vignette | Good. Very subtle (3% opacity grid, warm amber vignette). Adds depth without distraction. |

### Information Density

- **Graph area**: Low density by design -- force-directed layout with repulsion keeps nodes spread. Works well for 7-15 nodes. Would get crowded at 20+ external sessions.
- **Legend**: Compact, positioned bottom-left with glassmorphic background. Three sections (agents, node types, status) separated by vertical dividers. Good information encoding.
- **Details panel**: Medium density. 320px slide-in sidebar with avatar, status badge, metrics table, scrollable observation list. Good progressive disclosure.

### Interaction Model

| Interaction | Implementation | Assessment |
|-------------|---------------|------------|
| Hover | Canvas hit-test, cursor changes to `grab`, node fill lightens | Good. Immediate feedback. |
| Click | Selects node, opens details panel. Click again deselects. | Good toggle pattern. |
| Drag | Moves non-hub nodes. Hub is fixed. | Good. Prevents losing nodes off-screen (bounds clamping). |
| Panel close | "x" button with hover state | Functional but the "x" should be a proper icon character or SVG. |

### Empty / Error / Loading States

| State | Handling | Assessment |
|-------|----------|------------|
| No SSE connection | Red dot + "Connecting..." label in title bar | **Good.** Clear status. |
| No observations for selected node | "No recent observations for this node" message | **Good.** Helpful empty state text. |
| Backend offline | Graph shows all agents as "healthy" (hardcoded), no particles after demo | **Bad.** Should indicate stale data or show a warning. |
| Node with no agentId selected | Observation list shows all recent observations unfiltered | **Acceptable.** Hub node shows global feed, which makes sense. |
| Details panel hidden | Panel width animates to 0, content still rendered but overflow:hidden | **Acceptable.** Could skip rendering entirely for perf but negligible at this scale. |

### Design System Compliance

| Token | Used? | Notes |
|-------|-------|-------|
| `colors.bg.dark` | Yes | Container background |
| `colors.bg.darkSecondary` | Yes | Title bar, details panel |
| `colors.bg.darkTertiary` | Yes | Node avatar bg, observation items |
| `colors.text.inverse` | Yes | Title, node label, metric values |
| `colors.text.tertiary` | Yes | Timestamps, hints, metric labels |
| `colors.accent.primary` | Yes | Hub color, badge |
| `colors.accent.success/warning/error` | Yes | Status badges, connection dot |
| `colors.agents.*` | Yes | Node colors, observation type badges |
| `colors.border.darkSubtle` | Yes | Borders, dividers |
| `typography.fonts.ui` | Yes | Container font-family |
| `typography.fonts.mono` | Yes | Observation timestamps, metric values |
| `typography.sizes.*` | Yes | Consistent usage |
| `typography.weights.*` | Yes | Consistent usage |
| `radii.*` | Yes | Badges, panels, observation items |

Compliance is **excellent**. Nearly all values come from design tokens. The only hardcoded values are:
- Canvas background `#0d0d12` (slightly different from `colors.bg.dark` which is `#1A1916`)
- Canvas label colors `#F5F3F0`, `#9C958E`, `#6B6560` (match design tokens but are hardcoded hex in canvas code since canvas API doesn't support CSS variables)
- Grid opacity `rgba(196, 112, 75, 0.03)` (correctly uses terracotta values)

### Accessibility

| Criterion | Status | Notes |
|-----------|--------|-------|
| Keyboard navigation | **FAIL** | Canvas element has no tabIndex, no keyboard event handlers. Nodes cannot be selected via keyboard. |
| Screen reader | **FAIL** | Canvas has no ARIA label, no role. No alternative text representation of the graph. |
| Color contrast | **PARTIAL** | Status indicator dots have sufficient contrast against dark background. Node labels at `#9C958E` on `#0d0d12` have ~4.2:1 ratio (passes AA for large text only). Legend text at 10px is below AA. |
| Motion sensitivity | **FAIL** | No `prefers-reduced-motion` check. Continuous animation (pulse, particles, glow decay) runs unconditionally. |
| Focus indicators | **FAIL** | Close button and interactive elements have no visible focus ring. |

---

## PASS 3: MODERNIZATION

### React Patterns

| Pattern | Current | Assessment |
|---------|---------|------------|
| State management | `useRef` for mutable canvas state, `useState` for React-rendered UI | **Good.** Correct separation -- canvas state doesn't need React re-renders. |
| Effect dependencies | All `useCallback`s have proper dependency arrays (most are `[]` since they only reference refs) | **Good.** No stale closure issues. |
| Component structure | ConstellationGraph is a single 1110-line component | **Needs splitting.** Physics, rendering, SSE handling, and mouse interaction could be separate hooks. |
| Cleanup | Both SSE connections cleaned up in effect return functions | **Good.** No leaks. |
| Event handling | Direct canvas mouse events | **Acceptable.** Canvas rendering requires this pattern. |

### TypeScript Quality

| Area | Assessment |
|------|------------|
| Type coverage | Good. `ConstellationNode`, `ConstellationEdge`, `Particle` are well-defined. SSE event payloads use `as` casts after JSON.parse, which is unavoidable. |
| Exported types | `ConstellationNode`, `NodeKind`, `ConstellationEdge`, `Particle` all exported for consumers. |
| Type safety gaps | (1) `SessionRegistration` payload from SSE is cast with `as SessionRegistration` without validation. (2) `AgentId` casts on SSE payloads assume backend sends valid values. (3) Style objects use `as React.CSSProperties` and `as any` for fontWeight. |
| Unused props | `className` on ConstellationGraph is accepted but only passed to container div, where inline style already controls everything. |

### Performance

| Area | Current | Assessment |
|------|---------|------------|
| Frame rate | Throttled to ~30fps (33ms threshold) | **Good.** Sufficient for this visualization. |
| Tab visibility | Skips rendering when `document.hidden` | **Good.** Saves battery on background tabs. |
| Canvas DPR | Handles `devicePixelRatio` correctly | **Good.** Sharp rendering on HiDPI displays. |
| Node lookup | Linear scan `nodes.find()` inside O(n^2) physics loop and per-edge rendering | **Acceptable** for n<20. Would need optimization (Map) for larger node counts. |
| Edge cleanup | Edges filtered every frame to remove faded ones | **Good.** Prevents unbounded growth. |
| Observation storage | Capped at 100 entries in ref, displayed 20 | **Good.** Bounded memory. |
| Resize handling | Direct window resize listener | **Should use ResizeObserver** for container-level resize detection (sidebar toggle, etc.). |
| SSE duplication | Two independent SSE connections | **Should consolidate** into one shared connection. |

### Code Organization

| Issue | Details |
|-------|---------|
| File size | ConstellationGraph.tsx is ~1110 lines. Should extract: `useConstellationPhysics`, `useConstellationSSE`, `useCanvasInteraction`, `drawConstellationFrame` renderer. |
| Inline styles | ConstellationView.tsx has ~336 lines of style objects (53% of file). Should extract to a shared styles file or use CSS modules. |
| Constants | Physics constants (REPULSION, SPRING_K, etc.) and EDGE_COLORS are well-organized at file top. |
| Magic numbers | Canvas rendering has many hardcoded pixel values (glow radius offsets, font sizes, alpha values). Could extract to a `CONSTELLATION_THEME` constant. |

### CSS/Styling

| Area | Assessment |
|------|------------|
| Approach | Inline style objects in ConstellationView, direct canvas API in ConstellationGraph | Reasonable for canvas-based view. |
| Animation | CSS `@keyframes constellationPulse` injected via `<style>` tag in JSX. Only used for the connection dot. | Works but unconventional. |
| Responsive | Canvas resizes to container. Legend uses `flexWrap`. Details panel has fixed 320px width. | **No breakpoint handling.** On narrow screens the panel could obscure the graph entirely. |
| Dark mode | Hardcoded dark theme throughout. No light mode support. | Matches dashboard convention. |

---

## SUMMARY OF ISSUES (ranked by severity)

### High

(none)

### Medium

| # | Issue | Location | Fix |
|---|-------|----------|-----|
| M1 | `tool:activity` events never received -- event name mismatch | ConstellationGraph.tsx:947 vs events.ts:62-72 | Either (a) add `tool:activity` SSE event type in events.ts, or (b) handle tool events in the `message:new` handler by checking `source === 'tool-activity'`. |
| M2 | Initial agent status hardcoded to `healthy` -- no load-time fetch | ConstellationGraph.tsx:214 | Add `useEffect` that fetches `GET /api/agents` on mount and sets initial node statuses. |
| M3 | `vision-capture` events missing `agentId` -- invisible in constellation | events.ts:53-60 | Add `agentId: 'vision'` to the `vision-capture` SSE payload. |

### Low

| # | Issue | Location | Fix |
|---|-------|----------|-----|
| L1 | Node count badge stuck at 7 | ConstellationView.tsx:443 | Wire `onNodeCountChange` prop: `onNodeCountChange={setNodeCount}`. |
| L2 | Demo particles fire on mount regardless of backend state | ConstellationGraph.tsx:1071-1079 | Gate behind SSE connection confirmation or remove entirely. |
| L3 | Duplicate SSE connections | ConstellationView.tsx:363 + ConstellationGraph.tsx:908 | Share a single SSE connection between view and graph. |
| L4 | Canvas background color mismatch | ConstellationGraph.tsx:480 | Change `#0d0d12` to `colors.bg.dark` (`#1A1916`) or extract as constant. |
| L5 | No keyboard/screen-reader accessibility | ConstellationGraph.tsx:1095 | Add `tabIndex={0}`, `role="img"`, `aria-label`, keyboard navigation for nodes. |
| L6 | No `prefers-reduced-motion` support | ConstellationGraph.tsx | Check media query, reduce/disable animation when preferred. |
| L7 | Resize uses window event, not ResizeObserver | ConstellationGraph.tsx:1068 | Switch to `ResizeObserver` on container. |
| L8 | ConstellationGraph.tsx is 1110 lines | -- | Extract hooks: `useConstellationPhysics`, `useConstellationSSE`, `useCanvasInteraction`. |
| L9 | ConstellationView.tsx is 53% style definitions | -- | Extract style objects to separate file. |
| L10 | `generic observation` SSE handler receives nothing | ConstellationGraph.tsx:1013 | Dead code. Remove or document. |
