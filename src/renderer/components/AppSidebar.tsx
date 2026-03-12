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
  FileDigit, Settings, ChevronLeft, ChevronRight,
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
  if (isListening) return 'Connecting...';
  return 'Paused';
}

/** Compute agent-dot CSS class from listening state */
function getStatusDotClass(isListening: boolean, deepgramStatus: string): string {
  if (isListening && deepgramStatus === 'connected') return 'agent-dot healthy active';
  if (isListening) return 'agent-dot degraded';
  return 'agent-dot stopped';
}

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
    <aside
      aria-label="Main navigation"
      style={{
        width: collapsed ? '3.5rem' : '14rem',
        background: 'var(--bg-secondary)',
        borderRight: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        flexShrink: 0,
        transition: 'width var(--duration-normal) var(--ease-default)',
      }}
    >
      {/* Drag region + Logo */}
      <div style={{
        padding: collapsed ? '0.75rem 0.5rem 0.5rem' : '0.75rem 0.75rem 0.5rem',
        display: 'flex', flexDirection: 'column', gap: '0.5rem',
      }}>
        <div style={{
          display: 'flex', alignItems: 'center',
          gap: '0.5rem',
          justifyContent: collapsed ? 'center' : 'flex-start',
          WebkitAppRegion: 'drag',
          minHeight: '1.75rem',
        } as React.CSSProperties}>
          <div
            aria-hidden="true"
            style={{
              width: '1.75rem', height: '1.75rem', borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-primary)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              color: 'white', fontSize: '0.875rem', fontWeight: 700,
            }}
          >P</div>
          {!collapsed && (
            <span className="ui-text" style={{
              fontWeight: 600, fontSize: '0.875rem',
              letterSpacing: '-0.01em', color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
            }}>Prism</span>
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
            style={{
              display: 'flex', alignItems: 'center', gap: '0.5rem',
              padding: '0.375rem 0.5rem', borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-tertiary)', fontSize: '0.75rem',
              color: 'var(--text-secondary)',
            }}
          >
            <span
              className={statusDotClass}
              aria-hidden="true"
            />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {statusLabel}
            </span>
            <span style={{ marginLeft: 'auto', color: 'var(--text-tertiary)' }}>{suggestions.length}</span>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav
        aria-label="Sidebar"
        style={{
          flex: 1, overflowY: 'auto', overflowX: 'hidden',
          padding: collapsed ? '0 0.25rem' : '0 0.5rem',
          display: 'flex', flexDirection: 'column', gap: '0.75rem',
        }}
      >
        {navSections.map((section) => (
          <div key={section.label} role="group" aria-label={section.label}>
            {!collapsed && (
              <p className="ui-text" aria-hidden="true" style={{
                padding: '0 0.5rem', marginBottom: '0.25rem',
                fontSize: '0.625rem', fontWeight: 500,
                textTransform: 'uppercase', letterSpacing: '0.05em',
                color: 'var(--text-tertiary)',
                whiteSpace: 'nowrap',
              }}>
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
                    style={{
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      gap: collapsed ? 0 : '0.625rem',
                      padding: collapsed ? '0.5rem' : '0.5rem 0.75rem',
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
                      background: isActive ? 'var(--accent-primary-muted)' : 'transparent',
                      transition: 'all var(--duration-fast)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                    }}
                    onMouseEnter={(e) => {
                      if (view !== item.view) {
                        e.currentTarget.style.background = 'var(--bg-tertiary)';
                        e.currentTarget.style.color = 'var(--text-primary)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (view !== item.view) {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.color = 'var(--text-tertiary)';
                      } else {
                        e.currentTarget.style.background = 'var(--accent-primary-muted)';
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
                    {isActive && (
                      <div aria-hidden="true" style={{
                        position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)',
                        width: '0.1875rem', height: '1rem', borderRadius: '0 2px 2px 0',
                        background: 'var(--accent-primary)',
                      }} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Collapse toggle */}
      <div style={{
        padding: collapsed ? '0.5rem 0.25rem' : '0.5rem',
        borderTop: '1px solid var(--border-subtle)',
      }}>
        <button
          onClick={toggleCollapse}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: '0.5rem', width: '100%',
            padding: '0.5rem', borderRadius: 'var(--radius-md)',
            border: 'none', cursor: 'pointer',
            background: 'transparent', color: 'var(--text-tertiary)',
            fontSize: '0.8125rem', fontFamily: 'var(--font-ui)',
            transition: 'background var(--duration-fast)',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-tertiary)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" /> : <ChevronLeft size={14} strokeWidth={1.5} aria-hidden="true" />}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
