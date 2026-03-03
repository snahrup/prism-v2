/**
 * FloatingChatWidget -- Persistent bottom-right chat FAB.
 *
 * Ported from Prism v1 with Claude Cowork design system.
 * Appears on all views except listening/settings/digest.
 * Expands to a chat panel with messages, streaming, action cards.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageSquare, ChevronDown, CheckCircle, XCircle, Loader2 } from 'lucide-react';
import type { ChatMessage, ChatPayload, ActionCard } from '../../shared/types';

// ── Inline markdown renderer (light, no dependencies) ──────

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inlineFmt(t: string): string {
  return t
    .replace(/`([^`]+)`/g, '<code style="background:var(--bg-tertiary);padding:1px 4px;border-radius:3px;font-size:0.8125em;font-family:var(--font-mono)">$1</code>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong style="color:var(--text-primary)">$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

function renderMarkdown(text: string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  let inList = false;
  let listTag = 'ul';

  for (const raw of lines) {
    const line = escapeHtml(raw);
    const isBullet = /^\s*[-*]\s+/.test(line);
    const isNum = /^\s*\d+[.)]\s+/.test(line);

    if (inList && !isBullet && !isNum) { out.push(`</${listTag}>`); inList = false; }
    if (/^###\s+(.+)/.test(line)) { const m = line.match(/^###\s+(.+)/); out.push(`<p style="font-weight:600;font-size:0.75rem;margin:0.5rem 0 0.125rem;color:var(--text-primary)">${inlineFmt(m![1])}</p>`); continue; }
    if (/^##?\s+(.+)/.test(line)) { const m = line.match(/^##?\s+(.+)/); out.push(`<p style="font-weight:600;font-size:0.8125rem;margin:0.5rem 0 0.25rem;color:var(--text-primary)">${inlineFmt(m![1])}</p>`); continue; }
    if (isBullet) {
      if (!inList || listTag !== 'ul') { if (inList) out.push(`</${listTag}>`); out.push('<ul style="margin:0.25rem 0;padding-left:1rem;list-style:disc">'); inList = true; listTag = 'ul'; }
      out.push(`<li style="font-size:0.8125rem;color:var(--text-secondary);margin:0.125rem 0">${inlineFmt(line.replace(/^\s*[-*]\s+/, ''))}</li>`); continue;
    }
    if (isNum) {
      if (!inList || listTag !== 'ol') { if (inList) out.push(`</${listTag}>`); out.push('<ol style="margin:0.25rem 0;padding-left:1rem;list-style:decimal">'); inList = true; listTag = 'ol'; }
      out.push(`<li style="font-size:0.8125rem;color:var(--text-secondary);margin:0.125rem 0">${inlineFmt(line.replace(/^\s*\d+[.)]\s+/, ''))}</li>`); continue;
    }
    if (/^---+$/.test(line.trim())) { out.push('<hr style="border:none;border-top:1px solid var(--border-subtle);margin:0.375rem 0"/>'); continue; }
    if (line.trim() === '') { out.push('<div style="height:0.375rem"></div>'); continue; }
    out.push(`<p style="font-size:0.8125rem;color:var(--text-secondary);line-height:1.6;margin:0.125rem 0">${inlineFmt(line)}</p>`);
  }
  if (inList) out.push(`</${listTag}>`);
  return out.join('');
}

// ── Props ────────────────────────────────────────────────────

interface FloatingChatWidgetProps {
  suggestions: string[];
  chatMessages: ChatMessage[];
  currentStreaming: string;
  isStreaming: boolean;
  thinkingText?: string;
  agentStatus?: string;
  actionCards: ActionCard[];
  onChat: (payload: ChatPayload | string) => void;
  onApproveAction: (actionId: string) => void;
  onRejectAction: (actionId: string) => void;
}

// ── Component ────────────────────────────────────────────────

export default function FloatingChatWidget({
  suggestions, chatMessages, currentStreaming, isStreaming,
  thinkingText, agentStatus, actionCards,
  onChat, onApproveAction, onRejectAction,
}: FloatingChatWidgetProps) {
  const [expanded, setExpanded] = useState(false);
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (expanded && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chatMessages, currentStreaming, expanded, agentStatus]);

  const pendingCards = actionCards.filter((c) => c.status === 'pending-approval');
  const recentMessages = chatMessages.length > 0 ? chatMessages.slice(-15) : null;
  const recentSuggestions = chatMessages.length === 0 ? suggestions.slice(-15) : null;

  const handleSend = useCallback(() => {
    const text = inputValue.trim();
    if (!text) return;
    onChat({ text });
    setInputValue('');
    inputRef.current?.focus();
  }, [inputValue, onChat]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }, [handleSend]);

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end">
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            style={{
              marginBottom: '0.75rem',
              width: '400px', height: '500px',
              display: 'flex', flexDirection: 'column',
              borderRadius: 'var(--radius-lg)',
              background: 'var(--bg-elevated)',
              boxShadow: 'var(--shadow-lg)',
              border: '1px solid var(--border-subtle)',
              overflow: 'hidden',
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between" style={{
              padding: '0.625rem 1rem',
              borderBottom: '1px solid var(--border-subtle)',
              background: 'var(--bg-secondary)',
            }}>
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>Chat with Prism</span>
                {isStreaming && (
                  <span className="agent-dot active" style={{ background: 'var(--accent-primary)', width: '6px', height: '6px' }} />
                )}
              </div>
              <button
                onClick={() => setExpanded(false)}
                style={{ padding: '0.25rem', color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>

            {/* Messages area */}
            <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto" style={{ padding: '0.75rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {(!recentMessages || recentMessages.length === 0) && (!recentSuggestions || recentSuggestions.length === 0) && !currentStreaming && !agentStatus && (
                  <div className="flex flex-col items-center justify-center" style={{ padding: '2rem 0', color: 'var(--text-tertiary)' }}>
                    <MessageSquare className="w-8 h-8" style={{ opacity: 0.15, marginBottom: '0.5rem' }} />
                    <p style={{ fontSize: '0.75rem' }}>Ask Prism anything</p>
                    <p style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>Paste screenshots, attach files, or type a question</p>
                  </div>
                )}

                {/* Structured messages */}
                {recentMessages && recentMessages.map((msg) => (
                  <div key={msg.id} className={msg.role === 'user' ? 'bubble-user ml-auto' : 'bubble-ai'} style={{ maxWidth: '90%' }}>
                    {msg.role === 'user' ? (
                      <p style={{ fontSize: '0.8125rem', color: 'var(--text-primary)' }}>{msg.content}</p>
                    ) : (
                      <div className="ai-text" dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content) }} />
                    )}
                    {/* Thinking block */}
                    {msg.thinking && (
                      <details style={{ marginTop: '0.25rem', fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                        <summary style={{ cursor: 'pointer', fontSize: '0.625rem' }}>Reasoning</summary>
                        <pre style={{ fontFamily: 'var(--font-mono)', whiteSpace: 'pre-wrap', marginTop: '0.25rem', fontSize: '0.625rem', lineHeight: 1.4 }}>
                          {msg.thinking}
                        </pre>
                      </details>
                    )}
                  </div>
                ))}

                {/* Legacy plain-text fallback */}
                {recentSuggestions && recentSuggestions.map((text, i) => {
                  const isUser = text.startsWith('[YOU] ');
                  const display = isUser ? text.slice(6) : text;
                  return (
                    <div key={`msg-${i}`} className={isUser ? 'bubble-user ml-auto' : 'bubble-ai'} style={{ maxWidth: '90%' }}>
                      {isUser ? (
                        <p style={{ fontSize: '0.8125rem' }}>{display}</p>
                      ) : (
                        <div className="ai-text" dangerouslySetInnerHTML={{ __html: renderMarkdown(display) }} />
                      )}
                    </div>
                  );
                })}

                {/* Live status indicator */}
                {isStreaming && agentStatus && !currentStreaming && (
                  <div className="bubble-ai" style={{ maxWidth: '90%' }}>
                    <div className="flex items-center gap-2" style={{ color: 'var(--text-tertiary)' }}>
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <motion.span
                        key={agentStatus}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        style={{ fontSize: '0.6875rem' }}
                      >
                        {agentStatus}
                      </motion.span>
                    </div>
                  </div>
                )}

                {/* Streaming content */}
                {currentStreaming && (
                  <div className="bubble-ai" style={{ maxWidth: '90%' }}>
                    <div className="ai-text" dangerouslySetInnerHTML={{ __html: renderMarkdown(currentStreaming) }} />
                    <span className="inline-block w-1 h-3 animate-pulse" style={{ background: 'var(--accent-primary)', marginLeft: '0.125rem' }} />
                  </div>
                )}

                {/* Thinking */}
                {thinkingText && (
                  <div style={{ maxWidth: '90%' }}>
                    <button
                      onClick={() => setThinkingExpanded(!thinkingExpanded)}
                      className="flex items-center gap-1.5"
                      style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer', padding: '0.125rem 0' }}
                    >
                      <ChevronDown className={`w-3 h-3 transition-transform ${thinkingExpanded ? '' : '-rotate-90'}`} />
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      <span>Reasoning...</span>
                    </button>
                    {thinkingExpanded && (
                      <pre style={{
                        fontFamily: 'var(--font-mono)', fontSize: '0.625rem', color: 'var(--text-tertiary)',
                        whiteSpace: 'pre-wrap', lineHeight: 1.4, marginTop: '0.25rem',
                        padding: '0.5rem', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)',
                        maxHeight: '6rem', overflow: 'auto',
                      }}>
                        {thinkingText}
                      </pre>
                    )}
                  </div>
                )}

                {/* Action cards */}
                {pendingCards.map((card) => (
                  <div key={card.id} className="prism-card" style={{ maxWidth: '90%', padding: '0.625rem 0.75rem' }}>
                    <div className="flex items-center gap-2" style={{ marginBottom: '0.375rem' }}>
                      <span style={{
                        fontSize: '0.5625rem', padding: '0.0625rem 0.375rem',
                        borderRadius: 'var(--radius-sm)',
                        background: card.riskLevel === 'high' || card.riskLevel === 'critical' ? 'rgba(184, 92, 92, 0.1)' : 'rgba(196, 148, 75, 0.1)',
                        color: card.riskLevel === 'high' || card.riskLevel === 'critical' ? 'var(--accent-error)' : 'var(--accent-warning)',
                        fontWeight: 500,
                      }}>{card.riskLevel}</span>
                      <span style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>{card.type}</span>
                    </div>
                    <p style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>{card.title}</p>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.125rem' }}>{card.description}</p>
                    <div className="flex gap-2" style={{ marginTop: '0.5rem' }}>
                      <button
                        onClick={() => onApproveAction(card.id)}
                        style={{
                          flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem',
                          padding: '0.375rem', fontSize: '0.75rem', fontWeight: 500,
                          borderRadius: 'var(--radius-sm)', border: 'none',
                          background: 'var(--accent-success)', color: 'var(--text-inverse)', cursor: 'pointer',
                        }}
                      >
                        <CheckCircle className="w-3 h-3" /> Approve
                      </button>
                      <button
                        onClick={() => onRejectAction(card.id)}
                        style={{
                          flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem',
                          padding: '0.375rem', fontSize: '0.75rem', fontWeight: 500,
                          borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-default)',
                          background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer',
                        }}
                      >
                        <XCircle className="w-3 h-3" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Input */}
            <div style={{ padding: '0.5rem 0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
              <div className="flex items-center gap-2" style={{
                padding: '0.5rem 0.75rem',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-subtle)',
              }}>
                <input
                  ref={inputRef}
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about your screen or conversation..."
                  style={{
                    flex: 1, background: 'transparent', border: 'none', outline: 'none',
                    fontSize: '0.8125rem', color: 'var(--text-primary)',
                    fontFamily: 'var(--font-ui)',
                  }}
                />
                <button
                  onClick={handleSend}
                  disabled={!inputValue.trim()}
                  style={{
                    width: '28px', height: '28px',
                    borderRadius: '50%',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: inputValue.trim() ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                    color: inputValue.trim() ? 'var(--text-inverse)' : 'var(--text-tertiary)',
                    border: 'none', cursor: inputValue.trim() ? 'pointer' : 'default',
                    transition: 'all var(--duration-fast)',
                    flexShrink: 0,
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" /></svg>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FAB button */}
      <button
        onClick={() => setExpanded(!expanded)}
        style={{
          width: '48px', height: '48px',
          borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'var(--accent-primary)',
          color: 'var(--text-inverse)',
          border: 'none',
          boxShadow: 'var(--shadow-lg)',
          cursor: 'pointer',
          position: 'relative',
          transition: 'transform var(--duration-fast)',
        }}
        onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.1)')}
        onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
      >
        <MessageSquare className="w-5 h-5" />
        {pendingCards.length > 0 && (
          <span style={{
            position: 'absolute', top: '-4px', right: '-4px',
            width: '18px', height: '18px', borderRadius: '50%',
            background: 'var(--accent-error)', color: 'var(--text-inverse)',
            fontSize: '0.625rem', fontWeight: 700,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            {pendingCards.length}
          </span>
        )}
      </button>
    </div>
  );
}
