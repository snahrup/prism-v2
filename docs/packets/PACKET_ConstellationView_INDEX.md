# WORK PACKET INDEX: ConstellationView

**Source Audit**: `docs/audits/AUDIT-ConstellationView.md`
**Date**: 2025-03-25

---

## Packet Overview

5 work packets derived from the 3-pass audit. Ordered by impact. Each is independently shippable.

---

## PACKET 1: Fix Data Flow Gaps (M1 + M2 + M3)

**Effort**: Small (1-2 hours)
**Files**: `src/core/api/routes/events.ts`, `src/dashboard/components/ConstellationGraph.tsx`

### Tasks

1. **M1 -- Fix tool:activity event mismatch.**
   In `events.ts`, the `tool-invoked`/`tool-result` observation types are emitted as `message:new`. Add a parallel `tool:activity` emission, or update the graph's `message:new` handler to detect `source === 'tool-activity'` and pulse the agent node.

   Recommended approach (in events.ts, inside the `tool-invoked`/`tool-result` case):
   ```ts
   // Existing message:new emission stays for the message log
   writer.write('message:new', { ... });
   // Also emit tool:activity for constellation
   writer.write('tool:activity', {
     agentId: entry.agentId,
     toolName: entry.summary,
     timestamp: entry.timestamp,
   });
   ```

2. **M2 -- Fetch initial agent health on mount.**
   In ConstellationGraph, add a `useEffect` that calls `GET /api/agents` on mount and sets each node's initial status from the response.

   ```ts
   useEffect(() => {
     fetch('/prism-api/api/agents')
       .then(r => r.json())
       .then(envelope => {
         if (!envelope.ok) return;
         for (const agent of envelope.data.agents) {
           const node = nodesRef.current.find(n => n.agentId === agent.agentId);
           if (node) {
             node.status = agent.status;
             node.lastActivity = agent.lastActivity || Date.now();
           }
         }
       })
       .catch(() => {}); // Silently fail -- SSE will correct
   }, []);
   ```

3. **M3 -- Add agentId to vision-capture SSE payload.**
   In `events.ts`, line 53-60, add `agentId: entry.agentId` (or hardcode `'vision'`) to the `vision-capture` case payload.

### Acceptance Criteria
- Tool invocations create visible pulses on agent nodes in the constellation.
- On dashboard load with a degraded agent, the node immediately shows degraded (not healthy).
- Vision captures pulse the vision node.

---

## PACKET 2: Fix Node Count Badge + Remove Demo Particles (L1 + L2)

**Effort**: Tiny (15 minutes)
**Files**: `src/dashboard/views/ConstellationView.tsx`, `src/dashboard/components/ConstellationGraph.tsx`

### Tasks

1. **L1 -- Wire onNodeCountChange.**
   In ConstellationView line 443, add the prop:
   ```tsx
   <ConstellationGraph
     onNodeClick={handleNodeClick}
     onNodeCountChange={setNodeCount}
   />
   ```

2. **L2 -- Gate demo particles behind SSE confirmation.**
   In ConstellationGraph, move the demo particle firing into the `connected` SSE event handler instead of firing unconditionally on mount. Or remove entirely and let real events provide the visual activity.

### Acceptance Criteria
- Node count badge updates when external sessions register.
- No fake particles fire when backend is offline.

---

## PACKET 3: Consolidate SSE Connections (L3)

**Effort**: Medium (1-2 hours)
**Files**: `src/dashboard/views/ConstellationView.tsx`, `src/dashboard/components/ConstellationGraph.tsx`

### Tasks

1. Lift the SSE connection to ConstellationView (or a shared context/hook).
2. Pass SSE events to ConstellationGraph via a callback prop or ref-based event dispatcher.
3. Remove the direct `EventSource` instantiation from ConstellationGraph.
4. Ensure the graph still receives all event types it needs (agent:health, message:new, memory:update, tool:activity, session:registered, session:ended, suggestion:new, observation, connected).

### Acceptance Criteria
- Only one SSE connection open when ConstellationView is active.
- All visual behaviors (particles, pulses, health updates, session nodes) still work.
- SSE connection indicator in title bar still works.

---

## PACKET 4: Accessibility (L5 + L6)

**Effort**: Medium (2-3 hours)
**Files**: `src/dashboard/components/ConstellationGraph.tsx`, `src/dashboard/views/ConstellationView.tsx`

### Tasks

1. **Canvas ARIA.** Add `role="img"`, `aria-label="Agent constellation graph showing {n} nodes"`, `tabIndex={0}` to the canvas element.
2. **Keyboard navigation.** Add `onKeyDown` handler: Tab/Arrow keys to cycle through nodes, Enter/Space to select, Escape to deselect.
3. **Reduced motion.** Check `window.matchMedia('(prefers-reduced-motion: reduce)')`. When active: disable particle animations, glow pulsing, and demo particles. Keep static node rendering. Optionally lower framerate to 10fps or render on-demand only.
4. **Focus ring.** Add visible `:focus-visible` outline to the close button and any other interactive elements.
5. **Screen reader support.** Add a visually hidden `<ul>` below the canvas listing all nodes with their status, updated reactively.

### Acceptance Criteria
- Nodes can be selected via keyboard.
- Screen reader announces node names and statuses.
- Animation stops when prefers-reduced-motion is set.
- Close button has visible focus indicator.

---

## PACKET 5: Code Reorganization (L8 + L9 + L4 + L7 + L10)

**Effort**: Medium (2-3 hours)
**Files**: Multiple new files + refactors

### Tasks

1. **Extract hooks from ConstellationGraph.tsx:**
   - `useConstellationPhysics(nodesRef, edgesRef, sizeRef, dragNodeRef)` -- physics simulation
   - `useConstellationSSE(sseUrl, nodesRef, edgesRef, callbacks)` -- SSE event handling
   - `useCanvasInteraction(canvasRef, nodesRef, callbacks)` -- mouse events + hit testing
   - `drawConstellationFrame(ctx, nodes, edges, hoverNode, size, timestamp)` -- pure rendering function

2. **Extract styles from ConstellationView.tsx:**
   - Move the `styles` object to `src/dashboard/views/constellation-styles.ts` or co-located `.module.css`.

3. **L4 -- Fix canvas background color.** Replace hardcoded `#0d0d12` with imported `colors.bg.dark` or a dedicated constellation background token.

4. **L7 -- Replace window resize listener with ResizeObserver** on `containerRef.current`.

5. **L10 -- Remove dead `observation` event handler** from ConstellationGraph (or document it as intentional future-proofing).

### Acceptance Criteria
- ConstellationGraph.tsx is under 300 lines (delegating to hooks).
- ConstellationView.tsx style definitions are in a separate file.
- Canvas background matches design system.
- Graph resizes correctly when sidebar toggles (not just window resize).
- No dead code.
