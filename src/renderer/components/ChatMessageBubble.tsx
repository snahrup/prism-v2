/**
 * ChatMessageBubble — Renders a single ChatMessage with images, files, markdown.
 * Uses Claude Cowork design system: bubble-user, bubble-ai, ai-text classes.
 */
import React, { useState, useCallback, useMemo } from 'react';
import type { ChatMessage } from '@shared/types';
import { renderMarkdown } from '../lib/markdown';

// Image Preview Modal
function ImagePreviewModal({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${alt}`}
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 50,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(4px)', cursor: 'pointer',
      }}
    >
      <button
        onClick={onClose}
        aria-label="Close image preview"
        style={{
          position: 'absolute', top: '1rem', right: '1rem',
          padding: '0.5rem', borderRadius: '50%', background: 'rgba(255,255,255,0.1)',
          color: 'white', border: 'none', cursor: 'pointer', fontSize: '1.25rem',
        }}
      >x</button>
      <img
        src={src} alt={alt}
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: '90vw', maxHeight: '90vh', objectFit: 'contain', borderRadius: 'var(--radius-lg)' }}
      />
    </div>
  );
}

interface ChatMessageBubbleProps {
  message: ChatMessage;
  showRetry?: boolean;
  onRetry?: () => void;
  compact?: boolean;
}

export const ChatMessageBubble = React.memo(function ChatMessageBubble({
  message, showRetry, onRetry, compact,
}: ChatMessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ src: string; alt: string } | null>(null);
  const [showThinking, setShowThinking] = useState(false);
  const isUser = message.role === 'user';

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(message.content ?? '').then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => { /* clipboard API unavailable or denied */ });
  }, [message.content]);

  const renderedHtml = useMemo(
    () => message.content ? renderMarkdown(message.content) : '',
    [message.content],
  );

  return (
    <>
      {previewImage && (
        <ImagePreviewModal src={previewImage.src} alt={previewImage.alt} onClose={() => setPreviewImage(null)} />
      )}

      <div style={{
        display: 'flex', flexDirection: 'column', gap: '0.25rem',
        alignItems: isUser ? 'flex-end' : 'flex-start',
        maxWidth: compact ? '95%' : '85%',
        marginLeft: isUser ? 'auto' : undefined,
      }}>

        {/* Image thumbnails */}
        {message.images && message.images.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
            {message.images.map(img => (
              <div
                key={img.id}
                role="button"
                tabIndex={0}
                aria-label={`Preview image: ${img.filename ?? 'attachment'}`}
                style={{ position: 'relative', cursor: 'pointer' }}
                onClick={() => setPreviewImage({ src: `data:${img.mediaType};base64,${img.base64}`, alt: img.filename ?? 'Attached image' })}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPreviewImage({ src: `data:${img.mediaType};base64,${img.base64}`, alt: img.filename ?? 'Attached image' }); } }}
              >
                <img
                  src={`data:${img.mediaType};base64,${img.base64}`} alt={img.filename ?? 'Attached image'}
                  style={{
                    borderRadius: 'var(--radius-md)', maxWidth: compact ? '10rem' : '12.5rem',
                    maxHeight: compact ? '6.25rem' : '9.375rem', objectFit: 'cover',
                    border: '1px solid var(--border-subtle)',
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {/* File attachments */}
        {message.files && message.files.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            {message.files.map(file => (
              <div key={file.id} style={{
                display: 'flex', alignItems: 'center', gap: '0.5rem',
                padding: '0.25rem 0.5rem', borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-tertiary)', border: '1px solid var(--border-subtle)',
                fontSize: '0.625rem',
              }}>
                <span className="mono-text" style={{ color: 'var(--text-secondary)' }}>{file.filename}</span>
                {file.language && <span style={{ color: 'var(--text-tertiary)' }}>{file.language}</span>}
                <span style={{ color: 'var(--text-tertiary)' }}>{(file.sizeBytes / 1024).toFixed(1)}KB</span>
              </div>
            ))}
          </div>
        )}

        {/* Thinking block (assistant only) */}
        {!isUser && message.thinking && (
          <button
            onClick={() => setShowThinking(p => !p)}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.25rem',
              fontSize: '0.625rem', color: 'var(--text-tertiary)',
              background: 'transparent', border: 'none', cursor: 'pointer',
            }}
          >
            {showThinking ? 'v' : '>'} Reasoning ({Math.round(message.thinking.length / 4)} tokens)
          </button>
        )}
        {showThinking && message.thinking && (
          <div className="mono-text" style={{
            fontSize: '0.625rem', color: 'var(--text-tertiary)',
            maxHeight: '7.5rem', overflowY: 'auto', whiteSpace: 'pre-wrap',
            lineHeight: 1.6, padding: '0.25rem 0.5rem',
            borderRadius: 'var(--radius-sm)', background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-subtle)', width: '100%',
          }}>
            {message.thinking}
          </div>
        )}

        {/* Text content with markdown */}
        {message.content && (
          <div
            className={isUser ? 'bubble-user ui-text' : 'bubble-ai ai-text'}
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        )}

        {/* Action buttons (hover-revealed) */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: '0.25rem',
          opacity: 0, height: '1.25rem',
          transition: 'opacity var(--duration-fast) var(--ease-default)',
        }}
        className="chat-msg-actions"
        >
          <button
            onClick={handleCopy}
            style={{
              padding: '0.125rem', borderRadius: 'var(--radius-sm)',
              background: 'transparent', border: 'none', cursor: 'pointer',
              color: copied ? 'var(--accent-success)' : 'var(--text-tertiary)',
              fontSize: '0.6875rem',
            }}
            title="Copy message"
          >{copied ? 'Copied' : 'Copy'}</button>

          {showRetry && onRetry && (
            <button
              onClick={onRetry}
              style={{
                padding: '0.125rem', borderRadius: 'var(--radius-sm)',
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: 'var(--text-tertiary)', fontSize: '0.6875rem',
              }}
              title="Retry"
            >Retry</button>
          )}

          <time
            dateTime={message.timestamp ? new Date(message.timestamp).toISOString() : undefined}
            style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', marginLeft: '0.25rem' }}
          >
            {message.timestamp
              ? new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : ''}
          </time>
        </div>
      </div>
    </>
  );
});
