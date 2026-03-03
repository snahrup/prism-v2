import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  ConstellationGraph,
  AGENT_COLORS,
  AGENT_LABELS,
  INTERNAL_AGENTS,
} from '../components/ConstellationGraph';
import type { ConstellationNode } from '../components/ConstellationGraph';
import type { AgentId, AgentStatus, ObservationEntry } from '@shared/agent-types';
import { colors, typography, radii, spacing } from '@shared/design-system';

// ── Styles (inline — no external CSS dependency) ─────────────

const styles = {
  container: {
    display: 'flex',
    width: '100%',
    height: '100%',
    fontFamily: typography.fonts.ui,
    color: colors.text.inverse,
    background: colors.bg.dark,
    overflow: 'hidden',
  } as React.CSSProperties,

  graphColumn: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column' as const,
    minWidth: 0,
    height: '100%',
  } as React.CSSProperties,

  titleBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px 20px',
    background: colors.bg.darkSecondary,
    borderBottom: `1px solid ${colors.border.darkSubtle}`,
    flexShrink: 0,
  } as React.CSSProperties,

  titleLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  } as React.CSSProperties,

  title: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.semibold as any,
    color: colors.text.inverse,
    letterSpacing: '-0.02em',
  } as React.CSSProperties,

  badge: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.medium as any,
    padding: '2px 8px',
    borderRadius: radii.full,
    background: `${colors.accent.primary}20`,
    color: colors.accent.primary,
  } as React.CSSProperties,

  connectionDot: {
    width: 7,
    height: 7,
    borderRadius: '50%',
    background: colors.accent.success,
    boxShadow: `0 0 6px ${colors.accent.success}`,
    animation: 'constellationPulse 2s ease-in-out infinite',
  } as React.CSSProperties,

  connectionLabel: {
    fontSize: typography.sizes.xs,
    color: colors.text.tertiary,
  } as React.CSSProperties,

  graphContainer: {
    flex: 1,
    position: 'relative' as const,
    minHeight: 0,
  } as React.CSSProperties,

  legend: {
    position: 'absolute' as const,
    bottom: 12,
    left: 12,
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '10px',
    fontSize: '10px',
    color: colors.text.tertiary,
    background: 'rgba(26, 25, 22, 0.85)',
    backdropFilter: 'blur(8px)',
    padding: '6px 14px',
    borderRadius: radii.sm,
    border: `1px solid ${colors.border.darkSubtle}`,
    zIndex: 10,
  } as React.CSSProperties,

  legendItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  } as React.CSSProperties,

  legendDot: (color: string) => ({
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: color,
    flexShrink: 0,
  } as React.CSSProperties),

  legendSeparator: {
    width: 1,
    height: 14,
    background: colors.border.darkSubtle,
    alignSelf: 'center' as const,
  } as React.CSSProperties,

  // ── Details panel (right sidebar) ──────────────────────────

  detailsPanel: (visible: boolean) => ({
    width: visible ? 320 : 0,
    overflow: 'hidden',
    transition: 'width 350ms cubic-bezier(0.2, 0, 0, 1)',
    background: colors.bg.darkSecondary,
    borderLeft: visible ? `1px solid ${colors.border.darkSubtle}` : 'none',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column' as const,
    height: '100%',
  } as React.CSSProperties),

  detailsInner: {
    width: 320,
    padding: '16px',
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '16px',
    height: '100%',
    overflow: 'hidden',
  } as React.CSSProperties,

  detailsHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  } as React.CSSProperties,

  detailsTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.semibold as any,
    color: colors.text.inverse,
  } as React.CSSProperties,

  closeButton: {
    background: 'none',
    border: 'none',
    color: colors.text.tertiary,
    cursor: 'pointer',
    fontSize: '18px',
    padding: '4px 8px',
    borderRadius: radii.sm,
    lineHeight: 1,
    transition: 'color 200ms, background 200ms',
  } as React.CSSProperties,

  nodeAvatar: (color: string) => ({
    width: 56,
    height: 56,
    borderRadius: '50%',
    background: colors.bg.darkTertiary,
    border: `2.5px solid ${color}`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '20px',
    fontWeight: typography.weights.bold as any,
    color,
    boxShadow: `0 0 16px ${color}30`,
    margin: '0 auto',
  } as React.CSSProperties),

  nodeLabel: {
    textAlign: 'center' as const,
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.semibold as any,
    color: colors.text.inverse,
    marginTop: '8px',
  } as React.CSSProperties,

  nodeProject: {
    textAlign: 'center' as const,
    fontSize: typography.sizes.xs,
    color: colors.text.tertiary,
    marginTop: '2px',
  } as React.CSSProperties,

  statusRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    marginTop: '8px',
  } as React.CSSProperties,

  statusBadge: (status: string) => {
    let bg: string;
    let fg: string;
    switch (status) {
      case 'healthy':
      case 'active':
        bg = `${colors.accent.success}20`;
        fg = colors.accent.success;
        break;
      case 'starting':
      case 'idle':
        bg = `${colors.accent.warning}20`;
        fg = colors.accent.warning;
        break;
      case 'degraded':
        bg = `${colors.accent.warning}20`;
        fg = colors.accent.warning;
        break;
      case 'unhealthy':
      case 'stopped':
      case 'ended':
        bg = `${colors.accent.error}20`;
        fg = colors.accent.error;
        break;
      case 'hub':
        bg = `${colors.accent.primary}20`;
        fg = colors.accent.primary;
        break;
      default:
        bg = `${colors.text.tertiary}20`;
        fg = colors.text.tertiary;
    }
    return {
      fontSize: typography.sizes.xs,
      fontWeight: typography.weights.medium as any,
      textTransform: 'uppercase' as const,
      letterSpacing: '0.06em',
      padding: '3px 10px',
      borderRadius: radii.full,
      background: bg,
      color: fg,
    } as React.CSSProperties;
  },

  sectionLabel: {
    fontSize: '10px',
    fontWeight: typography.weights.semibold as any,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.06em',
    color: colors.text.tertiary,
    marginBottom: '6px',
  } as React.CSSProperties,

  observationList: {
    flex: 1,
    overflow: 'auto',
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '4px',
    minHeight: 0,
  } as React.CSSProperties,

  observationItem: {
    padding: '8px 10px',
    borderRadius: radii.sm,
    background: colors.bg.darkTertiary,
    fontSize: typography.sizes.xs,
    color: colors.text.secondary,
    lineHeight: '1.5',
    border: `1px solid ${colors.border.darkSubtle}`,
  } as React.CSSProperties,

  observationTime: {
    fontSize: '10px',
    color: colors.text.tertiary,
    fontFamily: typography.fonts.mono,
  } as React.CSSProperties,

  observationType: (type: string) => {
    let bg: string;
    let fg: string;
    switch (type) {
      case 'block-modified': bg = `${colors.agents.memory}20`; fg = colors.agents.memory; break;
      case 'agent-message': bg = `${colors.agents.chat}20`; fg = colors.agents.chat; break;
      case 'tool-invoked': case 'tool-result': bg = `${colors.agents.task}20`; fg = colors.agents.task; break;
      case 'failure': bg = `${colors.accent.error}20`; fg = colors.accent.error; break;
      case 'recovery': bg = `${colors.accent.success}20`; fg = colors.accent.success; break;
      case 'vision-capture': bg = `${colors.agents.vision}20`; fg = colors.agents.vision; break;
      default: bg = `${colors.text.tertiary}20`; fg = colors.text.tertiary;
    }
    return {
      fontSize: '9px',
      fontWeight: typography.weights.semibold as any,
      textTransform: 'uppercase' as const,
      letterSpacing: '0.04em',
      padding: '1px 5px',
      borderRadius: '3px',
      background: bg,
      color: fg,
      display: 'inline-block',
      marginBottom: '3px',
    } as React.CSSProperties;
  },

  metricRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 0',
    borderBottom: `1px solid ${colors.border.darkSubtle}`,
    fontSize: typography.sizes.sm,
  } as React.CSSProperties,

  metricLabel: {
    color: colors.text.tertiary,
    fontSize: typography.sizes.xs,
  } as React.CSSProperties,

  metricValue: {
    color: colors.text.inverse,
    fontWeight: typography.weights.medium as any,
    fontFamily: typography.fonts.mono,
    fontSize: typography.sizes.xs,
  } as React.CSSProperties,

  emptyState: {
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    color: colors.text.tertiary,
    textAlign: 'center' as const,
    gap: '8px',
    padding: '24px',
  } as React.CSSProperties,
} as const;

// ── Helper ───────────────────────────────────────────────────

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

// ── Component ────────────────────────────────────────────────

export const ConstellationView: React.FC = () => {
  const [selectedNode, setSelectedNode] = useState<ConstellationNode | null>(null);
  const [recentObservations, setRecentObservations] = useState<ObservationEntry[]>([]);
  const [nodeCount, setNodeCount] = useState(7); // hub + 6 agents
  const [sseConnected, setSseConnected] = useState(false);
  const observationsRef = useRef<ObservationEntry[]>([]);

  // Track SSE connection state
  useEffect(() => {
    const es = new EventSource('http://localhost:3788/api/stream/events');

    es.addEventListener('connected', () => {
      setSseConnected(true);
    });

    es.onerror = () => {
      setSseConnected(false);
    };

    // Collect observations for the details panel
    const handleEvent = (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        const payload = data.data ?? data;
        if (payload.agentId && payload.observationId) {
          const entry: ObservationEntry = {
            id: payload.observationId,
            timestamp: data.timestamp || Date.now(),
            agentId: payload.agentId,
            type: payload.type || 'agent-decision',
            summary: payload.summary || '',
            detail: payload.detail || '',
            reasoning: payload.reasoning,
          };

          observationsRef.current = [entry, ...observationsRef.current].slice(0, 100);
          setRecentObservations([...observationsRef.current]);
        }
      } catch { /* ignore */ }
    };

    // Listen to all event types that carry observation data
    ['memory:update', 'agent:health', 'suggestion:new', 'tool:activity', 'observation'].forEach(type => {
      es.addEventListener(type, handleEvent);
    });

    es.addEventListener('session:registered', () => {
      setNodeCount(prev => prev + 1);
    });

    return () => {
      es.close();
    };
  }, []);

  // Handle node click
  const handleNodeClick = useCallback((node: ConstellationNode) => {
    setSelectedNode(prev => prev?.id === node.id ? null : node);
  }, []);

  // Filter observations for selected node
  const selectedObservations = selectedNode?.agentId
    ? recentObservations.filter(o => o.agentId === selectedNode.agentId).slice(0, 20)
    : recentObservations.slice(0, 20);

  return (
    <div style={styles.container}>
      {/* Pulse animation keyframes */}
      <style>{`
        @keyframes constellationPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>

      {/* Main graph column */}
      <div style={styles.graphColumn}>
        {/* Title bar */}
        <div style={styles.titleBar}>
          <div style={styles.titleLeft}>
            <span style={styles.title}>Constellation</span>
            <span style={styles.badge}>{nodeCount} nodes</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={styles.connectionDot} />
            <span style={styles.connectionLabel}>
              {sseConnected ? 'Live' : 'Connecting...'}
            </span>
          </div>
        </div>

        {/* Graph */}
        <div style={styles.graphContainer}>
          <ConstellationGraph
            onNodeClick={handleNodeClick}
          />

          {/* Legend overlay */}
          <div style={styles.legend}>
            {/* Internal agents */}
            {INTERNAL_AGENTS.map(agentId => (
              <div key={agentId} style={styles.legendItem}>
                <div style={styles.legendDot(AGENT_COLORS[agentId])} />
                <span>{AGENT_LABELS[agentId]}</span>
              </div>
            ))}

            <div style={styles.legendSeparator} />

            {/* Node types */}
            <div style={styles.legendItem}>
              <div style={{
                ...styles.legendDot(colors.accent.primary),
                width: 10,
                height: 10,
              }} />
              <span>Hub</span>
            </div>
            <div style={styles.legendItem}>
              <div style={{
                ...styles.legendDot(colors.text.tertiary),
                borderRadius: '50%',
                border: `1.5px solid ${colors.text.tertiary}`,
                background: 'transparent',
                width: 7,
                height: 7,
              }} />
              <span>External</span>
            </div>

            <div style={styles.legendSeparator} />

            {/* Status */}
            <div style={styles.legendItem}>
              <div style={styles.legendDot(colors.accent.success)} />
              <span>Healthy</span>
            </div>
            <div style={styles.legendItem}>
              <div style={styles.legendDot(colors.accent.warning)} />
              <span>Degraded</span>
            </div>
            <div style={styles.legendItem}>
              <div style={styles.legendDot(colors.accent.error)} />
              <span>Unhealthy</span>
            </div>
          </div>
        </div>
      </div>

      {/* Details panel (right sidebar) */}
      <div style={styles.detailsPanel(selectedNode !== null)}>
        {selectedNode && (
          <div style={styles.detailsInner}>
            {/* Header */}
            <div style={styles.detailsHeader}>
              <span style={styles.detailsTitle}>Node Details</span>
              <button
                style={styles.closeButton}
                onClick={() => setSelectedNode(null)}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = colors.bg.darkTertiary;
                  e.currentTarget.style.color = colors.text.inverse;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent';
                  e.currentTarget.style.color = colors.text.tertiary;
                }}
              >
                x
              </button>
            </div>

            {/* Node avatar */}
            <div style={styles.nodeAvatar(selectedNode.color)}>
              {selectedNode.initials}
            </div>
            <div style={styles.nodeLabel}>{selectedNode.label}</div>
            {selectedNode.projectName && (
              <div style={styles.nodeProject}>{selectedNode.projectName}</div>
            )}

            {/* Status */}
            <div style={styles.statusRow}>
              <span style={styles.statusBadge(selectedNode.status)}>
                {selectedNode.status}
              </span>
              <span style={{
                fontSize: typography.sizes.xs,
                color: colors.text.tertiary,
              }}>
                {selectedNode.kind === 'hub' ? 'Central Hub' :
                  selectedNode.kind === 'internal-agent' ? 'Internal Agent' :
                    'External Session'}
              </span>
            </div>

            {/* Metrics */}
            <div>
              <div style={styles.sectionLabel}>Metrics</div>
              <div style={styles.metricRow}>
                <span style={styles.metricLabel}>Kind</span>
                <span style={styles.metricValue}>{selectedNode.kind}</span>
              </div>
              {selectedNode.agentId && (
                <div style={styles.metricRow}>
                  <span style={styles.metricLabel}>Agent ID</span>
                  <span style={styles.metricValue}>{selectedNode.agentId}</span>
                </div>
              )}
              <div style={styles.metricRow}>
                <span style={styles.metricLabel}>Position</span>
                <span style={styles.metricValue}>
                  ({Math.round(selectedNode.x)}, {Math.round(selectedNode.y)})
                </span>
              </div>
              <div style={styles.metricRow}>
                <span style={styles.metricLabel}>Radius</span>
                <span style={styles.metricValue}>{selectedNode.radius}px</span>
              </div>
              <div style={styles.metricRow}>
                <span style={styles.metricLabel}>Last Activity</span>
                <span style={styles.metricValue}>
                  {timeAgo(selectedNode.lastActivity)}
                </span>
              </div>
            </div>

            {/* Recent observations */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div style={styles.sectionLabel}>
                Recent Observations
                {selectedNode.agentId && (
                  <span style={{ fontWeight: 400, textTransform: 'none' as const, marginLeft: 4 }}>
                    ({selectedNode.agentId})
                  </span>
                )}
              </div>

              <div style={styles.observationList}>
                {selectedObservations.length === 0 ? (
                  <div style={{
                    padding: '20px 10px',
                    textAlign: 'center',
                    fontSize: typography.sizes.xs,
                    color: colors.text.tertiary,
                  }}>
                    No recent observations for this node.
                    <br />
                    Observations will appear as the agent processes data.
                  </div>
                ) : (
                  selectedObservations.map(obs => (
                    <div key={obs.id} style={styles.observationItem}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                        <span style={styles.observationType(obs.type)}>
                          {obs.type}
                        </span>
                        <span style={styles.observationTime}>
                          {timeAgo(obs.timestamp)}
                        </span>
                      </div>
                      <div>{obs.summary}</div>
                      {obs.reasoning && (
                        <div style={{ marginTop: 4, fontStyle: 'italic', opacity: 0.7, fontSize: '10px' }}>
                          {obs.reasoning}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Empty state when no node selected but panel would be visible */}
        {!selectedNode && (
          <div style={{ ...styles.detailsInner, ...styles.emptyState }}>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              border: `2px dashed ${colors.border.darkDefault}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: colors.text.tertiary,
              fontSize: '16px',
            }}>
              ?
            </div>
            <div style={{ fontSize: typography.sizes.sm, fontWeight: typography.weights.medium as any }}>
              Click a node to inspect
            </div>
            <div style={{ fontSize: typography.sizes.xs, maxWidth: 200 }}>
              View agent health, recent observations, and connection details
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ConstellationView;
