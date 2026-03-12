// DEPRECATED: This component is not imported anywhere. Superseded by FloatingChatWidget. Safe to delete.

/**
 * WidgetOverlay -- Liquid glass floating widget for Electron acrylic mode.
 *
 * Ported from Prism v1 with Claude Cowork design system.
 * Uses .widget-pill, .widget-panel, .widget-bubble classes from globals.css.
 *
 * Two states:
 * 1. Collapsed: slim pill (340x48) with eye, status, grid, close
 * 2. Expanded: pill bar + dark chat panel dropdown below
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { AssistantMode, ActionCard } from '../../shared/types';

// ── Types ──────────────────────────────────────────────────────

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  thinking?: string;
}

/** Maximum number of messages to keep in state to prevent unbounded memory growth. */
const MAX_MESSAGES = 200;

interface WidgetOverlayProps {
  suggestions: string[];
  currentStreaming: string;
  isStreaming: boolean;
  thinkingText?: string;
  agentStatus?: string;
  isListening: boolean;
  deepgramStatus: string;
  isPinned: boolean;
  mode: AssistantMode;
  startTime: number;
  onChat: (payload: any) => void;
  onTogglePin: () => void;
  onPause: () => void;
  onResume: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  onClose: () => void;
  collapsed: boolean;
  visionStatus?: string;
  voiceAgentActive?: boolean;
  webcamActive?: boolean;
  onModeChange?: (mode: AssistantMode) => void;
  autoAnalysisPaused?: boolean;
  onToggleAutoAnalysis?: () => void;
  actionCards?: ActionCard[];
  onApproveAction?: (actionId: string) => void;
  onRejectAction?: (actionId: string) => void;
}

// ── Markdown renderer for widget messages ─────────────────────

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inlineFmt(t: string): string {
  return t
    .replace(/`([^`]+)`/g, '<code style="background:rgba(255,255,255,0.08);padding:1px 4px;border-radius:3px;font-size:12px;font-family:var(--font-mono)">$1</code>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong style="color:rgba(255,255,255,0.95)">$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

function widgetMarkdown(text: string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let inList = false;
  let listTag = 'ul';

  for (const raw of lines) {
    const line = escapeHtml(raw);
    const isBullet = /^\s*[-*]\s+/.test(line);
    const isNum = /^\s*\d+[.)]\s+/.test(line);
    if (inList && !isBullet && !isNum) { out.push(`</${listTag}>`); inList = false; }
    if (/^###\s+(.+)/.test(line)) { const m = line.match(/^###\s+(.+)/); out.push(`<p style="font-weight:600;font-size:12px;margin:8px 0 2px;color:rgba(255,255,255,0.9)">${inlineFmt(m![1])}</p>`); continue; }
    if (/^##?\s+(.+)/.test(line)) { const m = line.match(/^##?\s+(.+)/); out.push(`<p style="font-weight:600;font-size:13px;margin:8px 0 4px;color:rgba(255,255,255,0.95)">${inlineFmt(m![1])}</p>`); continue; }
    if (isBullet) {
      if (!inList || listTag !== 'ul') { if (inList) out.push(`</${listTag}>`); out.push('<ul style="margin:4px 0;padding-left:16px;list-style:disc">'); inList = true; listTag = 'ul'; }
      out.push(`<li style="font-size:13px;color:rgba(255,255,255,0.8);margin:2px 0">${inlineFmt(line.replace(/^\s*[-*]\s+/, ''))}</li>`); continue;
    }
    if (isNum) {
      if (!inList || listTag !== 'ol') { if (inList) out.push(`</${listTag}>`); out.push('<ol style="margin:4px 0;padding-left:16px;list-style:decimal">'); inList = true; listTag = 'ol'; }
      out.push(`<li style="font-size:13px;color:rgba(255,255,255,0.8);margin:2px 0">${inlineFmt(line.replace(/^\s*\d+[.)]\s+/, ''))}</li>`); continue;
    }
    if (/^---+$/.test(line.trim())) { out.push('<hr style="border:none;border-top:1px solid rgba(255,255,255,0.08);margin:6px 0"/>'); continue; }
    if (line.trim() === '') { out.push('<div style="height:6px"></div>'); continue; }
    out.push(`<p style="font-size:13px;color:rgba(255,255,255,0.8);line-height:1.5;margin:2px 0">${inlineFmt(line)}</p>`);
  }
  if (inList) out.push(`</${listTag}>`);
  return out.join('');
}

// ── SVG Icons ─────────────────────────────────────────────────

function EyeIcon({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function GridIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <circle cx="8" cy="8" r="2.5" /><circle cx="16" cy="8" r="2.5" />
      <circle cx="8" cy="16" r="2.5" /><circle cx="16" cy="16" r="2.5" />
    </svg>
  );
}

function HomeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  );
}

function SendIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
    </svg>
  );
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

// ── Isolated chat input ───────────────────────────────────────

const WidgetChatInput = React.memo(function WidgetChatInput({ onSend }: { onSend: (text: string) => void }) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = useCallback(() => {
    const text = value.trim();
    if (!text) return;
    onSend(text);
    setValue('');
    inputRef.current?.focus();
  }, [value, onSend]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
  }, [handleSubmit]);

  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-xl mb-2" style={{
      background: 'rgba(255,255,255,0.05)',
      border: '1px solid rgba(255,255,255,0.06)',
    }}>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Ask about your screen or conversation..."
        className="flex-1 bg-transparent text-[13px] outline-none"
        style={{ color: 'rgba(255,255,255,0.9)' }}
      />
      <button
        onClick={handleSubmit}
        disabled={!value.trim()}
        className="flex items-center justify-center w-7 h-7 rounded-full transition-all shrink-0"
        style={{
          background: value.trim() ? 'var(--accent-primary)' : 'rgba(255,255,255,0.05)',
          color: value.trim() ? '#ffffff' : 'rgba(255,255,255,0.2)',
          cursor: value.trim() ? 'pointer' : 'default',
          border: 'none',
        }}
      >
        <SendIcon className="w-3 h-3" />
      </button>
    </div>
  );
});

// ── Main Component ────────────────────────────────────────────

export default function WidgetOverlay({
  suggestions, currentStreaming, isStreaming, thinkingText, agentStatus,
  isListening, deepgramStatus, isPinned, mode, startTime,
  onChat, onTogglePin, onPause, onResume, onExpand, onCollapse, onClose,
  collapsed, visionStatus, voiceAgentActive, webcamActive,
  onModeChange, autoAnalysisPaused, onToggleAutoAnalysis,
  actionCards, onApproveAction, onRejectAction,
}: WidgetOverlayProps) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Guard against state updates after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Elapsed timer
  useEffect(() => {
    if (!isListening || !startTime) return;
    setElapsed(Math.floor((Date.now() - startTime) / 1000));
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - startTime) / 1000)), 1000);
    return () => clearInterval(interval);
  }, [isListening, startTime]);

  const formatElapsed = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Build chat messages from suggestions
  useEffect(() => {
    if (!mountedRef.current) return;
    const msgs: ChatMessage[] = suggestions.map((text, i) => {
      const isUser = text.startsWith('[YOU] ');
      return {
        id: `s-${i}`,
        role: isUser ? 'user' as const : 'assistant' as const,
        content: isUser ? text.slice(6) : text,
        timestamp: Date.now() - (suggestions.length - i) * 1000,
      };
    });
    setChatMessages(msgs.slice(-MAX_MESSAGES));
  }, [suggestions]);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [chatMessages, currentStreaming, collapsed]);

  const handleChat = useCallback((text: string) => {
    if (!mountedRef.current) return;
    setChatMessages((prev) => {
      const next = [...prev, { id: `u-${Date.now()}`, role: 'user' as const, content: text, timestamp: Date.now() }];
      return next.length > MAX_MESSAGES ? next.slice(next.length - MAX_MESSAGES) : next;
    });
    onChat({ text, images: [] });
  }, [onChat]);

  const pendingActions = actionCards?.filter((c) => c.status === 'pending-approval') || [];

  return (
    <div className="flex flex-col items-center w-full" style={{ WebkitAppRegion: 'drag' } as any}>
      {/* ── Collapsed pill ── */}
      <div className="widget-pill flex items-center gap-3 px-4 py-2" style={{ width: '340px', height: '48px' }}>
        {/* Eye + listen toggle */}
        <button
          onClick={isListening ? onPause : onResume}
          className="flex items-center justify-center"
          style={{
            width: '28px', height: '28px', borderRadius: '50%',
            background: isListening ? 'rgba(196, 112, 75, 0.2)' : 'transparent',
            border: 'none', cursor: 'pointer', WebkitAppRegion: 'no-drag',
          } as any}
          title={isListening ? 'Pause listening' : 'Resume listening'}
        >
          <EyeIcon className="w-4 h-4" style={isListening ? { color: '#C4704B' } : { color: 'rgba(255,255,255,0.4)' } as any} />
        </button>

        {/* Status text */}
        <span className="flex-1 text-[13px] font-medium truncate" style={{
          color: isListening ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.4)',
        }}>
          {isListening ? `Listening ${formatElapsed(elapsed)}` : 'Paused'}
        </span>

        {/* Connection dots */}
        <div className="flex items-center gap-1.5">
          <span style={{
            width: '5px', height: '5px', borderRadius: '50%',
            background: deepgramStatus === 'connected' ? 'var(--accent-success)' : 'var(--accent-error)',
          }} title={`Audio: ${deepgramStatus}`} />
          {visionStatus && visionStatus !== 'stopped' && (
            <span style={{
              width: '5px', height: '5px', borderRadius: '50%',
              background: visionStatus === 'running' ? 'var(--accent-success)' : 'var(--accent-warning)',
            }} title={`Vision: ${visionStatus}`} />
          )}
        </div>

        {/* Expand/collapse + home + close */}
        <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as any}>
          <button
            onClick={collapsed ? onExpand : onCollapse}
            className="p-1 rounded transition-colors"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.5)' }}
            title={collapsed ? 'Expand chat' : 'Collapse'}
          >
            <ChevronDownIcon className={`w-4 h-4 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
          </button>
          <button
            onClick={() => window.prism.window.openDashboard()}
            className="p-1 rounded transition-colors"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.5)' }}
            title="Open dashboard"
          >
            <HomeIcon className="w-4 h-4" />
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded transition-colors"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.5)' }}
            title="Close widget"
          >
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ── Expanded chat panel ── */}
      <AnimatePresence>
        {!collapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="widget-panel flex flex-col overflow-hidden"
            style={{ width: '340px', maxHeight: '460px', WebkitAppRegion: 'no-drag' } as any}
          >
            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto" style={{ padding: '0.5rem 0.75rem', minHeight: '200px', maxHeight: '360px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                {chatMessages.length === 0 && !currentStreaming && (
                  <div className="text-center" style={{ padding: '2rem 0' }}>
                    <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.3)' }}>Ask Prism anything</p>
                  </div>
                )}

                {chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={msg.role === 'user' ? 'ml-auto' : ''}
                    style={{ maxWidth: '90%' }}
                  >
                    {msg.role === 'user' ? (
                      <div className="widget-bubble" style={{ padding: '0.375rem 0.625rem' }}>
                        <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.9)' }}>{msg.content}</p>
                      </div>
                    ) : (
                      <div style={{ padding: '0.25rem 0' }} dangerouslySetInnerHTML={{ __html: widgetMarkdown(msg.content) }} />
                    )}
                  </div>
                ))}

                {/* Agent status */}
                {isStreaming && agentStatus && !currentStreaming && (
                  <div style={{ padding: '0.25rem 0' }}>
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full animate-spin" style={{ border: '2px solid rgba(255,255,255,0.1)', borderTop: '2px solid rgba(255,255,255,0.6)' }} />
                      <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)' }}>{agentStatus}</span>
                    </div>
                  </div>
                )}

                {/* Streaming */}
                {currentStreaming && (
                  <div style={{ padding: '0.25rem 0' }} dangerouslySetInnerHTML={{ __html: widgetMarkdown(currentStreaming) }} />
                )}

                {/* Thinking */}
                {thinkingText && (
                  <details style={{ fontSize: '11px', color: 'rgba(255,255,255,0.3)', padding: '0.25rem 0' }}>
                    <summary style={{ cursor: 'pointer' }}>Reasoning...</summary>
                    <pre style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', whiteSpace: 'pre-wrap', marginTop: '4px', color: 'rgba(255,255,255,0.3)', maxHeight: '80px', overflow: 'auto' }}>
                      {thinkingText}
                    </pre>
                  </details>
                )}

                {/* Action cards */}
                {pendingActions.map((card) => (
                  <div key={card.id} className="widget-bubble" style={{ padding: '0.5rem 0.625rem' }}>
                    <div className="flex items-center gap-1.5" style={{ marginBottom: '0.25rem' }}>
                      <span style={{ fontSize: '10px', color: card.riskLevel === 'high' || card.riskLevel === 'critical' ? '#e94560' : '#ffc107', fontWeight: 600, textTransform: 'uppercase' }}>{card.riskLevel}</span>
                      <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.3)' }}>{card.type}</span>
                    </div>
                    <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.9)', fontWeight: 500 }}>{card.title}</p>
                    <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)', marginTop: '2px' }}>{card.description}</p>
                    <div className="flex gap-2" style={{ marginTop: '0.375rem' }}>
                      <button
                        onClick={() => onApproveAction?.(card.id)}
                        style={{
                          flex: 1, padding: '0.25rem', fontSize: '11px', fontWeight: 500,
                          borderRadius: '6px', border: 'none', cursor: 'pointer',
                          background: 'var(--accent-success)', color: '#fff',
                        }}
                      >Approve</button>
                      <button
                        onClick={() => onRejectAction?.(card.id)}
                        style={{
                          flex: 1, padding: '0.25rem', fontSize: '11px', fontWeight: 500,
                          borderRadius: '6px', cursor: 'pointer',
                          background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.6)',
                        }}
                      >Reject</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Chat input */}
            <div style={{ padding: '0 0.75rem 0.5rem' }}>
              <WidgetChatInput onSend={handleChat} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
