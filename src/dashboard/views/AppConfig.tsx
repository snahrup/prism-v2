import { useState, useEffect, useCallback, useRef, type CSSProperties } from 'react';
import { api } from '../lib/api-client';

// Keys that contain secrets — masked in display, shown as ******* unless editing
const SENSITIVE_KEY_PATTERNS = [
  'apikey', 'api_key', 'apitoken', 'api_token', 'secret', 'password',
  'token', 'credential', 'private', 'key',
];

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase().replace(/[-_.]/g, '');
  return SENSITIVE_KEY_PATTERNS.some(p => lower.includes(p));
}

interface ConfigEntry {
  key: string;
  value: unknown;
  editing: boolean;
  editValue: string;
}

export function AppConfig() {
  const [entries, setEntries] = useState<ConfigEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  // New entry form
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  // Unmount guard: prevent setState after unmount
  const mountedRef = useRef(true);
  // Track active timeouts for cleanup
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const showSaveStatus = useCallback((msg: string) => {
    setSaveStatus(msg);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setSaveStatus(null);
      saveTimerRef.current = null;
    }, 3000);
  }, []);

  const fetchConfig = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const data = await api.config.getAll();
      if (!mountedRef.current) return;

      // Guard: data.config may be null/undefined if backend returns empty
      const configObj = data?.config ?? {};
      const configEntries: ConfigEntry[] = Object.entries(configObj).map(([key, value]) => ({
        key,
        value,
        editing: false,
        editValue: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      }));
      setEntries(configEntries.sort((a, b) => a.key.localeCompare(b.key)));
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch config');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const handleEdit = (key: string) => {
    setEntries(prev =>
      prev.map(e => e.key === key ? { ...e, editing: true } : e)
    );
  };

  const handleCancel = (key: string) => {
    setEntries(prev =>
      prev.map(e => e.key === key ? {
        ...e,
        editing: false,
        editValue: typeof e.value === 'string' ? e.value : JSON.stringify(e.value, null, 2),
      } : e)
    );
  };

  const handleEditChange = (key: string, val: string) => {
    setEntries(prev =>
      prev.map(e => e.key === key ? { ...e, editValue: val } : e)
    );
  };

  const handleSave = async (key: string) => {
    const entry = entries.find(e => e.key === key);
    if (!entry) return;

    try {
      // Try to parse as JSON, fall back to string
      let parsedValue: unknown;
      try {
        parsedValue = JSON.parse(entry.editValue);
      } catch {
        parsedValue = entry.editValue;
      }

      await api.config.set(key, parsedValue);
      if (!mountedRef.current) return;

      showSaveStatus(`Saved "${key}"`);

      setEntries(prev =>
        prev.map(e => e.key === key ? { ...e, value: parsedValue, editing: false } : e)
      );
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to save');
    }
  };

  const handleAdd = async () => {
    if (!newKey.trim()) return;
    const trimmedKey = newKey.trim();

    try {
      let parsedValue: unknown;
      try {
        parsedValue = JSON.parse(newValue);
      } catch {
        parsedValue = newValue;
      }

      await api.config.set(trimmedKey, parsedValue);
      if (!mountedRef.current) return;

      setNewKey('');
      setNewValue('');
      setShowAdd(false);
      fetchConfig();
      showSaveStatus(`Added "${trimmedKey}"`);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to add config');
    }
  };

  return (
    <div style={{ maxWidth: '960px' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          App Config
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          {loading ? 'Loading...' : `${entries.length} configuration entries.`} Edit values in-place, changes take effect immediately.
        </p>
      </div>

      {/* Status messages */}
      {error && (
        <div style={{
          marginBottom: '1rem',
          padding: '0.625rem 1rem',
          background: 'var(--accent-error)',
          color: 'var(--text-inverse)',
          borderRadius: 'var(--radius-md)',
          fontSize: '0.875rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            style={{
              background: 'none', border: 'none', color: 'var(--text-inverse)',
              cursor: 'pointer', fontSize: '1rem', lineHeight: 1, padding: '0 0.25rem',
            }}
          >
            x
          </button>
        </div>
      )}
      {saveStatus && (
        <div style={{
          marginBottom: '1rem',
          padding: '0.625rem 1rem',
          background: 'var(--accent-success)',
          color: 'var(--text-inverse)',
          borderRadius: 'var(--radius-md)',
          fontSize: '0.875rem',
        }}>
          {saveStatus}
        </div>
      )}

      {/* Actions */}
      <div style={{ marginBottom: '1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
        <button
          onClick={() => fetchConfig(true)}
          disabled={refreshing}
          className="ui-text"
          style={{
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-secondary)',
            fontSize: '0.8125rem',
            cursor: refreshing ? 'not-allowed' : 'pointer',
            opacity: refreshing ? 0.6 : 1,
          }}
        >
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>

        <button
          onClick={() => setShowAdd(!showAdd)}
          className="ui-text"
          style={{
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            background: 'var(--accent-primary)',
            color: 'var(--text-inverse)',
            fontSize: '0.8125rem',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          {showAdd ? 'Cancel' : 'Add Entry'}
        </button>
      </div>

      {/* Add new entry form */}
      {showAdd && (
        <div className="prism-card" style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end' }}>
            <div style={{ flex: '0 0 200px' }}>
              <label className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', display: 'block', marginBottom: '0.25rem' }}>
                Key
              </label>
              <input
                type="text"
                value={newKey}
                onChange={e => setNewKey(e.target.value)}
                placeholder="config.key"
                className="mono-text"
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                }}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', display: 'block', marginBottom: '0.25rem' }}>
                Value (JSON or string)
              </label>
              <input
                type="text"
                value={newValue}
                onChange={e => setNewValue(e.target.value)}
                placeholder='value or {"json": true}'
                className="mono-text"
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                }}
              />
            </div>
            <button
              onClick={handleAdd}
              disabled={!newKey.trim()}
              style={{
                padding: '0.5rem 1rem',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: newKey.trim() ? 'var(--accent-success)' : 'var(--bg-tertiary)',
                color: newKey.trim() ? 'var(--text-inverse)' : 'var(--text-tertiary)',
                fontSize: '0.8125rem',
                fontWeight: 500,
                cursor: newKey.trim() ? 'pointer' : 'not-allowed',
              }}
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Config entries */}
      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem 0' }}>
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="prism-card" style={{ padding: '1rem 1.25rem', opacity: 0.5 }}>
              <div style={{ height: '0.8rem', width: `${120 + i * 30}px`, background: 'var(--bg-tertiary)', borderRadius: '4px', marginBottom: '0.5rem' }} />
              <div style={{ height: '0.8rem', width: `${200 + i * 20}px`, background: 'var(--bg-tertiary)', borderRadius: '4px' }} />
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>No configuration entries found.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {entries.map(entry => (
            <ConfigRow
              key={entry.key}
              entry={entry}
              sensitive={isSensitiveKey(entry.key)}
              onEdit={() => handleEdit(entry.key)}
              onCancel={() => handleCancel(entry.key)}
              onSave={() => handleSave(entry.key)}
              onChange={(val) => handleEditChange(entry.key, val)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── ConfigRow Component ─────────────────────────────────────────

const toggleBtnStyle: CSSProperties = {
  background: 'none',
  border: '1px solid var(--border-default)',
  borderRadius: 'var(--radius-sm)',
  color: 'var(--text-tertiary)',
  cursor: 'pointer',
  padding: '0.25rem 0.5rem',
  fontSize: '0.6875rem',
  lineHeight: 1,
  flexShrink: 0,
};

function ConfigRow({
  entry,
  sensitive,
  onEdit,
  onCancel,
  onSave,
  onChange,
}: {
  entry: ConfigEntry;
  sensitive: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  onChange: (val: string) => void;
}) {
  const [showSecret, setShowSecret] = useState(false);

  const rawValue = typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value);
  // Mask sensitive values when not editing — show only last 4 characters
  const displayValue = sensitive && !entry.editing && !showSecret && rawValue.length > 0
    ? `${'*'.repeat(Math.min(rawValue.length, 20))}${rawValue.length > 4 ? rawValue.slice(-4) : ''}`
    : rawValue;
  const isMultiline = rawValue.length > 80 || rawValue.includes('\n');

  return (
    <div className="prism-card" style={{ padding: '1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.375rem' }}>
            <span className="mono-text" style={{
              fontSize: '0.8125rem',
              fontWeight: 600,
              color: 'var(--accent-primary)',
            }}>
              {entry.key}
            </span>
            {sensitive && (
              <span className="mono-text" style={{
                fontSize: '0.625rem',
                color: 'var(--text-tertiary)',
                background: 'var(--bg-tertiary)',
                padding: '0.125rem 0.375rem',
                borderRadius: 'var(--radius-sm)',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}>
                sensitive
              </span>
            )}
          </div>

          {entry.editing ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {isMultiline ? (
                <textarea
                  value={entry.editValue}
                  onChange={e => onChange(e.target.value)}
                  className="mono-text"
                  rows={5}
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--accent-primary)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    resize: 'vertical',
                    outline: 'none',
                  }}
                />
              ) : (
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type={sensitive && !showSecret ? 'password' : 'text'}
                    value={entry.editValue}
                    onChange={e => onChange(e.target.value)}
                    className="mono-text"
                    style={{
                      flex: 1,
                      padding: '0.5rem 0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--accent-primary)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.8125rem',
                      outline: 'none',
                    }}
                  />
                  {sensitive && (
                    <button
                      type="button"
                      onClick={() => setShowSecret(s => !s)}
                      style={toggleBtnStyle}
                      title={showSecret ? 'Hide value' : 'Show value'}
                    >
                      {showSecret ? 'Hide' : 'Show'}
                    </button>
                  )}
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  onClick={onSave}
                  style={{
                    padding: '0.375rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    background: 'var(--accent-success)',
                    color: 'var(--text-inverse)',
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Save
                </button>
                <button
                  onClick={() => { onCancel(); setShowSecret(false); }}
                  style={{
                    padding: '0.375rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-default)',
                    background: 'transparent',
                    color: 'var(--text-secondary)',
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div
                className="mono-text"
                style={{
                  fontSize: '0.8125rem',
                  color: 'var(--text-secondary)',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: '100px',
                  overflow: 'auto',
                  flex: 1,
                }}
              >
                {displayValue}
              </div>
              {sensitive && rawValue.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSecret(s => !s)}
                  style={toggleBtnStyle}
                  title={showSecret ? 'Hide value' : 'Show value'}
                >
                  {showSecret ? 'Hide' : 'Show'}
                </button>
              )}
            </div>
          )}
        </div>

        {!entry.editing && (
          <button
            onClick={onEdit}
            style={{
              padding: '0.375rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-default)',
              background: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
              fontSize: '0.75rem',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Edit
          </button>
        )}
      </div>
    </div>
  );
}
