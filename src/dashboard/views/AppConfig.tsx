import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../lib/api-client';

interface ConfigEntry {
  key: string;
  value: unknown;
  editing: boolean;
  editValue: string;
}

export function AppConfig() {
  const [entries, setEntries] = useState<ConfigEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  // New entry form
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const fetchConfig = useCallback(async () => {
    try {
      const data = await api.config.getAll();
      const configEntries: ConfigEntry[] = Object.entries(data.config).map(([key, value]) => ({
        key,
        value,
        editing: false,
        editValue: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      }));
      setEntries(configEntries.sort((a, b) => a.key.localeCompare(b.key)));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to fetch config');
    } finally {
      setLoading(false);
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
      setSaveStatus(`Saved "${key}"`);
      setTimeout(() => setSaveStatus(null), 3000);

      setEntries(prev =>
        prev.map(e => e.key === key ? { ...e, value: parsedValue, editing: false } : e)
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save');
    }
  };

  const handleAdd = async () => {
    if (!newKey.trim()) return;

    try {
      let parsedValue: unknown;
      try {
        parsedValue = JSON.parse(newValue);
      } catch {
        parsedValue = newValue;
      }

      await api.config.set(newKey.trim(), parsedValue);
      setNewKey('');
      setNewValue('');
      setShowAdd(false);
      fetchConfig();
      setSaveStatus(`Added "${newKey.trim()}"`);
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (e) {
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
          {entries.length} configuration entries. Edit values in-place, changes take effect immediately.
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
        }}>
          {error}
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
      <div style={{ marginBottom: '1.25rem', display: 'flex', gap: '0.75rem' }}>
        <button
          onClick={fetchConfig}
          className="ui-text"
          style={{
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-elevated)',
            color: 'var(--text-secondary)',
            fontSize: '0.8125rem',
            cursor: 'pointer',
          }}
        >
          Refresh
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
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>Loading config...</div>
      ) : entries.length === 0 ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>No configuration entries found.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {entries.map(entry => (
            <ConfigRow
              key={entry.key}
              entry={entry}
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

function ConfigRow({
  entry,
  onEdit,
  onCancel,
  onSave,
  onChange,
}: {
  entry: ConfigEntry;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  onChange: (val: string) => void;
}) {
  const displayValue = typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value);
  const isMultiline = displayValue.length > 80 || displayValue.includes('\n');

  return (
    <div className="prism-card" style={{ padding: '1rem 1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="mono-text" style={{
            fontSize: '0.8125rem',
            fontWeight: 600,
            color: 'var(--accent-primary)',
            marginBottom: '0.375rem',
          }}>
            {entry.key}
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
                <input
                  type="text"
                  value={entry.editValue}
                  onChange={e => onChange(e.target.value)}
                  className="mono-text"
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--accent-primary)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    outline: 'none',
                  }}
                />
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
                  onClick={onCancel}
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
            <div
              className="mono-text"
              style={{
                fontSize: '0.8125rem',
                color: 'var(--text-secondary)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                maxHeight: '100px',
                overflow: 'auto',
              }}
            >
              {displayValue}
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
