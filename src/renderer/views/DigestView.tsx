/**
 * DigestView — Session digest with pipeline progress and export.
 *
 * v2: Claude Cowork design system. prism-card for digest content,
 * ai-text for rendered digest markdown.
 */
import { useCallback } from 'react';
import type { TranscriptEntry } from '@shared/types';
import type { PipelineStep } from '../hooks/useDigest';
import { renderMarkdown } from '../lib/markdown';

interface Props {
  digestText: string;
  isDigesting: boolean;
  transcript: TranscriptEntry[];
  pipeline: PipelineStep[];
  onBack: () => void;
}

export function DigestView({ digestText, isDigesting, transcript, pipeline, onBack }: Props) {
  const handleCopyDigest = useCallback(() => {
    if (digestText) navigator.clipboard.writeText(digestText);
  }, [digestText]);

  const handleExportMd = useCallback(() => {
    if (!digestText) return;
    const blob = new Blob([digestText], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prism-digest-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [digestText]);

  return (
    <div className="prism-grid-bg gs-page-enter" style={{
      display: 'flex', flexDirection: 'column',
      padding: 'var(--space-lg)', height: '100%', gap: 'var(--space-md)',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        paddingBottom: 'var(--space-sm)',
        borderBottom: '1px solid var(--border-subtle)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
          <button
            onClick={onBack}
            className="ui-text"
            style={{
              padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-tertiary)', color: 'var(--text-secondary)',
              border: '1px solid var(--border-subtle)', cursor: 'pointer',
              fontSize: '0.75rem',
            }}
          >Back</button>
          <span className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Session Digest
          </span>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-xs)' }}>
          <button
            onClick={handleCopyDigest}
            disabled={!digestText}
            className="ui-text"
            style={{
              padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-sm)',
              background: digestText ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
              color: digestText ? 'white' : 'var(--text-tertiary)',
              border: 'none', cursor: digestText ? 'pointer' : 'not-allowed',
              fontSize: '0.75rem',
            }}
          >Copy</button>
          <button
            onClick={handleExportMd}
            disabled={!digestText}
            className="ui-text"
            style={{
              padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-sm)',
              background: digestText ? 'var(--bg-tertiary)' : 'var(--bg-tertiary)',
              color: digestText ? 'var(--text-secondary)' : 'var(--text-tertiary)',
              border: '1px solid var(--border-subtle)', cursor: digestText ? 'pointer' : 'not-allowed',
              fontSize: '0.75rem',
            }}
          >Export .md</button>
        </div>
      </div>

      {/* Pipeline progress */}
      {pipeline.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xs)' }}>
          {pipeline.map((step, i) => (
            <div key={i} className="gs-stagger-row" style={{
              display: 'flex', alignItems: 'center', gap: 'var(--space-sm)',
              padding: 'var(--space-xs) var(--space-sm)',
              borderRadius: 'var(--radius-sm)',
              background: step.status === 'running' ? 'var(--accent-primary-muted)' : 'transparent',
              '--i': Math.min(i, 14),
            } as React.CSSProperties}>
              <span className={`agent-dot ${
                step.status === 'done' ? 'healthy' :
                step.status === 'running' ? 'degraded active' :
                step.status === 'failed' ? 'unhealthy' : 'stopped'
              }`} />
              <span className="ui-text" style={{
                fontSize: '0.75rem', fontWeight: 500,
                color: step.status === 'running' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}>
                {step.label}
              </span>
              <span className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                {step.desc}
              </span>
              {step.detail && (
                <span className="mono-text" style={{
                  fontSize: '0.625rem', color: 'var(--text-tertiary)', marginLeft: 'auto',
                }}>
                  {step.detail}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Digest content */}
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {isDigesting && !digestText && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            height: '100%', color: 'var(--text-tertiary)',
          }}>
            <span className="ui-text" style={{ fontStyle: 'italic' }}>Generating digest...</span>
          </div>
        )}

        {digestText && (
          <div className="prism-card ai-text gs-stagger-card" style={{
            padding: 'var(--space-lg)',
            '--i': 0,
          } as React.CSSProperties}>
            <div dangerouslySetInnerHTML={{ __html: renderMarkdown(digestText) }} />
          </div>
        )}

        {!isDigesting && !digestText && (
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'center', height: '100%', gap: 'var(--space-sm)',
          }}>
            <span className="ui-text gs-float" style={{ fontSize: '1.5rem', color: 'var(--text-tertiary)', display: 'block', marginBottom: 'var(--space-xs)' }}>
              📋
            </span>
            <span className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)' }}>
              No digest yet. Click "Stop Session" to generate one,
              or it will be generated automatically.
            </span>
            <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              {transcript.filter(e => e.isFinal).length} transcript entries available
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default DigestView;
