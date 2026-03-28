/**
 * EmailTemplatesView — Email template editor with live preview.
 *
 * CRUD for email templates with {{variable}} substitution.
 * Split-pane layout: template list (left), editor + preview (right).
 * Claude Cowork design system.
 */
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { EmailTemplate } from '../../shared/types';

interface Props {
  onBack: () => void;
}

const EMPTY_TEMPLATE: Readonly<{ name: string; subject: string; htmlBody: string }> = {
  name: '', subject: '', htmlBody: '',
};

export default function EmailTemplatesView({ onBack }: Props) {
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [selected, setSelected] = useState<EmailTemplate | null>(null);
  const [editing, setEditing] = useState<{ name: string; subject: string; htmlBody: string }>({ ...EMPTY_TEMPLATE });
  const [testVars, setTestVars] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ subject: string; htmlBody: string } | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewRef = useRef<HTMLIFrameElement>(null);

  // Refs to avoid stale closures in event subscriptions
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // Load templates
  useEffect(() => {
    window.prism.emailTemplates.getAll().then((raw) => {
      if (mountedRef.current) {
        setTemplates(raw as EmailTemplate[]);
      }
    }).catch(() => {});
  }, []);

  // Subscribe to real-time events — runs ONCE (no stale closure over `selected`)
  useEffect(() => {
    const d1 = window.prism.emailTemplates.onCreated((t) => {
      if (!mountedRef.current) return;
      setTemplates(prev => [t as EmailTemplate, ...prev]);
    });
    const d2 = window.prism.emailTemplates.onUpdated((t) => {
      if (!mountedRef.current) return;
      const tmpl = t as EmailTemplate;
      setTemplates(prev => prev.map(p => p.id === tmpl.id ? tmpl : p));
      // Use ref to avoid stale closure — no dependency on `selected`
      if (selectedRef.current?.id === tmpl.id) {
        setSelected(tmpl);
      }
    });
    const d3 = window.prism.emailTemplates.onDeleted((id) => {
      if (!mountedRef.current) return;
      setTemplates(prev => prev.filter(p => p.id !== id));
      if (selectedRef.current?.id === id) {
        setSelected(null);
        setEditing({ ...EMPTY_TEMPLATE });
        setDirty(false);
      }
    });
    return () => { d1(); d2(); d3(); };
  }, []); // stable — no dependency on `selected`

  // Extract variables from current editing state (memoized)
  const variables = useMemo(
    () => extractVars(editing.subject + ' ' + editing.htmlBody),
    [editing.subject, editing.htmlBody],
  );

  // Update preview when test vars change
  useEffect(() => {
    if (!selected && !isCreating) {
      setPreview(null);
      return;
    }
    // Local preview (no IPC needed)
    let subject = editing.subject;
    let htmlBody = editing.htmlBody;
    for (const [key, value] of Object.entries(testVars)) {
      // escapeRegExp guards against regex metacharacters in variable names
      const pattern = new RegExp(escapeRegExp(`{{${key}}}`), 'g');
      subject = subject.replace(pattern, value || `{{${key}}}`);
      htmlBody = htmlBody.replace(pattern, value || `{{${key}}}`);
    }
    setPreview({ subject, htmlBody });
  }, [editing, testVars, selected, isCreating]);

  // Write preview to iframe
  useEffect(() => {
    if (previewRef.current && preview) {
      const doc = previewRef.current.contentDocument;
      if (doc) {
        doc.open();
        doc.write(`<!DOCTYPE html><html><head><style>body{font-family:system-ui;font-size:14px;color:#2D2A26;margin:1rem;}</style></head><body>${preview.htmlBody || '<p style="color:#9C958E;">Template body will appear here...</p>'}</body></html>`);
        doc.close();
      }
    }
  }, [preview]);

  const handleSelect = useCallback((tmpl: EmailTemplate) => {
    if (dirty && !confirm('Discard unsaved changes?')) return;
    setSelected(tmpl);
    setEditing({ name: tmpl.name, subject: tmpl.subject, htmlBody: tmpl.htmlBody });
    setTestVars({});
    setDirty(false);
    setIsCreating(false);
    setError(null);
  }, [dirty]);

  const handleNew = useCallback(() => {
    if (dirty && !confirm('Discard unsaved changes?')) return;
    setSelected(null);
    setEditing({ name: 'New Template', subject: '', htmlBody: '' });
    setTestVars({});
    setDirty(true);
    setIsCreating(true);
    setError(null);
  }, [dirty]);

  const handleSave = useCallback(async () => {
    if (!editing.name.trim()) {
      setError('Template name is required');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (isCreating) {
        const created = await window.prism.emailTemplates.create(editing) as EmailTemplate;
        if (!mountedRef.current) return;
        setSelected(created);
        setIsCreating(false);
      } else if (selected) {
        await window.prism.emailTemplates.update(selected.id, editing);
        if (!mountedRef.current) return;
      }
      setDirty(false);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, [editing, isCreating, selected]);

  const handleDelete = useCallback(async () => {
    if (!selected) return;
    if (!confirm(`Delete "${selected.name}"?`)) return;
    try {
      await window.prism.emailTemplates.delete(selected.id);
      if (!mountedRef.current) return;
      setSelected(null);
      setEditing({ ...EMPTY_TEMPLATE });
      setDirty(false);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  }, [selected]);

  const updateField = (field: 'name' | 'subject' | 'htmlBody', value: string) => {
    setEditing(prev => ({ ...prev, [field]: value }));
    setDirty(true);
  };

  return (
    <div className="prism-grid-bg gs-page-enter" style={{ padding: '1.5rem', height: '100%', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexShrink: 0 }}>
        <button
          onClick={onBack}
          className="ui-text"
          style={{
            padding: '0.375rem 0.5rem', borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)', background: 'transparent',
            color: 'var(--text-secondary)', cursor: 'pointer',
            fontSize: '0.75rem', fontFamily: 'var(--font-ui)',
          }}
        >
          Back
        </button>
        <div style={{ flex: 1 }}>
          <h1 className="ui-text" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Email Templates
          </h1>
          <p className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
            Create reusable email templates with {'{{variable}}'} placeholders.
          </p>
        </div>
        <button
          onClick={handleNew}
          style={{
            padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-md)',
            border: 'none', cursor: 'pointer',
            background: 'var(--accent-primary)', color: 'var(--text-inverse)',
            fontSize: '0.75rem', fontWeight: 500, fontFamily: 'var(--font-ui)',
          }}
        >
          + New Template
        </button>
      </div>

      {error && (
        <div style={{
          padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)',
          background: 'color-mix(in srgb, var(--accent-error) 10%, transparent)', border: '1px solid var(--accent-error)',
          fontSize: '0.75rem', color: 'var(--accent-error)',
        }}>
          {error}
        </div>
      )}

      {/* Main layout */}
      <div style={{ flex: 1, display: 'flex', gap: '1rem', minHeight: 0 }}>
        {/* Template list */}
        <div style={{ width: '14rem', flexShrink: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {templates.length === 0 && !isCreating && (
            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.8125rem' }}>
              No templates yet. Click "+ New Template" to create one.
            </div>
          )}
          {templates.map((tmpl, idx) => (
            <button
              key={tmpl.id}
              onClick={() => handleSelect(tmpl)}
              className="prism-card gs-stagger-row gs-row-hover"
              style={{
                padding: '0.5rem 0.75rem', textAlign: 'left', cursor: 'pointer', width: '100%',
                border: selected?.id === tmpl.id ? '1px solid var(--accent-primary)' : '1px solid transparent',
                '--i': Math.min(idx, 14),
              } as React.CSSProperties}
            >
              <div className="ui-text" style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                {tmpl.name}
              </div>
              <div className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>
                {tmpl.variables.length} variable{tmpl.variables.length !== 1 ? 's' : ''} · {timeAgo(tmpl.updated)}
              </div>
            </button>
          ))}
        </div>

        {/* Editor + Preview */}
        {(selected || isCreating) ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.75rem', minHeight: 0 }}>
            {/* Template name */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input
                value={editing.name}
                onChange={(e) => updateField('name', e.target.value)}
                placeholder="Template name..."
                className="ui-text"
                style={{
                  flex: 1, padding: '0.375rem 0.5rem', borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)', fontSize: '0.875rem', fontWeight: 500,
                }}
              />
              <button
                onClick={handleSave}
                disabled={saving || !dirty}
                style={{
                  padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-sm)',
                  border: 'none', cursor: saving || !dirty ? 'default' : 'pointer',
                  background: dirty ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
                  color: dirty ? 'var(--text-inverse)' : 'var(--text-tertiary)',
                  fontSize: '0.75rem', fontWeight: 500, fontFamily: 'var(--font-ui)',
                  opacity: saving ? 0.7 : 1,
                }}
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
              {selected && (
                <button
                  onClick={handleDelete}
                  style={{
                    padding: '0.375rem 0.5rem', borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--accent-error)', background: 'transparent',
                    color: 'var(--accent-error)', cursor: 'pointer',
                    fontSize: '0.75rem', fontFamily: 'var(--font-ui)',
                  }}
                >
                  Delete
                </button>
              )}
            </div>

            {/* Subject line */}
            <input
              value={editing.subject}
              onChange={(e) => updateField('subject', e.target.value)}
              placeholder="Subject: e.g. Weekly Update — {{date}}"
              className="mono-text"
              style={{
                padding: '0.375rem 0.5rem', borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-secondary)',
                color: 'var(--text-primary)', fontSize: '0.8125rem',
              }}
            />

            {/* Split pane: editor + preview */}
            <div style={{ flex: 1, display: 'flex', gap: '0.75rem', minHeight: 0 }}>
              {/* HTML Editor */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <div className="mono-text" style={{
                  fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase',
                  letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: '0.25rem',
                }}>HTML Body</div>
                <textarea
                  value={editing.htmlBody}
                  onChange={(e) => updateField('htmlBody', e.target.value)}
                  placeholder="<p>Hello {{name}},</p><p>Here is your weekly update...</p>"
                  className="mono-text"
                  style={{
                    flex: 1, padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)', background: 'var(--bg-secondary)',
                    color: 'var(--text-primary)', fontSize: '0.75rem', lineHeight: 1.5,
                    resize: 'none', fontFamily: 'var(--font-mono)',
                  }}
                />
              </div>

              {/* Preview */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <div className="mono-text" style={{
                  fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase',
                  letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: '0.25rem',
                }}>Preview</div>
                {preview && (
                  <div className="mono-text" style={{
                    fontSize: '0.6875rem', color: 'var(--text-secondary)',
                    marginBottom: '0.25rem', padding: '0.25rem 0.5rem',
                    background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
                  }}>
                    Subject: {preview.subject || '(empty)'}
                  </div>
                )}
                <iframe
                  ref={previewRef}
                  title="Template Preview"
                  sandbox="allow-same-origin"
                  style={{
                    flex: 1, borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                  }}
                />
              </div>
            </div>

            {/* Variables panel */}
            {variables.length > 0 && (
              <div style={{
                display: 'flex', flexWrap: 'wrap', gap: '0.375rem',
                padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-tertiary)', flexShrink: 0,
              }}>
                <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', alignSelf: 'center' }}>
                  Variables:
                </span>
                {variables.map(v => (
                  <input
                    key={v}
                    placeholder={`{{${v}}}`}
                    value={testVars[v] || ''}
                    onChange={(e) => setTestVars(prev => ({ ...prev, [v]: e.target.value }))}
                    className="mono-text"
                    style={{
                      padding: '0.25rem 0.375rem', borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-subtle)', background: 'var(--bg-secondary)',
                      color: 'var(--text-primary)', fontSize: '0.6875rem', width: '8rem',
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="prism-panel" style={{
            flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <span className="ai-text" style={{ fontSize: '0.9375rem', color: 'var(--text-tertiary)', textAlign: 'center' }}>
              Select a template or create a new one
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────

function extractVars(text: string): string[] {
  const vars = new Set<string>();
  const regex = /\{\{(\w+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    vars.add(match[1]);
  }
  return [...vars].sort();
}

/** Escape special regex characters in a string for safe use in `new RegExp(...)`. */
function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}
