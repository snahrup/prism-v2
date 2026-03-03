/**
 * SettingsView — API key configuration and preferences.
 *
 * v2: Uses design-system prism-card, prism-panel, agent-dot classes.
 * Calls window.prism.settings.get/save instead of legacy window.prism.getSettings/saveSettings.
 */
import { useState, useEffect } from 'react';

interface AudioDevice {
  deviceId: string;
  label: string;
}

interface Props {
  onSaved: () => void;
}

export function SettingsView({ onSaved }: Props) {
  const [deepgramKey, setDeepgramKey] = useState('');
  const [notionKey, setNotionKey] = useState('');
  const [notionPageId, setNotionPageId] = useState('922e3213037841e38a1434be1ded9c44');
  const [selectedMic, setSelectedMic] = useState('');
  const [micDevices, setMicDevices] = useState<AudioDevice[]>([]);
  const [saving, setSaving] = useState(false);
  const [jiraBaseUrl, setJiraBaseUrl] = useState('');
  const [jiraEmail, setJiraEmail] = useState('');
  const [jiraApiToken, setJiraApiToken] = useState('');
  const [jiraDefaultProject, setJiraDefaultProject] = useState('');
  const [jiraTestLoading, setJiraTestLoading] = useState(false);
  const [jiraConnStatus, setJiraConnStatus] = useState<{ connected: boolean; error?: string } | null>(null);

  useEffect(() => {
    window.prism.settings.get().then((s: Record<string, unknown>) => {
      if (s.deepgramApiKey) setDeepgramKey(s.deepgramApiKey as string);
      if (s.notionApiKey) setNotionKey(s.notionApiKey as string);
      if (s.notionFeedPageId) setNotionPageId(s.notionFeedPageId as string);
      if (s.selectedMicDeviceId) setSelectedMic(s.selectedMicDeviceId as string);
      if (s.jiraBaseUrl) setJiraBaseUrl(s.jiraBaseUrl as string);
      if (s.jiraEmail) setJiraEmail(s.jiraEmail as string);
      if (s.jiraApiToken) setJiraApiToken(s.jiraApiToken as string);
      if (s.jiraDefaultProject) setJiraDefaultProject(s.jiraDefaultProject as string);
    });
    enumerateMics();
  }, []);

  async function enumerateMics() {
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      tempStream.getTracks().forEach((t) => t.stop());
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput').map((d) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${d.deviceId.slice(0, 8)}`,
      }));
      setMicDevices(mics);
    } catch (err) {
      console.error('[Settings] Failed to enumerate mics:', err);
    }
  }

  const save = async () => {
    setSaving(true);
    try {
      await window.prism.settings.set({
        deepgramApiKey: deepgramKey,
        notionApiKey: notionKey,
        notionFeedPageId: notionPageId,
        selectedMicDeviceId: selectedMic || undefined,
        jiraBaseUrl: jiraBaseUrl || undefined,
        jiraEmail: jiraEmail || undefined,
        jiraApiToken: jiraApiToken || undefined,
        jiraDefaultProject: jiraDefaultProject || undefined,
      } as Record<string, unknown>);
      onSaved();
    } catch (err: unknown) {
      console.error('[Settings] Save failed:', err);
    } finally {
      setSaving(false);
    }
  };

  const cardStyle: React.CSSProperties = {
    borderRadius: 'var(--radius-md)',
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-subtle)',
    padding: 'var(--space-lg)',
    marginBottom: 'var(--space-md)',
  };

  const inputStyle: React.CSSProperties = {
    width: '100%', padding: '0.5rem 0.75rem',
    borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-default)',
    background: 'var(--bg-primary)', color: 'var(--text-primary)',
    fontSize: '0.875rem', fontFamily: 'var(--font-ui)',
    outline: 'none',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block', fontSize: '0.8125rem', fontWeight: 500,
    color: 'var(--text-primary)', marginBottom: '0.25rem',
  };

  const hintStyle: React.CSSProperties = {
    fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: '0.25rem',
  };

  return (
    <div className="prism-grid-bg" style={{
      maxWidth: '40rem', padding: 'var(--space-lg)',
      display: 'flex', flexDirection: 'column', gap: 'var(--space-md)',
    }}>
      <h1 className="ui-text" style={{
        fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)',
        marginBottom: 'var(--space-sm)',
      }}>Settings</h1>

      {/* Audio */}
      <div style={cardStyle}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Audio
        </h2>
        <div style={{ marginBottom: 'var(--space-sm)' }}>
          <label className="ui-text" style={labelStyle}>Microphone</label>
          <select
            value={selectedMic || '__default__'}
            onChange={(e) => setSelectedMic(e.target.value === '__default__' ? '' : e.target.value)}
            className="ui-text"
            style={inputStyle}
          >
            <option value="__default__">System Default</option>
            {micDevices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="ui-text" style={labelStyle}>Deepgram API Key</label>
          <input
            type="password" value={deepgramKey}
            onChange={(e) => setDeepgramKey(e.target.value)}
            placeholder="Your Deepgram API key"
            style={inputStyle}
          />
          <p className="ui-text" style={hintStyle}>Real-time speech-to-text. Free $200 credit at console.deepgram.com</p>
        </div>
      </div>

      {/* Notion */}
      <div style={cardStyle}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Notion
        </h2>
        <div style={{ marginBottom: 'var(--space-sm)' }}>
          <label className="ui-text" style={labelStyle}>API Key</label>
          <input
            type="password" value={notionKey}
            onChange={(e) => setNotionKey(e.target.value)}
            placeholder="ntn_..."
            style={inputStyle}
          />
        </div>
        <div>
          <label className="ui-text" style={labelStyle}>Feed Page ID</label>
          <input
            type="text" value={notionPageId}
            onChange={(e) => setNotionPageId(e.target.value)}
            placeholder="922e3213037841e38a1434be1ded9c44"
            style={inputStyle}
          />
        </div>
      </div>

      {/* Jira */}
      <div style={cardStyle}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Jira
        </h2>
        <div style={{ marginBottom: 'var(--space-sm)' }}>
          <label className="ui-text" style={labelStyle}>Instance URL</label>
          <input
            type="text" value={jiraBaseUrl}
            onChange={(e) => setJiraBaseUrl(e.target.value)}
            placeholder="https://yourcompany.atlassian.net"
            style={inputStyle}
          />
        </div>
        <div style={{ marginBottom: 'var(--space-sm)' }}>
          <label className="ui-text" style={labelStyle}>Email</label>
          <input
            type="email" value={jiraEmail}
            onChange={(e) => setJiraEmail(e.target.value)}
            placeholder="steve@company.com"
            style={inputStyle}
          />
        </div>
        <div style={{ marginBottom: 'var(--space-sm)' }}>
          <label className="ui-text" style={labelStyle}>API Token</label>
          <input
            type="password" value={jiraApiToken}
            onChange={(e) => setJiraApiToken(e.target.value)}
            placeholder="Your Atlassian API token"
            style={inputStyle}
          />
          <p className="ui-text" style={hintStyle}>Generate at id.atlassian.com/manage-profile/security/api-tokens</p>
        </div>
        <div style={{ marginBottom: 'var(--space-sm)' }}>
          <label className="ui-text" style={labelStyle}>Default Project Key</label>
          <input
            type="text" value={jiraDefaultProject}
            onChange={(e) => setJiraDefaultProject(e.target.value)}
            placeholder="PROJECT"
            style={inputStyle}
          />
        </div>
        {jiraConnStatus && (
          <div style={{
            padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)',
            background: jiraConnStatus.connected ? 'rgba(107, 143, 113, 0.1)' : 'rgba(184, 92, 92, 0.1)',
            color: jiraConnStatus.connected ? 'var(--accent-success)' : 'var(--accent-error)',
            fontSize: '0.875rem', marginBottom: 'var(--space-sm)',
          }}>
            {jiraConnStatus.connected ? 'Connected' : jiraConnStatus.error || 'Connection failed'}
          </div>
        )}
      </div>

      {/* Save */}
      <button
        onClick={save}
        disabled={saving || !deepgramKey}
        className="ui-text"
        style={{
          width: '100%', padding: '0.75rem',
          borderRadius: 'var(--radius-sm)',
          background: saving || !deepgramKey ? 'var(--bg-tertiary)' : 'var(--accent-primary)',
          color: saving || !deepgramKey ? 'var(--text-tertiary)' : 'white',
          border: 'none', cursor: saving || !deepgramKey ? 'not-allowed' : 'pointer',
          fontSize: '0.875rem', fontWeight: 500,
        }}
      >
        {saving ? 'Saving...' : 'Save Settings'}
      </button>
    </div>
  );
}

export default SettingsView;
