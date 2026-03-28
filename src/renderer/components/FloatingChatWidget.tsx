/**
 * LiquidGlassWidget — Apple-inspired Liquid Glass floating companion.
 *
 * Collapsed: frosted glass pill with glowing orb, "Prism" label, controls
 * Expanded: glass panel drops below with full chat — one continuous glass surface
 *
 * Effect stack:
 *   1. backdrop-filter: blur(40px) saturate(1.8) — heavy frosted glass
 *   2. Semi-transparent tinted background — warm dark tint for readability
 *   3. Specular highlight — inset top glow simulating light refraction
 *   4. Double border — outer glass edge + inner luminance line
 *   5. Depth shadow — layered shadows for floating appearance
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Grid, X, Send, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
import { renderWidgetMarkdown } from '../lib/markdown';

// ── Constants ────────────────────────────────────────────────

/** Maximum number of messages to keep in state to prevent unbounded memory growth. */
const MAX_MESSAGES = 200;

// ── Types ────────────────────────────────────────────────────

interface WidgetMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  thinking?: string;
}

// ── Shared Glass Styles ─────────────────────────────────────

const GLASS = {
  background: 'rgba(28, 25, 22, 0.55)',
  backdropFilter: 'blur(40px) saturate(1.8) brightness(1.1)',
  WebkitBackdropFilter: 'blur(40px) saturate(1.8) brightness(1.1)',
  border: '1px solid rgba(255, 255, 255, 0.18)',
  boxShadow: [
    '0 8px 32px rgba(0, 0, 0, 0.28)',
    '0 2px 8px rgba(0, 0, 0, 0.15)',
    'inset 0 1px 0 rgba(255, 255, 255, 0.15)',
    'inset 0 -1px 0 rgba(0, 0, 0, 0.1)',
  ].join(', '),
} as const;

// ── Helpers ──────────────────────────────────────────────────

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3_600_000)}h ago`;
}

// ── Component ────────────────────────────────────────────────

export default function LiquidGlassWidget() {
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<WidgetMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [streaming, setStreaming] = useState('');
  const [streamingThinking, setStreamingThinking] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [expandedThinking, setExpandedThinking] = useState<Set<string>>(new Set());
  const [showStreamThinking, setShowStreamThinking] = useState(false);
  const [, setTimestampTick] = useState(0); // forces re-render for timeAgo freshness
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Guard against state updates after unmount
  const mountedRef = useRef(true);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Force transparent background for widget window + inject required keyframes
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.backgroundColor = 'transparent';
    const root = document.getElementById('root');
    if (root) root.style.background = 'transparent';

    // Inject @keyframes for spin and pulse if not already present
    const STYLE_ID = 'prism-widget-keyframes';
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
      `;
      document.head.appendChild(style);
    }
  }, []);

  // Track known message IDs for dedup
  const knownIdsRef = useRef(new Set<string>());

  // Refresh relative timestamps every 60 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      if (mountedRef.current) setTimestampTick((t) => t + 1);
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  // Show a toast notification when collapsed and a message arrives
  const showToast = useCallback((text: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const preview = text.length > 120 ? text.slice(0, 120) + '...' : text;
    setToastMessage(preview);
    window.prism?.window.setWidgetToastVisible(true);
    toastTimerRef.current = setTimeout(() => {
      if (!mountedRef.current) return;
      setToastMessage(null);
      if (!expandedRef.current) {
        window.prism?.window.setWidgetToastVisible(false);
      }
    }, 5000);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(null);
    if (!expandedRef.current) {
      window.prism?.window.setWidgetToastVisible(false);
    }
  }, []);

  // Clean up toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Tell Electron to resize the widget window
  useEffect(() => {
    if (window.prism) {
      if (expanded && toastMessage) {
        dismissToast();
      }
      window.prism.window.setWidgetExpanded(expanded);
    }
  }, [expanded, toastMessage, dismissToast]);

  // Helper: append message with bounded list + dedup tracking
  const appendMessage = useCallback((msg: WidgetMessage) => {
    knownIdsRef.current.add(msg.id);
    // Trim the dedup set to avoid unbounded growth
    if (knownIdsRef.current.size > MAX_MESSAGES * 2) {
      const arr = Array.from(knownIdsRef.current);
      knownIdsRef.current = new Set(arr.slice(arr.length - MAX_MESSAGES));
    }
    setMessages((prev) => {
      const next = [...prev, msg];
      return next.length > MAX_MESSAGES ? next.slice(next.length - MAX_MESSAGES) : next;
    });
  }, []);

  // Load persisted chat history on mount
  useEffect(() => {
    if (!window.prism) return;
    window.prism.chat.getHistory().then((history: unknown[]) => {
      if (!mountedRef.current) return;
      if (history && history.length > 0) {
        const raw = history as WidgetMessage[];
        // Only keep the most recent MAX_MESSAGES
        const msgs = raw.slice(-MAX_MESSAGES).map(m => ({
          id: m.id, role: m.role, content: m.content, timestamp: m.timestamp, thinking: m.thinking,
        }));
        setMessages(msgs);
        for (const m of msgs) knownIdsRef.current.add(m.id);
      }
    }).catch(() => {});
  }, []);

  // Subscribe to cross-window message sync + streaming events
  useEffect(() => {
    if (!window.prism) return;

    const disposeSync = window.prism.chat.onMessageAdded((raw: unknown) => {
      if (!mountedRef.current) return;
      const msg = raw as WidgetMessage;
      if (!msg?.id || knownIdsRef.current.has(msg.id)) return;
      appendMessage({
        id: msg.id, role: msg.role, content: msg.content, timestamp: msg.timestamp, thinking: msg.thinking,
      });
      // Show toast when collapsed and an assistant message arrives
      if (msg.role === 'assistant' && !expandedRef.current) {
        showToast(msg.content);
      }
    });

    const disposeStream = window.prism.chat.onStream((event) => {
      if (!mountedRef.current) return;
      switch (event.type) {
        case 'text-delta':
          setStreaming((prev) => prev + event.data);
          setIsStreaming(true);
          break;
        case 'thinking-delta':
          setStreamingThinking((prev) => prev + event.data);
          setIsStreaming(true);
          break;
        case 'complete':
          setStreaming('');
          setStreamingThinking('');
          setIsStreaming(false);
          setShowStreamThinking(false);
          break;
      }
    });

    const disposeError = window.prism.chat.onError((error) => {
      if (!mountedRef.current) return;
      setStreaming('');
      setStreamingThinking('');
      setIsStreaming(false);
      setShowStreamThinking(false);
      appendMessage({ id: `err-${Date.now()}`, role: 'assistant', content: `Error: ${error}`, timestamp: Date.now() });
    });

    return () => { disposeSync(); disposeStream(); disposeError(); };
  }, [appendMessage, showToast]);

  // Auto-scroll
  useEffect(() => {
    scrollRef.current && (scrollRef.current.scrollTop = scrollRef.current.scrollHeight);
  }, [messages, streaming, streamingThinking]);

  // Focus input when expanded
  useEffect(() => {
    if (expanded) setTimeout(() => inputRef.current?.focus(), 250);
  }, [expanded]);

  // Send message — main process persists + broadcasts, we just initiate
  const handleSend = useCallback(() => {
    const text = inputValue.trim();
    if (!text || isStreaming || !window.prism) return;
    setInputValue('');
    setStreaming('');
    setStreamingThinking('');
    setIsStreaming(true);
    setShowStreamThinking(false);
    // Messages arrive via onMessageAdded broadcast from main process
    window.prism.chat.stream({ text }).catch(() => {
      if (mountedRef.current) setIsStreaming(false);
    });
  }, [inputValue, isStreaming]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }, [handleSend]);

  const handleOpenDashboard = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    window.prism?.window.openDashboard();
  }, []);

  const handleClose = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    window.prism?.window.setWidgetVisible(false);
  }, []);

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      width: '100%', height: '100%', background: 'transparent',
      padding: '4px', boxSizing: 'border-box',
    }}>
      {/* ── THE GLASS PILL (draggable) ── */}
      <div
        style={{
          width: '100%',
          maxWidth: '370px',
          height: '44px',
          borderRadius: expanded ? '20px 20px 0 0' : '22px',
          ...GLASS,
          padding: '0 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'grab',
          position: 'relative',
          overflow: 'hidden',
          zIndex: 10,
          transition: 'border-radius 0.2s ease',
          // Specular highlight gradient overlay
          backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.08) 0%, transparent 50%, rgba(0,0,0,0.05) 100%)',
          backgroundBlendMode: 'overlay',
          // Drag region — lets user move the widget window
          WebkitAppRegion: 'drag',
        } as React.CSSProperties}
      >
        {/* Left: Glowing Orb + label */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '8px', height: '8px', borderRadius: '50%',
            background: isStreaming ? '#C4704B' : '#E8C9A0',
            boxShadow: isStreaming
              ? '0 0 10px 3px rgba(196, 112, 75, 0.6), 0 0 20px 6px rgba(196, 112, 75, 0.2)'
              : '0 0 6px 2px rgba(232, 201, 160, 0.4)',
            transition: 'all 0.4s ease',
          }} />
          <span style={{
            fontFamily: 'var(--font-ui)', fontSize: '13px', fontWeight: 500,
            color: 'rgba(255, 255, 255, 0.85)', letterSpacing: '0.3px',
          }}>
            Prism
          </span>
        </div>

        {/* Right: Controls (no-drag so buttons are clickable) */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: '6px',
          WebkitAppRegion: 'no-drag',
        } as React.CSSProperties}>
          <button
            onClick={() => setExpanded(!expanded)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '3px', color: 'rgba(255,255,255,0.4)', display: 'flex' }}
            title={expanded ? 'Collapse' : 'Expand'}
            aria-label={expanded ? 'Collapse chat panel' : 'Expand chat panel'}
          >
            <ChevronDown
              size={14}
              style={{
                transition: 'transform 0.2s ease',
                transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
              }}
            />
          </button>
          <button
            onClick={handleOpenDashboard}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '3px', color: 'rgba(255,255,255,0.35)', display: 'flex' }}
            title="Open dashboard"
            aria-label="Open dashboard"
          >
            <Grid size={13} />
          </button>
          <button
            onClick={handleClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '3px', color: 'rgba(255,255,255,0.35)', display: 'flex' }}
            title="Hide widget"
            aria-label="Hide widget"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* ── TOAST NOTIFICATION (collapsed only) ── */}
      <AnimatePresence>
        {!expanded && toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -8, height: 0 }}
            transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            onClick={() => { dismissToast(); setExpanded(true); }}
            style={{
              width: '100%',
              maxWidth: '370px',
              marginTop: '4px',
              borderRadius: '14px',
              background: GLASS.background,
              backdropFilter: GLASS.backdropFilter,
              WebkitBackdropFilter: GLASS.WebkitBackdropFilter,
              border: '1px solid rgba(255, 255, 255, 0.18)',
              boxShadow: '0 8px 32px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.1)',
              padding: '10px 14px',
              cursor: 'pointer',
              overflow: 'hidden',
              WebkitAppRegion: 'no-drag',
            } as React.CSSProperties}
          >
            {/* Accent bar + message preview */}
            <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
              <div style={{
                width: '3px', minHeight: '20px', borderRadius: '2px',
                background: '#C4704B', flexShrink: 0, marginTop: '2px',
              }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{
                  fontSize: '12px', color: 'rgba(255, 255, 255, 0.8)',
                  fontFamily: 'var(--font-ui)', lineHeight: 1.5, margin: 0,
                  display: '-webkit-box', WebkitLineClamp: 3,
                  WebkitBoxOrient: 'vertical', overflow: 'hidden',
                } as React.CSSProperties}>
                  {toastMessage}
                </p>
                <p style={{
                  fontSize: '10px', color: 'rgba(255, 255, 255, 0.3)',
                  fontFamily: 'var(--font-ui)', margin: '4px 0 0',
                }}>
                  Tap to open
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── EXPANDED GLASS PANEL ── */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: '462px' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            style={{
              width: '100%',
              maxWidth: '370px',
              borderRadius: '0 0 20px 20px',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              // Continuous glass surface — same material as pill
              background: GLASS.background,
              backdropFilter: GLASS.backdropFilter,
              WebkitBackdropFilter: GLASS.WebkitBackdropFilter,
              borderLeft: '1px solid rgba(255, 255, 255, 0.18)',
              borderRight: '1px solid rgba(255, 255, 255, 0.18)',
              borderBottom: '1px solid rgba(255, 255, 255, 0.18)',
              boxShadow: '0 16px 48px rgba(0, 0, 0, 0.3), 0 4px 12px rgba(0, 0, 0, 0.15), inset 0 -1px 0 rgba(255, 255, 255, 0.06)',
            } as React.CSSProperties}
          >
            {/* Divider between pill and panel */}
            <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.08)', margin: '0 12px' }} />

            {/* Chat Messages */}
            <div ref={scrollRef} style={{
              flex: 1, overflowY: 'auto', overflowX: 'hidden',
              padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '8px',
            }}>
              {/* Empty state */}
              {messages.length === 0 && !streaming && (
                <div style={{ textAlign: 'center', paddingTop: '4rem', paddingBottom: '2rem' }}>
                  <div style={{
                    width: '32px', height: '32px', borderRadius: '50%', margin: '0 auto 12px',
                    background: 'rgba(196, 112, 75, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <div style={{
                      width: '6px', height: '6px', borderRadius: '50%',
                      background: '#E8C9A0', boxShadow: '0 0 8px rgba(232, 201, 160, 0.5)',
                    }} />
                  </div>
                  <p style={{
                    fontSize: '12px', color: 'rgba(255, 255, 255, 0.3)',
                    fontFamily: 'var(--font-ui)', lineHeight: 1.6, margin: 0,
                  }}>
                    Ask Prism anything about your<br />meetings, tasks, or screen.
                  </p>
                </div>
              )}

              {/* Message bubbles */}
              {messages.map((msg) => (
                <div key={msg.id}>
                  {msg.role === 'user' ? (
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <div style={{
                        background: 'rgba(196, 112, 75, 0.18)',
                        border: '1px solid rgba(196, 112, 75, 0.12)',
                        borderRadius: '14px 14px 4px 14px',
                        padding: '8px 12px', maxWidth: '85%',
                      }}>
                        <p style={{
                          fontSize: '13px', lineHeight: 1.5, color: 'rgba(255, 255, 255, 0.9)',
                          fontFamily: 'var(--font-ui)', margin: 0,
                        }}>
                          {msg.content}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div>
                      {/* Expandable thinking block */}
                      {msg.thinking && (
                        <>
                          <button
                            onClick={() => setExpandedThinking(prev => {
                              const next = new Set(prev);
                              next.has(msg.id) ? next.delete(msg.id) : next.add(msg.id);
                              return next;
                            })}
                            style={{
                              display: 'flex', alignItems: 'center', gap: '4px',
                              fontSize: '10px', color: 'rgba(255,255,255,0.35)',
                              background: 'transparent', border: 'none', cursor: 'pointer',
                              padding: '2px 4px', marginBottom: '4px',
                              fontFamily: 'var(--font-ui)',
                            }}
                          >
                            <ChevronRight size={10} style={{
                              transition: 'transform 0.15s',
                              transform: expandedThinking.has(msg.id) ? 'rotate(90deg)' : 'rotate(0deg)',
                            }} />
                            Reasoning ({Math.round(msg.thinking.length / 4)} tokens)
                          </button>
                          {expandedThinking.has(msg.id) && (
                            <div style={{
                              fontSize: '11px', color: 'rgba(255,255,255,0.35)',
                              fontFamily: 'var(--font-mono)', lineHeight: 1.5,
                              maxHeight: '120px', overflowY: 'auto', whiteSpace: 'pre-wrap',
                              padding: '6px 8px', marginBottom: '4px',
                              borderRadius: '6px', background: 'rgba(0,0,0,0.2)',
                              border: '1px solid rgba(255,255,255,0.06)',
                            }}>
                              {msg.thinking}
                            </div>
                          )}
                        </>
                      )}
                      <div style={{
                        background: 'rgba(255, 255, 255, 0.07)',
                        border: '1px solid rgba(255, 255, 255, 0.06)',
                        borderRadius: '4px 14px 14px 14px',
                        padding: '8px 12px',
                      }}>
                        <div
                          style={{ wordBreak: 'break-word' }}
                          dangerouslySetInnerHTML={{ __html: renderWidgetMarkdown(msg.content) }}
                        />
                      </div>
                      <div style={{ fontSize: '9px', color: 'rgba(255,255,255,0.25)', marginTop: '3px', paddingLeft: '4px' }}>
                        {timeAgo(msg.timestamp)}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {/* Streaming thinking + response */}
              {isStreaming && (streamingThinking || streaming) && (
                <div>
                  {/* Live thinking — expandable */}
                  {streamingThinking && (
                    <>
                      <button
                        onClick={() => setShowStreamThinking(p => !p)}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '4px',
                          fontSize: '10px', color: 'rgba(196, 112, 75, 0.7)',
                          background: 'transparent', border: 'none', cursor: 'pointer',
                          padding: '2px 4px', marginBottom: '4px',
                          fontFamily: 'var(--font-ui)',
                        }}
                      >
                        <ChevronRight size={10} style={{
                          transition: 'transform 0.15s',
                          transform: showStreamThinking ? 'rotate(90deg)' : 'rotate(0deg)',
                        }} />
                        <Loader2 size={9} style={{ animation: 'spin 1s linear infinite' }} />
                        Reasoning...
                      </button>
                      {showStreamThinking && (
                        <div style={{
                          fontSize: '11px', color: 'rgba(255,255,255,0.35)',
                          fontFamily: 'var(--font-mono)', lineHeight: 1.5,
                          maxHeight: '120px', overflowY: 'auto', whiteSpace: 'pre-wrap',
                          padding: '6px 8px', marginBottom: '4px',
                          borderRadius: '6px', background: 'rgba(0,0,0,0.2)',
                          border: '1px solid rgba(255,255,255,0.06)',
                        }}>
                          {streamingThinking}
                        </div>
                      )}
                    </>
                  )}
                  {/* Streaming text response */}
                  {streaming && (
                    <div style={{
                      background: 'rgba(255, 255, 255, 0.07)',
                      border: '1px solid rgba(255, 255, 255, 0.06)',
                      borderRadius: '4px 14px 14px 14px',
                      padding: '8px 12px',
                    }}>
                      <div style={{ wordBreak: 'break-word', position: 'relative' }}>
                        <span dangerouslySetInnerHTML={{ __html: renderWidgetMarkdown(streaming) }} />
                        <span style={{
                          display: 'inline-block', width: '2px', height: '13px',
                          background: 'rgba(196, 112, 75, 0.8)', marginLeft: '2px',
                          animation: 'pulse 1s infinite', verticalAlign: 'text-bottom',
                        }} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Thinking indicator (no text yet) */}
              {isStreaming && !streaming && !streamingThinking && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '4px 4px' }}>
                  <Loader2 size={11} style={{ color: 'rgba(196, 112, 75, 0.6)', animation: 'spin 1s linear infinite' }} />
                  <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.3)', fontFamily: 'var(--font-ui)' }}>
                    Thinking...
                  </span>
                </div>
              )}
            </div>

            {/* Input Bar — glass-on-glass */}
            <div style={{ padding: '8px 10px 10px' }}>
              <div style={{
                display: 'flex', alignItems: 'center',
                padding: '8px 12px',
                background: 'rgba(0, 0, 0, 0.15)',
                borderRadius: '16px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}>
                <input
                  ref={inputRef}
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask Prism..."
                  disabled={isStreaming}
                  aria-label="Chat message input"
                  style={{
                    flex: 1, background: 'transparent', border: 'none', outline: 'none',
                    fontSize: '13px', color: 'rgba(255, 255, 255, 0.9)',
                    fontFamily: 'var(--font-ui)', caretColor: '#C4704B',
                  }}
                />
                <button
                  onClick={handleSend}
                  disabled={!inputValue.trim() || isStreaming}
                  aria-label="Send message"
                  style={{
                    background: 'none', border: 'none', padding: '2px', marginLeft: '6px',
                    cursor: inputValue.trim() && !isStreaming ? 'pointer' : 'default',
                    color: inputValue.trim() && !isStreaming ? 'rgba(196, 112, 75, 0.9)' : 'rgba(255,255,255,0.2)',
                    transition: 'color 0.2s', display: 'flex',
                  }}
                >
                  <Send size={14} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
