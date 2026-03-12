import React, { useRef, useEffect, useCallback } from 'react';
import type { AgentId, AgentStatus } from '@shared/agent-types';
import type { SessionRegistration } from '@shared/message-types';
import { colors } from '@shared/design-system';

// ── Types ────────────────────────────────────────────────────

export type NodeKind = 'hub' | 'internal-agent' | 'external-session';

export interface ConstellationNode {
  id: string;
  kind: NodeKind;
  label: string;
  agentId?: AgentId;
  status: AgentStatus | 'active' | 'idle' | 'ended' | 'hub';
  color: string;
  initials: string;
  projectName?: string;

  // Physics
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  targetX?: number;
  targetY?: number;

  // Visual state
  pulsePhase: number;
  activityGlow: number;
  lastActivity: number;
}

export interface Particle {
  t: number;       // 0..1 position along edge
  speed: number;   // units per frame
  size: number;
}

export interface ConstellationEdge {
  id: string;
  from: string;
  to: string;
  colorRgb: { r: number; g: number; b: number };
  alpha: number;
  createdAt: number;
  particles: Particle[];
  label?: string;
}

export interface ConstellationGraphProps {
  onNodeClick?: (node: ConstellationNode) => void;
  className?: string;
  sseUrl?: string;
  /** Callback when total node count changes */
  onNodeCountChange?: (count: number) => void;
}

// ── Constants ────────────────────────────────────────────────

const AGENT_COLORS: Record<AgentId, string> = {
  chat: colors.agents.chat,           // #C4704B terracotta
  listener: colors.agents.listener,   // #7B8FA1 blue-gray
  memory: colors.agents.memory,       // #8B6B9A purple
  summary: colors.agents.summary,     // #6B8F71 sage
  task: colors.agents.task,           // #C4944B amber
  vision: colors.agents.vision,       // #5B8A8A teal
};

const AGENT_LABELS: Record<AgentId, string> = {
  chat: 'Chat',
  listener: 'Listener',
  memory: 'Memory',
  summary: 'Summary',
  task: 'Task',
  vision: 'Vision',
};

const INTERNAL_AGENTS: AgentId[] = ['chat', 'listener', 'memory', 'vision', 'summary', 'task'];

const HUB_COLOR = colors.accent.primary; // #C4704B terracotta

// Physics
const REPULSION = 6000;
const SPRING_K = 0.004;
const SPRING_LEN = 160;
const DAMPING = 0.90;
const CENTER_GRAVITY = 0.003;
const INNER_RING_RADIUS = 120;
const OUTER_RING_MIN = 200;
const OUTER_RING_MAX = 280;

// Edge type colors (warm palette)
const EDGE_COLORS: Record<string, { r: number; g: number; b: number }> = {
  info:      { r: 123, g: 143, b: 161 },   // warm blue-gray
  alert:     { r: 184, g: 92,  b: 92  },   // muted rose
  discovery: { r: 107, g: 143, b: 113 },   // sage green
  request:   { r: 196, g: 148, b: 75  },   // warm amber
  response:  { r: 196, g: 112, b: 75  },   // terracotta
  activity:  { r: 196, g: 112, b: 75  },   // terracotta
  report:    { r: 139, g: 107, b: 154 },   // purple (memory)
  failure:   { r: 184, g: 92,  b: 92  },   // rose-red
};

// ── Helper: hex to RGB ───────────────────────────────────────

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}

// ── Helper: compute L-shaped orthogonal path ─────────────────

function orthoCorner(x1: number, y1: number, x2: number, y2: number) {
  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  return dx >= dy ? { x: x2, y: y1 } : { x: x1, y: y2 };
}

function drawOrthoPath(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  const c = orthoCorner(x1, y1, x2, y2);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(x2, y2);
}

function orthoInterp(x1: number, y1: number, x2: number, y2: number, t: number) {
  const c = orthoCorner(x1, y1, x2, y2);
  const seg1Len = Math.sqrt((c.x - x1) ** 2 + (c.y - y1) ** 2);
  const seg2Len = Math.sqrt((x2 - c.x) ** 2 + (y2 - c.y) ** 2);
  const totalLen = seg1Len + seg2Len || 1;
  const seg1Frac = seg1Len / totalLen;

  if (t <= seg1Frac) {
    const st = seg1Frac > 0 ? t / seg1Frac : 0;
    return { x: x1 + (c.x - x1) * st, y: y1 + (c.y - y1) * st };
  } else {
    const st = (1 - seg1Frac) > 0 ? (t - seg1Frac) / (1 - seg1Frac) : 1;
    return { x: c.x + (x2 - c.x) * st, y: c.y + (y2 - c.y) * st };
  }
}

// ── Component ────────────────────────────────────────────────

export const ConstellationGraph: React.FC<ConstellationGraphProps> = ({
  onNodeClick,
  className,
  sseUrl = '/prism-api/api/stream/events',
  onNodeCountChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Mutable state (not triggering re-renders — canvas handles its own drawing)
  const nodesRef = useRef<ConstellationNode[]>([]);
  const edgesRef = useRef<ConstellationEdge[]>([]);
  const sizeRef = useRef({ w: 0, h: 0 });
  const dprRef = useRef(1);
  const runningRef = useRef(false);
  const dragNodeRef = useRef<ConstellationNode | null>(null);
  const hoverNodeRef = useRef<ConstellationNode | null>(null);
  const mouseRef = useRef({ x: 0, y: 0 });
  const frameIdRef = useRef(0);
  const lastFrameRef = useRef(0);
  const eventSourceRef = useRef<EventSource | null>(null);
  const onNodeCountChangeRef = useRef(onNodeCountChange);
  onNodeCountChangeRef.current = onNodeCountChange;

  // ── Initialize internal agent nodes in hexagonal ring ──────

  const initializeNodes = useCallback((w: number, h: number) => {
    const cx = w / 2;
    const cy = h / 2;
    const existingIds = new Set(nodesRef.current.map(n => n.id));

    // Hub node
    if (!existingIds.has('__prism__')) {
      nodesRef.current.unshift({
        id: '__prism__',
        kind: 'hub',
        label: 'Prism',
        status: 'hub',
        color: HUB_COLOR,
        initials: 'P',
        x: cx,
        y: cy,
        vx: 0, vy: 0,
        radius: 34,
        pulsePhase: 0,
        activityGlow: 0.3,
        lastActivity: Date.now(),
      });
    }

    // Internal agents — hexagonal arrangement
    INTERNAL_AGENTS.forEach((agentId, i) => {
      const id = `agent:${agentId}`;
      if (existingIds.has(id)) return;

      const angle = (i / INTERNAL_AGENTS.length) * Math.PI * 2 - Math.PI / 2;
      const dist = INNER_RING_RADIUS;

      nodesRef.current.push({
        id,
        kind: 'internal-agent',
        label: AGENT_LABELS[agentId],
        agentId,
        status: 'healthy',
        color: AGENT_COLORS[agentId],
        initials: AGENT_LABELS[agentId].substring(0, 2).toUpperCase(),
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        targetX: cx + Math.cos(angle) * dist,
        targetY: cy + Math.sin(angle) * dist,
        vx: 0, vy: 0,
        radius: 24,
        pulsePhase: Math.random() * Math.PI * 2,
        activityGlow: 0,
        lastActivity: Date.now(),
      });
    });

    onNodeCountChangeRef.current?.(nodesRef.current.length);
  }, []);

  // ── Add external session node ──────────────────────────────

  const addExternalNode = useCallback((session: SessionRegistration) => {
    const existing = nodesRef.current.find(n => n.id === `session:${session.sessionId}`);
    if (existing) {
      existing.status = session.status;
      existing.lastActivity = Date.now();
      existing.activityGlow = 1;
      return;
    }

    const { w, h } = sizeRef.current;
    const cx = w / 2;
    const cy = h / 2;
    const angle = Math.random() * Math.PI * 2;
    const dist = OUTER_RING_MIN + Math.random() * (OUTER_RING_MAX - OUTER_RING_MIN);

    // Generate color from session name
    let hash = 0;
    for (let i = 0; i < session.sessionName.length; i++) {
      hash = ((hash << 5) - hash + session.sessionName.charCodeAt(i)) | 0;
    }
    const hue = Math.abs(hash) % 360;
    // Keep it warm: bias toward amber/terracotta hues
    const warmHue = (hue + 15) % 360; // slight offset
    const saturation = 45 + (Math.abs(hash) % 20);
    const lightness = 50 + (Math.abs(hash) % 15);

    nodesRef.current.push({
      id: `session:${session.sessionId}`,
      kind: 'external-session',
      label: session.sessionName,
      status: session.status,
      color: `hsl(${warmHue}, ${saturation}%, ${lightness}%)`,
      initials: session.sessionName.split('-').map(w => w[0]?.toUpperCase() ?? '').join('').substring(0, 2),
      projectName: session.project,
      x: cx + Math.cos(angle) * dist,
      y: cy + Math.sin(angle) * dist,
      vx: 0, vy: 0,
      radius: session.status === 'active' ? 22 : 18,
      pulsePhase: Math.random() * Math.PI * 2,
      activityGlow: 1,
      lastActivity: Date.now(),
    });

    onNodeCountChangeRef.current?.(nodesRef.current.length);
  }, []);

  // ── Fire a message particle between two nodes ──────────────

  const fireParticle = useCallback((fromId: string, toId: string, type: string) => {
    const colorRgb = EDGE_COLORS[type] || EDGE_COLORS.activity;

    // Check if edge already exists and is recent
    const existingEdge = edgesRef.current.find(
      e => e.from === fromId && e.to === toId && e.alpha > 0.3
    );

    if (existingEdge) {
      // Add another particle to existing edge and refresh it
      existingEdge.createdAt = Date.now();
      existingEdge.alpha = 1;
      existingEdge.particles.push({
        t: 0,
        speed: 0.008 + Math.random() * 0.006,
        size: 2.5 + Math.random() * 1.5,
      });
      return;
    }

    // Create new edge with particles
    const edge: ConstellationEdge = {
      id: `${fromId}->${toId}-${Date.now()}`,
      from: fromId,
      to: toId,
      colorRgb,
      alpha: 1,
      createdAt: Date.now(),
      particles: [
        { t: 0, speed: 0.008 + Math.random() * 0.006, size: 2.5 + Math.random() * 1.5 },
        { t: 0.3, speed: 0.006 + Math.random() * 0.004, size: 2 + Math.random() * 1 },
      ],
    };

    edgesRef.current.push(edge);
  }, []);

  // ── Pulse a node's glow (on block-modified, tool-invoked, etc.) ──

  const pulseNode = useCallback((agentId: AgentId) => {
    const node = nodesRef.current.find(n => n.agentId === agentId);
    if (node) {
      node.activityGlow = 1;
      node.lastActivity = Date.now();
    }
  }, []);

  // ── Flash red on failure ───────────────────────────────────

  const flashFailure = useCallback((agentId: AgentId) => {
    const node = nodesRef.current.find(n => n.agentId === agentId);
    if (node) {
      node.activityGlow = 1.5; // extra bright
      node.status = 'unhealthy';
      node.lastActivity = Date.now();
    }
  }, []);

  // ── Physics simulation ─────────────────────────────────────

  const updatePhysics = useCallback(() => {
    const nodes = nodesRef.current;
    const { w, h } = sizeRef.current;
    const cx = w / 2;
    const cy = h / 2;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      if (a === dragNodeRef.current) continue;

      // Center gravity (stronger for hub)
      const gravMult = a.kind === 'hub' ? 0.08 : CENTER_GRAVITY;
      a.vx += (cx - a.x) * gravMult;
      a.vy += (cy - a.y) * gravMult;

      // Internal agents: spring toward target hex position
      if (a.kind === 'internal-agent' && a.targetX != null && a.targetY != null) {
        const tx = a.targetX;
        const ty = a.targetY;
        a.vx += (tx - a.x) * 0.01;
        a.vy += (ty - a.y) * 0.01;
      }

      // Node-node repulsion
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        let force = REPULSION / (dist * dist);
        force = Math.min(force, 15); // Clamp

        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        if (a !== dragNodeRef.current) { a.vx += fx; a.vy += fy; }
        if (b !== dragNodeRef.current) { b.vx -= fx; b.vy -= fy; }
      }
    }

    // Hub spring: keep all non-hub nodes connected to hub
    const hub = nodes.find(n => n.kind === 'hub');
    if (hub) {
      for (const n of nodes) {
        if (n.kind === 'hub' || n === dragNodeRef.current) continue;
        const isInternal = n.kind === 'internal-agent';
        const springLen = isInternal ? INNER_RING_RADIUS : SPRING_LEN;
        const springK = isInternal ? 0.002 : 0.001;

        const dx = n.x - hub.x;
        const dy = n.y - hub.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const displacement = dist - springLen;

        if (Math.abs(displacement) > 5) {
          const force = springK * displacement;
          n.vx -= (dx / dist) * force;
          n.vy -= (dy / dist) * force;
        }
      }
    }

    // Spring forces for active edges
    for (const edge of edgesRef.current) {
      if (edge.alpha < 0.1) continue;
      const a = nodes.find(n => n.id === edge.from);
      const b = nodes.find(n => n.id === edge.to);
      if (!a || !b) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const displacement = dist - SPRING_LEN;
      const force = SPRING_K * displacement * 0.3;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      if (a !== dragNodeRef.current) { a.vx += fx; a.vy += fy; }
      if (b !== dragNodeRef.current) { b.vx -= fx; b.vy -= fy; }
    }

    // Integrate
    for (const n of nodes) {
      if (n === dragNodeRef.current) continue;
      n.vx *= DAMPING;
      n.vy *= DAMPING;
      n.x += n.vx;
      n.y += n.vy;

      // Bounds
      const pad = n.radius + 20;
      n.x = Math.max(pad, Math.min(w - pad, n.x));
      n.y = Math.max(pad, Math.min(h - pad, n.y));
    }
  }, []);

  // ── Particle system ────────────────────────────────────────

  const updateParticles = useCallback(() => {
    const now = Date.now();
    for (const edge of edgesRef.current) {
      // Fade edges over 10 seconds
      const age = now - edge.createdAt;
      edge.alpha = Math.max(0, 1 - age / 10000);

      // Move particles
      for (const p of edge.particles) {
        p.t += p.speed;
        if (p.t > 1) {
          p.t = edge.alpha > 0.2 ? 0 : 1.1; // respawn or stop
        }
      }
    }

    // Decay node glows
    for (const n of nodesRef.current) {
      n.activityGlow = Math.max(0, n.activityGlow - 0.008);
    }

    // Remove fully faded edges
    edgesRef.current = edgesRef.current.filter(e => e.alpha > 0.01);
  }, []);

  // ── Rendering ──────────────────────────────────────────────

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;
    const now = Date.now();
    const cx = w / 2;
    const cy = h / 2;

    // ── Background ───────────────────────────────────────
    ctx.fillStyle = '#0d0d12';
    ctx.fillRect(0, 0, w, h);

    // Radial vignette with warm amber tint
    const vgr = Math.max(w, h) * 0.7;
    const vignette = ctx.createRadialGradient(cx, cy, vgr * 0.15, cx, cy, vgr);
    vignette.addColorStop(0, 'rgba(40, 30, 18, 0.15)');  // warm amber center
    vignette.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);

    // Subtle engineering grid
    ctx.strokeStyle = 'rgba(196, 112, 75, 0.03)'; // terracotta at 3%
    ctx.lineWidth = 0.5;
    const gridSize = 40;
    for (let x = 0; x < w; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const nodes = nodesRef.current;
    const edges = edgesRef.current;

    // ── Hub connections (dashed L-shaped to all nodes) ────
    const hub = nodes.find(n => n.kind === 'hub');
    if (hub) {
      for (const node of nodes) {
        if (node.kind === 'hub') continue;

        const isActive = node.status === 'active' || node.status === 'healthy' || node.status === 'starting';
        const isInternal = node.kind === 'internal-agent';
        const lineAlpha = isActive ? 0.25 : 0.1;

        // Warm connection colors
        const connR = isInternal ? 196 : (isActive ? 196 : 100);
        const connG = isInternal ? 112 : (isActive ? 112 : 95);
        const connB = isInternal ?  75 : (isActive ?  75 :  85);

        ctx.save();

        if (isActive) {
          ctx.setLineDash([5, 5]);
          ctx.lineDashOffset = -(now / 120) % 10;
        } else {
          ctx.setLineDash([2, 8]);
        }

        // L-shaped connection
        drawOrthoPath(ctx, hub.x, hub.y, node.x, node.y);
        ctx.strokeStyle = `rgba(${connR},${connG},${connB},${lineAlpha})`;
        ctx.lineWidth = isActive ? 1.2 : 0.8;
        ctx.stroke();

        // Glow
        drawOrthoPath(ctx, hub.x, hub.y, node.x, node.y);
        ctx.strokeStyle = `rgba(${connR},${connG},${connB},${lineAlpha * 0.2})`;
        ctx.lineWidth = 5;
        ctx.stroke();

        // Corner dot
        const corner = orthoCorner(hub.x, hub.y, node.x, node.y);
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${connR},${connG},${connB},${lineAlpha * 0.5})`;
        ctx.beginPath();
        ctx.arc(corner.x, corner.y, isActive ? 1.8 : 1.2, 0, Math.PI * 2);
        ctx.fill();

        // Data pulse along path for active internal agents
        if (isActive && isInternal) {
          const pulseSpeed = 3500 + (node.pulsePhase * 500);
          const pulseT = ((now / pulseSpeed) + node.pulsePhase) % 1;
          const pt = orthoInterp(hub.x, hub.y, node.x, node.y, pulseT);

          const pGrad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, 4);
          pGrad.addColorStop(0, `rgba(${connR},${connG},${connB},0.6)`);
          pGrad.addColorStop(1, `rgba(${connR},${connG},${connB},0)`);
          ctx.fillStyle = pGrad;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }
    }

    // ── Message edges with particles ─────────────────────
    for (const edge of edges) {
      if (edge.alpha < 0.01) continue;
      const fromNode = nodes.find(n => n.id === edge.from);
      const toNode = nodes.find(n => n.id === edge.to);
      if (!fromNode || !toNode) continue;

      const c = edge.colorRgb;

      // Edge line (orthogonal L-shaped)
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -(now / 80) % 8;
      drawOrthoPath(ctx, fromNode.x, fromNode.y, toNode.x, toNode.y);
      ctx.strokeStyle = `rgba(${c.r},${c.g},${c.b},${edge.alpha * 0.4})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Glow along edge
      drawOrthoPath(ctx, fromNode.x, fromNode.y, toNode.x, toNode.y);
      ctx.strokeStyle = `rgba(${c.r},${c.g},${c.b},${edge.alpha * 0.1})`;
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.restore();

      // Corner dot
      const corner = orthoCorner(fromNode.x, fromNode.y, toNode.x, toNode.y);
      ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${edge.alpha * 0.3})`;
      ctx.beginPath();
      ctx.arc(corner.x, corner.y, 2, 0, Math.PI * 2);
      ctx.fill();

      // Particles traveling along the L-shaped path
      for (const p of edge.particles) {
        if (p.t > 1 || p.t < 0) continue;
        const pt = orthoInterp(fromNode.x, fromNode.y, toNode.x, toNode.y, p.t);

        // Particle glow
        const pGrad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, p.size * 3);
        pGrad.addColorStop(0, `rgba(${c.r},${c.g},${c.b},${edge.alpha * 0.8})`);
        pGrad.addColorStop(1, `rgba(${c.r},${c.g},${c.b},0)`);
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, p.size * 3, 0, Math.PI * 2);
        ctx.fill();

        // Core
        ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${edge.alpha})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Arrowhead at 70%
      const arrowPt = orthoInterp(fromNode.x, fromNode.y, toNode.x, toNode.y, 0.7);
      const arrowPt2 = orthoInterp(fromNode.x, fromNode.y, toNode.x, toNode.y, 0.72);
      const adx = arrowPt2.x - arrowPt.x;
      const ady = arrowPt2.y - arrowPt.y;
      const aLen = Math.sqrt(adx * adx + ady * ady) || 1;
      const anx = adx / aLen;
      const any_ = ady / aLen;
      const aSize = 5;
      ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${edge.alpha * 0.5})`;
      ctx.beginPath();
      ctx.moveTo(arrowPt.x + anx * aSize, arrowPt.y + any_ * aSize);
      ctx.lineTo(arrowPt.x - anx * 3 - any_ * 3, arrowPt.y - any_ * 3 + anx * 3);
      ctx.lineTo(arrowPt.x - anx * 3 + any_ * 3, arrowPt.y - any_ * 3 - anx * 3);
      ctx.closePath();
      ctx.fill();
    }

    // ── Draw nodes ───────────────────────────────────────
    for (const node of nodes) {
      const isHover = node === hoverNodeRef.current;
      const isHub = node.kind === 'hub';
      const isUnhealthy = node.status === 'unhealthy' || node.status === 'degraded';

      // Activity glow (outer ring)
      if (node.activityGlow > 0 || node.status === 'healthy' || node.status === 'active' || isHub) {
        const basePulse = 0.2 + 0.1 * Math.sin(now / 900 + node.pulsePhase);
        const glowAlpha = isHub ? basePulse * 0.8 : (
          node.activityGlow > 0 ? node.activityGlow * 0.4 : basePulse * 0.3
        );
        const glowRadius = node.radius + 10 + (node.activityGlow * 12);

        const nodeRgb = isUnhealthy
          ? { r: 184, g: 92, b: 92 }
          : hexToRgb(node.color.startsWith('#') ? node.color : '#C4704B');

        const gGrad = ctx.createRadialGradient(node.x, node.y, node.radius, node.x, node.y, glowRadius);
        gGrad.addColorStop(0, `rgba(${nodeRgb.r},${nodeRgb.g},${nodeRgb.b},${Math.min(glowAlpha, 0.6)})`);
        gGrad.addColorStop(1, `rgba(${nodeRgb.r},${nodeRgb.g},${nodeRgb.b},0)`);
        ctx.fillStyle = gGrad;
        ctx.beginPath();
        ctx.arc(node.x, node.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Node body — dark circle with colored border
      ctx.fillStyle = isHover ? 'rgba(52, 48, 42, 1)' : 'rgba(30, 28, 24, 0.95)';
      ctx.strokeStyle = isUnhealthy ? colors.accent.error : node.color;
      ctx.lineWidth = isHub ? 2.5 : 2;
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Status indicator dot (top-right)
      if (!isHub) {
        let statusColor: string;
        switch (node.status) {
          case 'healthy':
          case 'active':
            statusColor = colors.accent.success;
            break;
          case 'starting':
          case 'idle':
            statusColor = colors.accent.warning;
            break;
          case 'degraded':
            statusColor = colors.accent.warning;
            break;
          case 'unhealthy':
          case 'stopped':
          case 'ended':
            statusColor = colors.accent.error;
            break;
          default:
            statusColor = colors.text.tertiary;
        }

        const sx = node.x + node.radius * 0.65;
        const sy = node.y - node.radius * 0.65;
        ctx.fillStyle = statusColor;
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1E1C18';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Initials
      const rgb = isUnhealthy
        ? hexToRgb(colors.accent.error)
        : hexToRgb(node.color.startsWith('#') ? node.color : '#C4704B');
      ctx.fillStyle = isHub
        ? `rgba(${rgb.r},${rgb.g},${rgb.b},0.95)`
        : `rgba(${rgb.r},${rgb.g},${rgb.b},0.85)`;
      ctx.font = `${isHub ? 'bold 18px' : 'bold 12px'} 'Inter', 'SF Pro Display', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(node.initials, node.x, node.y);

      // Label below
      ctx.fillStyle = isHover ? '#F5F3F0' : '#9C958E';
      ctx.font = `${isHover ? '600' : '500'} 11px 'Inter', system-ui, sans-serif`;
      ctx.fillText(node.label, node.x, node.y + node.radius + 14);

      // Project name (external sessions only)
      if (node.kind === 'external-session' && node.projectName) {
        ctx.fillStyle = '#6B6560';
        ctx.font = "400 9px 'Inter', system-ui, sans-serif";
        ctx.fillText(node.projectName, node.x, node.y + node.radius + 26);
      }

      // Agent type icon (for internal agents)
      if (node.kind === 'internal-agent' && node.agentId) {
        const iconY = node.y + node.radius + (node.projectName ? 38 : 26);
        ctx.fillStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},0.3)`;
        ctx.font = "400 8px 'Inter', system-ui, sans-serif";
        ctx.fillText(node.agentId, node.x, iconY);
      }

      // Unhealthy ripple effect
      if (isUnhealthy) {
        const ripplePhase = ((now / 600) % 1);
        const rippleRadius = node.radius + 8 + ripplePhase * 18;
        const rippleAlpha = (1 - ripplePhase) * 0.3;
        const errRgb = hexToRgb(colors.accent.error);
        ctx.strokeStyle = `rgba(${errRgb.r},${errRgb.g},${errRgb.b},${rippleAlpha})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(node.x, node.y, rippleRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, []);

  // ── Animation loop ─────────────────────────────────────────

  const loop = useCallback(() => {
    if (!runningRef.current) return;

    const now = performance.now();
    const delta = now - lastFrameRef.current;

    // Throttle to ~30fps
    if (delta < 33) {
      frameIdRef.current = requestAnimationFrame(loop);
      return;
    }

    // Skip rendering when tab not visible
    if (document.hidden) {
      frameIdRef.current = requestAnimationFrame(loop);
      return;
    }

    lastFrameRef.current = now;

    updatePhysics();
    updateParticles();
    draw();

    frameIdRef.current = requestAnimationFrame(loop);
  }, [updatePhysics, updateParticles, draw]);

  // ── Canvas resize ──────────────────────────────────────────

  const resizeCanvas = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth;
    const h = container.clientHeight;

    dprRef.current = dpr;
    sizeRef.current = { w, h };

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';

    const ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Recalculate target positions for internal agents
    const cx = w / 2;
    const cy = h / 2;
    INTERNAL_AGENTS.forEach((agentId, i) => {
      const node = nodesRef.current.find(n => n.agentId === agentId);
      if (node) {
        const angle = (i / INTERNAL_AGENTS.length) * Math.PI * 2 - Math.PI / 2;
        node.targetX = cx + Math.cos(angle) * INNER_RING_RADIUS;
        node.targetY = cy + Math.sin(angle) * INNER_RING_RADIUS;
      }
    });

    // Move hub to center
    const hubNode = nodesRef.current.find(n => n.kind === 'hub');
    if (hubNode) {
      hubNode.x = cx;
      hubNode.y = cy;
    }
  }, []);

  // ── Mouse interaction ──────────────────────────────────────

  const findNodeAt = useCallback((x: number, y: number): ConstellationNode | null => {
    for (let i = nodesRef.current.length - 1; i >= 0; i--) {
      const n = nodesRef.current[i];
      const dx = x - n.x;
      const dy = y - n.y;
      if (dx * dx + dy * dy <= (n.radius + 5) * (n.radius + 5)) return n;
    }
    return null;
  }, []);

  const canvasToLocal = useCallback((e: React.MouseEvent): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    const pos = canvasToLocal(e);
    mouseRef.current = pos;

    if (dragNodeRef.current) {
      dragNodeRef.current.x = pos.x;
      dragNodeRef.current.y = pos.y;
      dragNodeRef.current.vx = 0;
      dragNodeRef.current.vy = 0;
    }

    hoverNodeRef.current = findNodeAt(pos.x, pos.y);
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.style.cursor = hoverNodeRef.current ? 'grab' : 'default';
    }
  }, [canvasToLocal, findNodeAt]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    const pos = canvasToLocal(e);
    const node = findNodeAt(pos.x, pos.y);
    if (node && node.kind !== 'hub') {
      dragNodeRef.current = node;
      const canvas = canvasRef.current;
      if (canvas) canvas.style.cursor = 'grabbing';
    }
  }, [canvasToLocal, findNodeAt]);

  const handleMouseUp = useCallback(() => {
    dragNodeRef.current = null;
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.style.cursor = hoverNodeRef.current ? 'grab' : 'default';
    }
  }, []);

  const handleClick = useCallback((e: React.MouseEvent) => {
    const pos = canvasToLocal(e);
    const node = findNodeAt(pos.x, pos.y);
    if (node && onNodeClick) {
      onNodeClick(node);
    }
  }, [canvasToLocal, findNodeAt, onNodeClick]);

  // ── SSE subscription with reconnection ─────────────────────

  useEffect(() => {
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let backoff = 1000;
    let stopped = false;

    function connect() {
      if (stopped) return;

      const es = new EventSource(sseUrl);
      eventSourceRef.current = es;

      // agent-message / message:new
      es.addEventListener('message:new', (e) => {
        try {
          const data = JSON.parse(e.data);
          const payload = data.data ?? data;
          const fromAgent = payload.fromAgent as AgentId;
          const toAgent = payload.toAgent as AgentId | null;

          if (fromAgent && toAgent) {
            const fromId = `agent:${fromAgent}`;
            const toId = `agent:${toAgent}`;
            fireParticle(fromId, toId, payload.type || 'report');
            pulseNode(fromAgent);
            pulseNode(toAgent);
          } else if (fromAgent) {
            // Broadcast message — fire to hub
            fireParticle(`agent:${fromAgent}`, '__prism__', payload.type || 'report');
            pulseNode(fromAgent);
          }
        } catch { /* ignore parse errors */ }
      });

      // block-modified / memory:update
      es.addEventListener('memory:update', (e) => {
        try {
          const data = JSON.parse(e.data);
          const payload = data.data ?? data;
          const agentId = payload.agentId as AgentId;
          if (agentId) {
            pulseNode(agentId);
            fireParticle(`agent:${agentId}`, '__prism__', 'info');
          }
        } catch { /* ignore */ }
      });

      // tool-invoked / tool:activity
      es.addEventListener('tool:activity', (e) => {
        try {
          const data = JSON.parse(e.data);
          const agentId = data.agentId as AgentId;
          if (agentId) {
            pulseNode(agentId);
          }
        } catch { /* ignore */ }
      });

      // agent:health
      es.addEventListener('agent:health', (e) => {
        try {
          const data = JSON.parse(e.data);
          const payload = data.data ?? data;
          const agentId = payload.agentId as AgentId;
          if (!agentId) return;

          const node = nodesRef.current.find(n => n.agentId === agentId);
          if (node) {
            if (payload.type === 'failure') {
              flashFailure(agentId);
            } else if (payload.to) {
              node.status = payload.to;
            }
          }
        } catch { /* ignore */ }
      });

      // session:registered
      es.addEventListener('session:registered', (e) => {
        try {
          const data = JSON.parse(e.data);
          const payload = data.data ?? data;
          addExternalNode(payload as SessionRegistration);
        } catch { /* ignore */ }
      });

      // session:ended
      es.addEventListener('session:ended', (e) => {
        try {
          const data = JSON.parse(e.data);
          const payload = data.data ?? data;
          const sessionId = payload.sessionId;
          const node = nodesRef.current.find(n => n.id === `session:${sessionId}`);
          if (node) {
            node.status = 'ended';
            node.activityGlow = 0;
          }
        } catch { /* ignore */ }
      });

      // suggestion:new
      es.addEventListener('suggestion:new', (e) => {
        try {
          const data = JSON.parse(e.data);
          const payload = data.data ?? data;
          const agentId = payload.agentId as AgentId;
          if (agentId) {
            pulseNode(agentId);
            fireParticle(`agent:${agentId}`, '__prism__', 'discovery');
          }
        } catch { /* ignore */ }
      });

      // Generic observation
      es.addEventListener('observation', (e) => {
        try {
          const data = JSON.parse(e.data);
          const agentId = data.agentId as AgentId;
          if (agentId) {
            pulseNode(agentId);
          }
        } catch { /* ignore */ }
      });

      // Connected confirmation
      es.addEventListener('connected', () => {
        backoff = 1000; // reset backoff on successful connection
        // Connection established — visual feedback via hub pulse
        const hub = nodesRef.current.find(n => n.kind === 'hub');
        if (hub) hub.activityGlow = 1;
      });

      es.onerror = () => {
        // Connection lost — will reconnect with backoff
        es.close();
        eventSourceRef.current = null;
        // Reconnect with exponential backoff
        if (!stopped) {
          reconnectTimer = setTimeout(() => {
            backoff = Math.min(backoff * 2, 30_000);
            connect();
          }, backoff);
        }
      };
    }

    connect();

    return () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [sseUrl, fireParticle, pulseNode, flashFailure, addExternalNode]);

  // ── Setup and teardown ─────────────────────────────────────

  useEffect(() => {
    resizeCanvas();
    initializeNodes(sizeRef.current.w, sizeRef.current.h);

    runningRef.current = true;
    lastFrameRef.current = performance.now();
    frameIdRef.current = requestAnimationFrame(loop);

    const handleResize = () => resizeCanvas();
    window.addEventListener('resize', handleResize);

    // Initial demo: fire a few particles to show life
    const demoTimers: ReturnType<typeof setTimeout>[] = [];
    demoTimers.push(setTimeout(() => {
      if (nodesRef.current.length >= 3) {
        fireParticle('agent:listener', '__prism__', 'info');
        demoTimers.push(setTimeout(() => fireParticle('__prism__', 'agent:chat', 'response'), 400));
        demoTimers.push(setTimeout(() => fireParticle('agent:memory', 'agent:chat', 'report'), 800));
        demoTimers.push(setTimeout(() => fireParticle('agent:vision', '__prism__', 'discovery'), 1200));
      }
    }, 500));

    return () => {
      runningRef.current = false;
      cancelAnimationFrame(frameIdRef.current);
      window.removeEventListener('resize', handleResize);
      demoTimers.forEach(t => clearTimeout(t));
    };
  }, [resizeCanvas, initializeNodes, loop, fireParticle]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', borderRadius: '10px' }}
    >
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={handleClick}
        style={{ display: 'block', width: '100%', height: '100%' }}
      />
    </div>
  );
};

// Re-export for the view
export type { AgentId, AgentStatus };
export { AGENT_COLORS, AGENT_LABELS, INTERNAL_AGENTS };
