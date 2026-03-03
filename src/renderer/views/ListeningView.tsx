/**
 * ListeningView — Main real-time view: transcript panel + insight panel.
 *
 * v2: Claude Cowork design system — prism-grid-bg, prism-card, prism-panel,
 * ai-text for insights, ui-text for chrome. Breathable spacing over borders.
 */
import { useRef, useEffect, useCallback } from 'react';
import type { TranscriptEntry, ChatMessage, AssistantMode, ChatPayload } from '@shared/types';
import { renderMarkdown } from '../lib/markdown';
import { ChatInput } from '../components/ChatInput';
import { ChatMessageBubble } from '../components/ChatMessageBubble';

interface Props {
  transcript: TranscriptEntry[];
  suggestions: string[];
  currentStreaming: string;
  isStreaming: boolean;
  thinkingText: string;
  agentStatus: string;
  chatResponses: string[];
  chatMessages: ChatMessage[];
  chatStreaming: string;
  isChatStreaming: boolean;
  mode: AssistantMode;
  setMode: (m: AssistantMode) => void;
  startTime: number;
  deepgramStatus: string;
  isListening: boolean;
  onChat: (input: ChatPayload | string) => void;
  activeWindow: string;
  wordCount: number;
}

export function ListeningView({
  transcript, suggestions, currentStreaming, isStreaming,
  thinkingText, agentStatus, chatMessages, chatStreaming,
  isChatStreaming, mode, setMode, startTime,
  deepgramStatus, isListening, onChat, wordCount,
}: Props) {
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const insightEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript.length]);

  // Auto-scroll insights
  useEffect(() => {
    insightEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [suggestions.length, currentStreaming]);

  const elapsed = Math.floor((Date.now() - startTime) / 1000);
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;

  const handleChat = useCallback((payload: ChatPayload) => {
    onChat(payload);
  }, [onChat]);

  return (
    <div className="prism-grid-bg" style={{
      display: 'flex', height: '100%', gap: 'var(--space-lg)',
      padding: 'var(--space-lg)',
    }}>
      {/* Left: Transcript Panel */}
      <div style={{
        flex: '0 0 45%', display: 'flex', flexDirection: 'column',
        minWidth: 0,
      }}>
        {/* Header bar */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          marginBottom: 'var(--space-md)', paddingBottom: 'var(--space-sm)',
          borderBottom: '1px solid var(--border-subtle)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
            <span
              className={`agent-dot ${isListening && deepgramStatus === 'connected' ? 'healthy active' : isListening ? 'degraded' : 'stopped'}`}
            />
            <span className="ui-text" style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>
              {isListening && deepgramStatus === 'connected' ? 'Listening' : isListening ? 'Connecting...' : 'Paused'}
            </span>
            <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              {mins}:{secs.toString().padStart(2, '0')}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
            <span className="ui-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
              {wordCount} words
            </span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as AssistantMode)}
              className="ui-text"
              style={{
                padding: '0.25rem 0.5rem', borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-tertiary)', color: 'var(--text-secondary)',
                border: '1px solid var(--border-subtle)', fontSize: '0.6875rem',
                cursor: 'pointer',
              }}
            >
              <option value="proactive">Proactive</option>
              <option value="attentive">Attentive</option>
              <option value="laid-back">Laid Back</option>
              <option value="meeting">Meeting</option>
              <option value="focus">Focus</option>
            </select>
          </div>
        </div>

        {/* Transcript entries */}
        <div style={{
          flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column',
          gap: 'var(--space-xs)', paddingRight: 'var(--space-xs)',
        }}>
          {transcript.length === 0 && (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              height: '100%', color: 'var(--text-tertiary)', fontSize: '0.875rem',
            }}>
              <span className="ui-text">Waiting for audio input...</span>
            </div>
          )}
          {transcript.filter(e => e.isFinal).map((entry) => (
            <div key={entry.id} style={{
              display: 'flex', gap: 'var(--space-sm)', alignItems: 'flex-start',
            }}>
              <span className="mono-text" style={{
                fontSize: '0.625rem', color: 'var(--text-tertiary)',
                whiteSpace: 'nowrap', marginTop: '0.125rem',
                flexShrink: 0,
              }}>
                {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
              <span className="ui-text" style={{
                fontSize: '0.75rem', fontWeight: 500,
                color: entry.speaker === 'User' ? 'var(--agent-chat)' : 'var(--text-secondary)',
                flexShrink: 0,
              }}>
                {entry.speaker}:
              </span>
              <span className="ui-text" style={{
                fontSize: '0.8125rem', color: 'var(--text-primary)', lineHeight: 1.6,
              }}>
                {entry.text}
              </span>
            </div>
          ))}
          {/* Interim entries (non-final, lighter) */}
          {transcript.filter(e => !e.isFinal).map((entry) => (
            <div key={entry.id} style={{
              display: 'flex', gap: 'var(--space-sm)', alignItems: 'flex-start',
              opacity: 0.5, fontStyle: 'italic',
            }}>
              <span className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                {entry.speaker}: {entry.text}
              </span>
            </div>
          ))}
          <div ref={transcriptEndRef} />
        </div>
      </div>

      {/* Right: Insights Panel */}
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0,
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          marginBottom: 'var(--space-md)', paddingBottom: 'var(--space-sm)',
          borderBottom: '1px solid var(--border-subtle)',
        }}>
          <span className="ui-text" style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>
            Insights
          </span>
          {agentStatus && (
            <span className="ui-text" style={{
              fontSize: '0.6875rem', color: 'var(--accent-primary)',
              animation: 'pulse 2s infinite',
            }}>
              {agentStatus}
            </span>
          )}
        </div>

        {/* Chat messages */}
        <div style={{
          flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column',
          gap: 'var(--space-sm)', paddingRight: 'var(--space-xs)',
        }}>
          {chatMessages.map((msg, i) => (
            <ChatMessageBubble
              key={msg.id}
              message={msg}
              showRetry={msg.role === 'assistant' && i === chatMessages.length - 1}
              compact
            />
          ))}

          {/* Streaming chat response */}
          {isChatStreaming && chatStreaming && (
            <div className="bubble-ai ai-text" style={{ opacity: 0.9 }}>
              <div dangerouslySetInnerHTML={{ __html: renderMarkdown(chatStreaming) }} />
            </div>
          )}

          {/* Thinking indicator */}
          {thinkingText && (
            <div style={{
              fontSize: '0.6875rem', color: 'var(--text-tertiary)',
              fontStyle: 'italic', padding: '0.25rem 0',
            }}>
              Reasoning...
            </div>
          )}

          {/* Background analyst streaming */}
          {isStreaming && currentStreaming && !isChatStreaming && (
            <div className="prism-card ai-text" style={{
              padding: 'var(--space-sm) var(--space-md)',
              borderLeft: '2px solid var(--agent-listener)',
            }}>
              <div dangerouslySetInnerHTML={{ __html: renderMarkdown(currentStreaming) }} />
            </div>
          )}

          {/* Past insights (most recent last) */}
          {suggestions.slice(-10).map((s, i) => (
            <div key={i} className="prism-card ai-text" style={{
              padding: 'var(--space-sm) var(--space-md)',
              borderLeft: '2px solid var(--agent-listener)',
            }}>
              <div dangerouslySetInnerHTML={{ __html: renderMarkdown(s) }} />
            </div>
          ))}

          <div ref={insightEndRef} />
        </div>

        {/* Chat input */}
        <div style={{
          borderTop: '1px solid var(--border-subtle)',
          marginTop: 'var(--space-sm)', paddingTop: 'var(--space-sm)',
        }}>
          <ChatInput
            onSubmit={handleChat}
            placeholder="Ask Prism anything..."
            compact
          />
        </div>
      </div>
    </div>
  );
}
