/**
 * AppSidebar — Claude Cowork-styled sidebar navigation.
 * Collapsible: expanded shows icons + labels, collapsed shows icons only centered.
 * Uses Lucide SVG icons for clean monochrome look.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { usePrismState } from '../contexts/PrismContext';
import type { AppView } from '@shared/types';
import {
  Mic, Users, Sparkles, Brain, Zap, BarChart3, Eye,
  LayoutList, Timer, Calendar, Mail, FileText, MessageSquare,
  FileDigit, Settings, ChevronLeft, ChevronRight, Terminal,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const COLLAPSE_BREAKPOINT = 700;
const RESIZE_DEBOUNCE_MS = 150;

interface NavItem {
  view: AppView;
  label: string;
  Icon: LucideIcon;
}

const navSections: { label: string; items: NavItem[] }[] = [
  {
    label: 'Overview',
    items: [
      { view: 'listening', Icon: Mic, label: 'Listening' },
      { view: 'meeting', Icon: Users, label: 'Meeting' },
    ],
  },
  {
    label: 'Prism',
    items: [
      { view: 'cortex', Icon: Sparkles, label: 'Cortex' },
      { view: 'memory', Icon: Brain, label: 'Memory' },
      { view: 'actions', Icon: Zap, label: 'Actions' },
      { view: 'activity', Icon: BarChart3, label: 'Activity' },
      { view: 'vision', Icon: Eye, label: 'Vision' },
    ],
  },
  {
    label: 'Integrations',
    items: [
      { view: 'jira-board', Icon: LayoutList, label: 'Jira Board' },
      { view: 'workflows', Icon: Timer, label: 'Workflows' },
      { view: 'calendar', Icon: Calendar, label: 'Calendar' },
    ],
  },
  {
    label: 'Communication',
    items: [
      { view: 'email', Icon: Mail, label: 'Email' },
      { view: 'email-templates', Icon: FileText, label: 'Templates' },
      { view: 'teams', Icon: MessageSquare, label: 'Teams' },
      { view: 'status-jobs', Icon: Terminal, label: 'Status Jobs' },
    ],
  },
  {
    label: 'System',
    items: [
      { view: 'digest', Icon: FileDigit, label: 'Digest' },
      { view: 'settings', Icon: Settings, label: 'Settings' },
    ],
  },
];

/** Compute status label from listening state */
function getStatusLabel(isListening: boolean, deepgramStatus: string): string {
  if (isListening && deepgramStatus === 'connected') return 'Listening';
  if (isListening && deepgramStatus === 'disconnected') return 'Ready';
  if (isListening) return 'Connecting...';
  return 'Ready';
}

/** Compute agent-dot CSS class from listening state */
function getStatusDotClass(isListening: boolean, deepgramStatus: string): string {
  if (isListening && deepgramStatus === 'connected') return 'agent-dot healthy active';
  if (isListening && deepgramStatus === 'disconnected') return 'agent-dot stopped';
  if (isListening) return 'agent-dot degraded';
  return 'agent-dot stopped';
}

/* ── Inline styles as CSS-in-JS objects ───────────────────── */

const sidebarStyle = (collapsed: boolean): React.CSSProperties => ({
  width: collapsed ? '3.5rem' : '14rem',
  background: 'var(--bg-secondary)',
  borderRight: '1px solid var(--border-subtle)',
  display: 'flex',
  flexDirection: 'column',
  height: '100vh',
  flexShrink: 0,
  transition: 'width var(--duration-normal) var(--ease-default)',
});

const headerStyle = (collapsed: boolean): React.CSSProperties => ({
  padding: collapsed ? '1.5rem 0.75rem 0.75rem' : '1.5rem 1rem 0.75rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.625rem',
  borderBottom: '1px solid var(--border-subtle)',
});

const logoRowStyle = (collapsed: boolean): React.CSSProperties => ({
  display: 'flex',
  alignItems: 'center',
  gap: '0.625rem',
  justifyContent: collapsed ? 'center' : 'flex-start',
  WebkitAppRegion: 'drag',
  minHeight: '2rem',
} as React.CSSProperties);

const logoBadgeStyle: React.CSSProperties = {
  width: '2rem',
  height: '2rem',
  borderRadius: 'var(--radius-md)',
  background: 'var(--accent-primary)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  color: 'var(--text-inverse)',
  fontSize: '0.9375rem',
  fontWeight: 700,
  fontFamily: 'var(--font-ui)',
  letterSpacing: '-0.02em',
};

const logoTextStyle: React.CSSProperties = {
  fontWeight: 700,
  fontSize: '1rem',
  letterSpacing: '-0.02em',
  color: 'var(--text-primary)',
  whiteSpace: 'nowrap',
  fontFamily: 'var(--font-ui)',
};

const statusBarStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.5rem',
  padding: '0.4375rem 0.5rem',
  borderRadius: 'var(--radius-sm)',
  background: 'var(--bg-tertiary)',
  fontSize: '0.75rem',
  color: 'var(--text-secondary)',
  fontFamily: 'var(--font-ui)',
};

const suggestionPillStyle = (count: number): React.CSSProperties => ({
  marginLeft: 'auto',
  fontSize: '0.6875rem',
  fontWeight: count > 0 ? 600 : 400,
  color: count > 0 ? 'var(--accent-primary)' : 'var(--text-tertiary)',
  background: count > 0 ? 'var(--accent-primary-muted)' : 'transparent',
  borderRadius: 'var(--radius-sm)',
  padding: count > 0 ? '0.0625rem 0.375rem' : '0',
  minWidth: count > 0 ? '1.25rem' : 'auto',
  textAlign: 'center',
  transition: 'all var(--duration-fast)',
});

const navStyle = (collapsed: boolean): React.CSSProperties => ({
  flex: 1,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: collapsed ? '0.625rem 0.25rem' : '0.625rem 0.5rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5rem',
});

const sectionLabelStyle = (isFirst: boolean): React.CSSProperties => ({
  padding: '0 0.5rem',
  paddingTop: isFirst ? '0' : '0.375rem',
  marginBottom: '0.3125rem',
  borderTop: isFirst ? 'none' : '1px solid var(--border-subtle)',
  fontSize: '0.6875rem',
  fontWeight: 500,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: 'var(--text-tertiary)',
  whiteSpace: 'nowrap',
  fontFamily: 'var(--font-ui)',
});

const navItemStyle = (collapsed: boolean, isActive: boolean): React.CSSProperties => ({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  gap: collapsed ? 0 : '0.625rem',
  padding: collapsed ? '0.5625rem' : '0.5625rem 0.75rem',
  justifyContent: collapsed ? 'center' : 'flex-start',
  borderRadius: 'var(--radius-md)',
  border: 'none',
  cursor: 'pointer',
  width: '100%',
  textAlign: 'left',
  fontSize: '0.8125rem',
  fontFamily: 'var(--font-ui)',
  fontWeight: isActive ? 500 : 400,
  color: isActive ? 'var(--accent-primary)' : 'var(--text-tertiary)',
  background: isActive
    ? 'color-mix(in srgb, var(--accent-primary) 12%, transparent)'
    : 'transparent',
  transition: 'background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
});

const activeBarStyle: React.CSSProperties = {
  position: 'absolute',
  left: 0,
  top: '50%',
  transform: 'translateY(-50%)',
  width: '0.1875rem',
  height: '1rem',
  borderRadius: '0 2px 2px 0',
  background: 'var(--accent-primary)',
};

const collapseBarStyle = (collapsed: boolean): React.CSSProperties => ({
  padding: collapsed ? '0.5rem 0.25rem' : '0.5rem',
  borderTop: '1px solid var(--border-subtle)',
});

const collapseButtonStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '0.5rem',
  width: '100%',
  padding: '0.5rem',
  borderRadius: 'var(--radius-md)',
  border: 'none',
  cursor: 'pointer',
  background: 'transparent',
  color: 'var(--text-tertiary)',
  fontSize: '0.8125rem',
  fontFamily: 'var(--font-ui)',
  transition: 'background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default)',
};

/* ── Component ────────────────────────────────────────────── */

export default function AppSidebar() {
  const { view, setView, isListening, deepgramStatus, suggestions } = usePrismState();
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null);
  const [autoCollapsed, setAutoCollapsed] = useState(window.innerWidth < COLLAPSE_BREAKPOINT);
  const resizeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onResize = () => {
      if (resizeTimerRef.current) clearTimeout(resizeTimerRef.current);
      resizeTimerRef.current = setTimeout(() => {
        setAutoCollapsed(window.innerWidth < COLLAPSE_BREAKPOINT);
      }, RESIZE_DEBOUNCE_MS);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (resizeTimerRef.current) clearTimeout(resizeTimerRef.current);
    };
  }, []);

  const collapsed = userCollapsed !== null ? userCollapsed : autoCollapsed;
  const toggleCollapse = useCallback(() => {
    setUserCollapsed((prev) => prev === null ? !autoCollapsed : !prev);
  }, [autoCollapsed]);

  const statusLabel = getStatusLabel(isListening, deepgramStatus);
  const statusDotClass = getStatusDotClass(isListening, deepgramStatus);

  return (
    <aside aria-label="Main navigation" style={sidebarStyle(collapsed)}>
      {/* Header — logo + status */}
      <div style={headerStyle(collapsed)}>
        <div style={logoRowStyle(collapsed)}>
          <div aria-hidden="true" style={logoBadgeStyle}>P</div>
          {!collapsed && (
            <span className="ui-text" style={logoTextStyle}>Prism</span>
          )}
        </div>

        {/* Status summary — collapsed: just the dot */}
        {collapsed ? (
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <span
              className={statusDotClass}
              role="status"
              aria-label={statusLabel}
            />
          </div>
        ) : (
          <div
            role="status"
            aria-label={`${statusLabel}, ${suggestions.length} suggestions`}
            style={statusBarStyle}
          >
            <span className={statusDotClass} aria-hidden="true" />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {statusLabel}
            </span>
            <span style={suggestionPillStyle(suggestions.length)}>
              {suggestions.length}
            </span>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav aria-label="Sidebar" style={navStyle(collapsed)}>
        {navSections.map((section, sectionIdx) => (
          <div key={section.label} role="group" aria-label={section.label}>
            {!collapsed && (
              <p
                className="ui-text"
                aria-hidden="true"
                style={sectionLabelStyle(sectionIdx === 0)}
              >
                {section.label}
              </p>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.125rem' }}>
              {section.items.map((item) => {
                const isActive = view === item.view;
                const IconComp = item.Icon;
                return (
                  <button
                    key={item.view}
                    onClick={() => setView(item.view)}
                    title={collapsed ? item.label : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    style={navItemStyle(collapsed, isActive)}
                    onMouseEnter={(e) => {
                      if (!isActive) {
                        e.currentTarget.style.background = 'var(--bg-tertiary)';
                        e.currentTarget.style.color = 'var(--text-primary)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isActive) {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.color = 'var(--text-tertiary)';
                      } else {
                        e.currentTarget.style.background = 'color-mix(in srgb, var(--accent-primary) 12%, transparent)';
                        e.currentTarget.style.color = 'var(--accent-primary)';
                      }
                    }}
                  >
                    <IconComp
                      size={collapsed ? 18 : 16}
                      strokeWidth={isActive ? 2 : 1.5}
                      aria-hidden="true"
                      style={{ flexShrink: 0 }}
                    />
                    {!collapsed && (
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.label}
                      </span>
                    )}
                    {isActive && <div aria-hidden="true" style={activeBarStyle} />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Collapse toggle */}
      <div style={collapseBarStyle(collapsed)}>
        <button
          onClick={toggleCollapse}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          style={collapseButtonStyle}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--bg-tertiary)';
            e.currentTarget.style.color = 'var(--text-secondary)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.color = 'var(--text-tertiary)';
          }}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed
            ? <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
            : <ChevronLeft size={14} strokeWidth={1.5} aria-hidden="true" />
          }
          {!collapsed && (
            <span style={{ transition: 'opacity var(--duration-fast)' }}>
              {collapsed ? 'Expand' : 'Collapse'}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
