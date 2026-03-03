/**
 * AppSidebar — Claude Cowork-styled sidebar navigation.
 * Uses prism-sidebar, prism-sidebar-item, agent-dot design system classes.
 * No external UI libraries — pure CSS with design system variables.
 */
import { useState, useEffect, useCallback } from 'react';
import { usePrismState } from '../contexts/PrismContext';
import type { AppView } from '@shared/types';

const COLLAPSE_BREAKPOINT = 700;

interface NavItem {
  view: AppView;
  label: string;
  /** Unicode icon character as placeholder (no lucide dependency) */
  icon: string;
}

const navSections: { label: string; items: NavItem[] }[] = [
  {
    label: 'Overview',
    items: [
      { view: 'listening', icon: '\u{1F399}', label: 'Listening' },
      { view: 'meeting', icon: '\u{1F465}', label: 'Meeting' },
    ],
  },
  {
    label: 'Intelligence',
    items: [
      { view: 'cortex', icon: '\u{1F9E0}', label: 'Cortex' },
    ],
  },
  {
    label: 'Workflows',
    items: [
      { view: 'tasks', icon: '\u2611', label: 'Tasks' },
      { view: 'jira-board', icon: '\u2630', label: 'Jira Board' },
      { view: 'workflows', icon: '\u23F1', label: 'Workflows' },
    ],
  },
  {
    label: 'Communication',
    items: [
      { view: 'email', icon: '\u2709', label: 'Email' },
      { view: 'calendar', icon: '\u{1F4C5}', label: 'Calendar' },
      { view: 'teams', icon: '\u{1F4AC}', label: 'Teams' },
    ],
  },
  {
    label: 'System',
    items: [
      { view: 'digest', icon: '\u{1F4C4}', label: 'Digest' },
      { view: 'settings', icon: '\u2699', label: 'Settings' },
    ],
  },
];

export default function AppSidebar() {
  const { view, setView, isListening, deepgramStatus, suggestions } = usePrismState();
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null);
  const [autoCollapsed, setAutoCollapsed] = useState(window.innerWidth < COLLAPSE_BREAKPOINT);

  useEffect(() => {
    const onResize = () => {
      setAutoCollapsed(window.innerWidth < COLLAPSE_BREAKPOINT);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const collapsed = userCollapsed !== null ? userCollapsed : autoCollapsed;
  const toggleCollapse = useCallback(() => {
    setUserCollapsed((prev) => prev === null ? !autoCollapsed : !prev);
  }, [autoCollapsed]);

  return (
    <aside
      className="prism-sidebar"
      style={{
        width: collapsed ? '3.5rem' : '15rem',
        transition: 'width var(--duration-normal) var(--ease-default)',
        overflow: 'hidden',
      }}
    >
      {/* Logo */}
      <div style={{ padding: '0.75rem', paddingBottom: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <div style={{
            width: '1.75rem', height: '1.75rem', borderRadius: 'var(--radius-sm)',
            background: 'var(--accent-primary)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            color: 'white', fontSize: '0.875rem', fontWeight: 700,
          }}>P</div>
          {!collapsed && (
            <span className="ui-text" style={{
              fontWeight: 600, fontSize: '0.875rem',
              letterSpacing: '-0.01em', color: 'var(--text-primary)',
            }}>Prism</span>
          )}
        </div>

        {/* Status summary */}
        {!collapsed && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            padding: '0.375rem 0.5rem', borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-tertiary)', fontSize: '0.75rem',
            color: 'var(--text-secondary)',
          }}>
            <span
              className={`agent-dot ${isListening && deepgramStatus === 'connected' ? 'healthy active' : isListening ? 'degraded' : 'stopped'}`}
            />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {isListening && deepgramStatus === 'connected' ? 'Listening' : isListening ? 'Connecting...' : 'Paused'}
            </span>
            <span style={{ marginLeft: 'auto', color: 'var(--text-tertiary)' }}>{suggestions.length}</span>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav style={{ flex: 1, overflowY: 'auto', padding: '0 0.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {navSections.map((section) => (
          <div key={section.label}>
            {!collapsed && (
              <p className="ui-text" style={{
                padding: '0 0.5rem', marginBottom: '0.25rem',
                fontSize: '0.625rem', fontWeight: 500,
                textTransform: 'uppercase', letterSpacing: '0.05em',
                color: 'var(--text-tertiary)',
              }}>
                {section.label}
              </p>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.125rem' }}>
              {section.items.map((item) => {
                const isActive = view === item.view;
                return (
                  <button
                    key={item.view}
                    onClick={() => setView(item.view)}
                    className={`prism-sidebar-item ${isActive ? 'active' : ''}`}
                    title={collapsed ? item.label : undefined}
                    style={{
                      position: 'relative',
                      justifyContent: collapsed ? 'center' : undefined,
                    }}
                  >
                    <span style={{ fontSize: collapsed ? '1rem' : '0.875rem', flexShrink: 0 }}>
                      {item.icon}
                    </span>
                    {!collapsed && <span>{item.label}</span>}
                    {/* Active indicator bar */}
                    {isActive && (
                      <div style={{
                        position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)',
                        width: '0.125rem', height: '1rem', borderRadius: 'var(--radius-sm)',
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
      <div style={{ padding: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
        <button
          onClick={toggleCollapse}
          className="prism-sidebar-item"
          style={{ justifyContent: 'center' }}
        >
          <span style={{ fontSize: '0.875rem' }}>{collapsed ? '\u{25B6}' : '\u{25C0}'}</span>
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
