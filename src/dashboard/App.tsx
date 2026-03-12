import React, { useState, useEffect, useCallback } from 'react';
import { createReconnectingSSE, type SSEEvent } from './lib/sse-client';
import { api } from './lib/api-client';

import { AgentMonitor } from './views/AgentMonitor';
import { MemoryExplorer } from './views/MemoryExplorer';
import { ObservationViewer } from './views/ObservationViewer';
import { BlockInspector } from './views/BlockInspector';
import { MessageLog } from './views/MessageLog';
import { SessionArchive } from './views/SessionArchive';
import { ToolRegistry } from './views/ToolRegistry';
import { AppConfig } from './views/AppConfig';
import { KnowledgeGraph } from './views/KnowledgeGraph';

// ── Navigation items ────────────────────────────────────────────

type ViewId = 'agents' | 'observations' | 'blocks' | 'memory' | 'messages' | 'sessions' | 'tools' | 'config' | 'knowledge';

interface NavItem {
  id: ViewId;
  label: string;
  icon: string;  // Simple emoji icons — lightweight, no dependency
}

const NAV_ITEMS: NavItem[] = [
  { id: 'agents',       label: 'Agent Monitor',  icon: '\u25CF' },    // filled circle
  { id: 'observations', label: 'Observations',   icon: '\u25C9' },    // fisheye
  { id: 'blocks',       label: 'Block Inspector', icon: '\u2588' },   // full block
  { id: 'memory',       label: 'Memory Explorer', icon: '\u29BE' },   // circled white bullet
  { id: 'messages',     label: 'Message Log',    icon: '\u2709' },    // envelope
  { id: 'sessions',     label: 'Sessions',       icon: '\u2630' },    // trigram
  { id: 'tools',        label: 'Tool Registry',  icon: '\u2699' },    // gear
  { id: 'config',       label: 'Config',         icon: '\u2638' },    // wheel of dharma
  { id: 'knowledge',    label: 'Knowledge Graph', icon: '\u2726' },    // four-pointed star
];

// ── App Component ───────────────────────────────────────────────

export function App() {
  const [activeView, setActiveView] = useState<ViewId>('agents');
  const [sseConnected, setSSEConnected] = useState(false);
  const [sseEvents, setSSEEvents] = useState<SSEEvent[]>([]);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [uptime, setUptime] = useState<number>(0);

  // Buffer SSE events for child components
  const handleSSEEvent = useCallback((event: SSEEvent) => {
    setSSEEvents(prev => {
      const next = [event, ...prev];
      // Keep last 500 events in memory
      return next.length > 500 ? next.slice(0, 500) : next;
    });
  }, []);

  // SSE connection lifecycle
  useEffect(() => {
    const sse = createReconnectingSSE(handleSSEEvent, setSSEConnected);
    sse.start();
    return () => sse.stop();
  }, [handleSSEEvent]);

  // Health check on mount + periodic
  useEffect(() => {
    const check = async () => {
      try {
        const h = await api.health.check();
        setApiHealthy(h.ok);
        setUptime(h.uptime);
      } catch {
        setApiHealthy(false);
      }
    };
    check();
    const interval = setInterval(check, 15_000);
    return () => clearInterval(interval);
  }, []);

  // Filter SSE events by type for child views
  const eventsByType = useCallback((type: string) => {
    return sseEvents.filter(e => e.type === type);
  }, [sseEvents]);

  return (
    <div style={{ display: 'flex', height: '100vh', background: 'var(--bg-primary)' }}>

      {/* ── Sidebar ──────────────────────────────────────────── */}
      <nav className="prism-sidebar" style={{ flexShrink: 0 }}>
        {/* Brand */}
        <div style={{
          padding: '0 0.875rem 1.5rem',
          borderBottom: '1px solid var(--border-subtle)',
          marginBottom: '0.75rem',
        }}>
          <div className="ui-text" style={{
            fontSize: '1.375rem',
            fontWeight: 700,
            color: 'var(--text-primary)',
            letterSpacing: '-0.02em',
          }}>
            Prism
          </div>
          <div className="mono-text" style={{
            fontSize: '0.75rem',
            color: 'var(--text-tertiary)',
            marginTop: '0.25rem',
          }}>
            Dashboard v2
          </div>
        </div>

        {/* Nav Items */}
        {NAV_ITEMS.map(item => (
          <button
            key={item.id}
            className={`prism-sidebar-item ${activeView === item.id ? 'active' : ''}`}
            onClick={() => setActiveView(item.id)}
          >
            <span style={{ fontSize: '1rem', width: '1.25rem', textAlign: 'center', flexShrink: 0 }}>
              {item.icon}
            </span>
            <span>{item.label}</span>
          </button>
        ))}

        {/* Status footer */}
        <div style={{ marginTop: 'auto', padding: '0.75rem 0.875rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <span
              className={`agent-dot ${sseConnected ? 'healthy active' : 'unhealthy'}`}
            />
            <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              SSE {sseConnected ? 'connected' : 'disconnected'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span
              className={`agent-dot ${apiHealthy === true ? 'healthy' : apiHealthy === false ? 'unhealthy' : 'stopped'}`}
            />
            <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              API {apiHealthy === true ? `up (${formatUptime(uptime)})` : apiHealthy === false ? 'down' : 'checking...'}
            </span>
          </div>
        </div>
      </nav>

      {/* ── Main Content ─────────────────────────────────────── */}
      <main
        className="prism-grid-bg"
        style={{
          flex: 1,
          overflow: 'auto',
          padding: '2rem',
        }}
      >
        {activeView === 'agents'       && <AgentMonitor sseEvents={eventsByType('agent:health')} />}
        {activeView === 'observations' && <ObservationViewer sseEvents={sseEvents} />}
        {activeView === 'blocks'       && <BlockInspector sseEvents={eventsByType('memory:update')} />}
        {activeView === 'memory'       && <MemoryExplorer />}
        {activeView === 'messages'     && <MessageLog sseEvents={eventsByType('message:new')} />}
        {activeView === 'sessions'     && <SessionArchive />}
        {activeView === 'tools'        && <ToolRegistry />}
        {activeView === 'config'       && <AppConfig />}
        {activeView === 'knowledge'    && <KnowledgeGraph />}
      </main>
    </div>
  );
}

// ── Helpers ─────────────────────────────────────────────────────

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
}
