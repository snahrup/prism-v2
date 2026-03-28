/**
 * SettingsView — API key configuration and preferences.
 *
 * v2: Uses design-system prism-card, prism-panel, agent-dot classes.
 * Calls window.prism.settings.get/save instead of legacy window.prism.getSettings/saveSettings.
 */
import { useState, useEffect, useRef, useCallback } from 'react';

interface AudioDevice {
  deviceId: string;
  label: string;
}

interface Props {
  onSaved: () => void;
}

export function SettingsView({ onSaved }: Props) {
  // ── Unmount guard ──
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // ── Timer refs for cleanup ──
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    };
  }, []);

  // Audio
  const [deepgramKey, setDeepgramKey] = useState('');
  const [selectedMic, setSelectedMic] = useState('');
  const [micDevices, setMicDevices] = useState<AudioDevice[]>([]);
  const [elevenLabsKey, setElevenLabsKey] = useState('');
  const [elevenLabsAgentId, setElevenLabsAgentId] = useState('');

  // Notion
  const [notionKey, setNotionKey] = useState('');
  const [notionPageId, setNotionPageId] = useState('');

  // Jira
  const [jiraBaseUrl, setJiraBaseUrl] = useState('');
  const [jiraEmail, setJiraEmail] = useState('');
  const [jiraApiToken, setJiraApiToken] = useState('');
  const [jiraDefaultProject, setJiraDefaultProject] = useState('');

  // Vision
  const [visionEnabled, setVisionEnabled] = useState(false);

  // Outlook
  const [outlookTenantId, setOutlookTenantId] = useState('');
  const [outlookClientId, setOutlookClientId] = useState('');

  // Show/hide toggles for secret fields
  const [showDeepgramKey, setShowDeepgramKey] = useState(false);
  const [showElevenLabsKey, setShowElevenLabsKey] = useState(false);
  const [showNotionKey, setShowNotionKey] = useState(false);
  const [showJiraToken, setShowJiraToken] = useState(false);

  // Auth state
  const [authStatus, setAuthStatus] = useState<'checking' | 'active' | 'expired' | 'missing' | 'error'>('checking');
  const [authMessage, setAuthMessage] = useState('Checking...');
  const [authExpiry, setAuthExpiry] = useState<string | null>(null);
  const [reauthenticating, setReauthenticating] = useState(false);

  // UI state
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const checkAuth = useCallback(async () => {
    try {
      setAuthStatus('checking');
      const result = await window.prism.auth.status();
      if (!mountedRef.current) return;
      setAuthStatus(result.status as typeof authStatus);
      setAuthMessage(result.message);
      if (result.expiresAt) {
        setAuthExpiry(new Date(result.expiresAt).toLocaleDateString());
      }
    } catch {
      if (!mountedRef.current) return;
      setAuthStatus('error');
      setAuthMessage('Failed to check auth status');
    }
  }, []);

  const handleReauth = useCallback(async () => {
    setReauthenticating(true);
    try {
      const result = await window.prism.auth.reauth();
      if (!mountedRef.current) return;
      if (result.success) {
        await checkAuth();
      } else {
        setAuthStatus('error');
        setAuthMessage(result.error || 'Re-authentication failed');
      }
    } catch {
      if (!mountedRef.current) return;
      setAuthStatus('error');
      setAuthMessage('Re-authentication failed');
    } finally {
      if (mountedRef.current) setReauthenticating(false);
    }
  }, [checkAuth]);

  const enumerateMics = useCallback(async () => {
    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      tempStream.getTracks().forEach((t) => t.stop());
      if (!mountedRef.current) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (!mountedRef.current) return;
      const mics = devices.filter((d) => d.kind === 'audioinput').map((d) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${d.deviceId.slice(0, 8)}`,
      }));
      setMicDevices(mics);
    } catch (err) {
      console.error('[Settings] Failed to enumerate mics:', err);
    }
  }, []);

  // ── Load settings + enumerate mics on mount ──
  useEffect(() => {
    let cancelled = false;
    window.prism.settings.get().then((s: Record<string, unknown>) => {
      if (cancelled) return;
      console.log('[Settings] Loaded settings:', Object.keys(s));
      if (s.deepgramApiKey) setDeepgramKey(s.deepgramApiKey as string);
      if (s.notionApiKey) setNotionKey(s.notionApiKey as string);
      if (s.notionFeedPageId) setNotionPageId(s.notionFeedPageId as string);
      if (s.selectedMicDeviceId) setSelectedMic(s.selectedMicDeviceId as string);
      if (s.jiraBaseUrl) setJiraBaseUrl(s.jiraBaseUrl as string);
      if (s.jiraEmail) setJiraEmail(s.jiraEmail as string);
      if (s.jiraApiToken) setJiraApiToken(s.jiraApiToken as string);
      if (s.jiraDefaultProject) setJiraDefaultProject(s.jiraDefaultProject as string);
      if (s.elevenLabsApiKey) setElevenLabsKey(s.elevenLabsApiKey as string);
      if (s.elevenLabsAgentId) setElevenLabsAgentId(s.elevenLabsAgentId as string);
      if (typeof s.visionEnabled === 'boolean') setVisionEnabled(s.visionEnabled);
      if (s.outlookTenantId) setOutlookTenantId(s.outlookTenantId as string);
      if (s.outlookClientId) setOutlookClientId(s.outlookClientId as string);
      setLoaded(true);
    }).catch((err: unknown) => {
      if (cancelled) return;
      console.error('[Settings] Failed to load:', err);
      setLoadError(err instanceof Error ? err.message : String(err));
      setLoaded(true);
    });
    enumerateMics();
    checkAuth();
    return () => { cancelled = true; };
  }, [enumerateMics, checkAuth]);

  const save = useCallback(async () => {
    setSaving(true);
    setSaveStatus('idle');
    // Clear any pending status-reset timers
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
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
        elevenLabsApiKey: elevenLabsKey || undefined,
        elevenLabsAgentId: elevenLabsAgentId || undefined,
        visionEnabled,
        outlookTenantId: outlookTenantId || undefined,
        outlookClientId: outlookClientId || undefined,
      } as Record<string, unknown>);
      if (!mountedRef.current) return;
      setSaveStatus('saved');
      onSaved();
      saveTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setSaveStatus('idle');
      }, 3000);
    } catch (err: unknown) {
      console.error('[Settings] Save failed:', err);
      if (!mountedRef.current) return;
      setSaveStatus('error');
      errorTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setSaveStatus('idle');
      }, 5000);
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }, [
    deepgramKey, notionKey, notionPageId, selectedMic,
    jiraBaseUrl, jiraEmail, jiraApiToken, jiraDefaultProject,
    elevenLabsKey, elevenLabsAgentId, visionEnabled,
    outlookTenantId, outlookClientId, onSaved,
  ]);

  const cardStyle: React.CSSProperties = {
    borderRadius: 'var(--radius-md)',
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border-subtle)',
    padding: 'var(--space-lg)',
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

  const fieldGap: React.CSSProperties = { marginBottom: 'var(--space-sm)' };

  const toggleBtnStyle: React.CSSProperties = {
    background: 'none',
    border: '1px solid var(--border-default)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-tertiary)',
    cursor: 'pointer',
    padding: '0.375rem 0.625rem',
    fontSize: '0.75rem',
    lineHeight: 1,
    flexShrink: 0,
    fontFamily: 'var(--font-ui)',
  };

  // ── Anti-flash: show skeleton while loading ──
  if (!loaded) {
    return (
      <div className="prism-grid-bg" style={{
        maxWidth: '40rem', padding: 'var(--space-lg) var(--space-lg) 3rem',
        display: 'flex', flexDirection: 'column', gap: 'var(--space-md)',
        height: '100%', overflowY: 'auto',
      }}>
        <h1 className="ui-text" style={{
          fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)',
          marginBottom: 'var(--space-sm)',
        }}>Settings</h1>
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flex: 1, color: 'var(--text-tertiary)',
        }}>
          <span className="ui-text" style={{ fontSize: '0.875rem', animation: 'pulse 2s infinite' }}>
            Loading settings...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="prism-grid-bg gs-page-enter" style={{
      maxWidth: '40rem', padding: 'var(--space-lg) var(--space-lg) 3rem',
      display: 'flex', flexDirection: 'column', gap: 'var(--space-md)',
      height: '100%', overflowY: 'auto',
    }}>
      <h1 className="ui-text" style={{
        fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)',
        marginBottom: 'var(--space-sm)',
      }}>Settings</h1>

      {/* ── Authentication ── */}
      <div className="gs-stagger-card" style={{ ...cardStyle, '--i': 0 } as React.CSSProperties}>
        <h2 className="ui-text" style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 'var(--space-sm)' }}>
          Authentication
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {/* Status icon */}
          <div style={{
            width: '2rem', height: '2rem', borderRadius: '50%', flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: authStatus === 'active' ? 'rgba(107, 143, 113, 0.15)'
              : authStatus === 'expired' ? 'rgba(212, 168, 67, 0.15)'
              : authStatus === 'checking' ? 'var(--bg-tertiary)'
              : 'rgba(184, 92, 92, 0.15)',
            fontSize: '0.875rem',
          }}>
            {authStatus === 'active' ? '✓' : authStatus === 'checking' ? '⟳' : authStatus === 'expired' ? '!' : '✕'}
          </div>

          {/* Info */}
          <div style={{ flex: 1 }}>
            <div className="ui-text" style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {authStatus === 'active' ? 'Claude Max (OAuth)' : authStatus === 'expired' ? 'Token Expired' : authStatus === 'checking' ? 'Checking...' : 'Not Authenticated'}
            </div>
            <div className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              {authStatus === 'active' && authExpiry ? `max subscription · expires ${authExpiry}` : authMessage}
            </div>
          </div>

          {/* Status badge */}
          <span className="mono-text" style={{
            fontSize: '0.6875rem', fontWeight: 600,
            color: authStatus === 'active' ? 'var(--accent-success, #6b8f71)' : authStatus === 'expired' ? 'var(--accent-warning, #d4a843)' : 'var(--accent-error, #b85c5c)',
          }}>
            {authStatus === 'active' ? '● Running' : authStatus === 'expired' ? '● Expired' : authStatus === 'checking' ? '○ Checking' : '● Disconnected'}
          </span>

          {/* Re-check / Re-auth button */}
          <button
            onClick={authStatus === 'active' ? checkAuth : handleReauth}
            disabled={reauthenticating || authStatus === 'checking'}
            style={{
              padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-default)',
              background: 'none', cursor: reauthenticating ? 'wait' : 'pointer',
              fontSize: '0.75rem', fontWeight: 500, fontFamily: 'var(--font-ui)',
              color: authStatus === 'active' ? 'var(--text-secondary)' : 'var(--accent-primary)',
              opacity: reauthenticating || authStatus === 'checking' ? 0.5 : 1,
            }}
          >
            {reauthenticating ? 'Authenticating...' : authStatus === 'active' ? '↻ Re-check' : '↻ Authenticate'}
          </button>
        </div>
      </div>

      {loadError && (
        <div style={{
          padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)',
          background: 'rgba(184, 92, 92, 0.1)', color: 'var(--accent-error)',
          fontSize: '0.875rem',
        }}>
          Failed to load settings: {loadError}
        </div>
      )}

      {/* ── Audio & Speech ── */}
      <div className="gs-stagger-card" style={{ ...cardStyle, '--i': 1 } as React.CSSProperties}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Audio & Speech
        </h2>
        <div style={fieldGap}>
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
        <div style={fieldGap}>
          <label className="ui-text" style={labelStyle}>Deepgram API Key</label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              type={showDeepgramKey ? 'text' : 'password'} value={deepgramKey}
              onChange={(e) => setDeepgramKey(e.target.value)}
              placeholder="Your Deepgram API key"
              style={{ ...inputStyle, flex: 1 }}
            />
            <button type="button" onClick={() => setShowDeepgramKey(s => !s)} style={toggleBtnStyle}>
              {showDeepgramKey ? 'Hide' : 'Show'}
            </button>
          </div>
          <p className="ui-text" style={hintStyle}>Real-time speech-to-text. Free $200 credit at console.deepgram.com</p>
        </div>
        <div style={fieldGap}>
          <label className="ui-text" style={labelStyle}>ElevenLabs API Key</label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              type={showElevenLabsKey ? 'text' : 'password'} value={elevenLabsKey}
              onChange={(e) => setElevenLabsKey(e.target.value)}
              placeholder="sk_..."
              style={{ ...inputStyle, flex: 1 }}
            />
            <button type="button" onClick={() => setShowElevenLabsKey(s => !s)} style={toggleBtnStyle}>
              {showElevenLabsKey ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
        <div>
          <label className="ui-text" style={labelStyle}>ElevenLabs Agent ID</label>
          <input
            type="text" value={elevenLabsAgentId}
            onChange={(e) => setElevenLabsAgentId(e.target.value)}
            placeholder="agent_..."
            style={inputStyle}
          />
        </div>
      </div>

      {/* ── Vision ── */}
      <div className="gs-stagger-card" style={{ ...cardStyle, '--i': 2 } as React.CSSProperties}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Vision
        </h2>
        <label className="ui-text" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={visionEnabled}
            onChange={(e) => setVisionEnabled(e.target.checked)}
            style={{ width: '1rem', height: '1rem', accentColor: 'var(--accent-primary)' }}
          />
          <span style={{ fontSize: '0.875rem', color: 'var(--text-primary)' }}>
            Enable screen capture & analysis
          </span>
        </label>
        <p className="ui-text" style={hintStyle}>
          Captures all monitors periodically, runs OCR + Claude vision analysis to maintain screen context.
        </p>
      </div>

      {/* ── Notion ── */}
      <div className="gs-stagger-card" style={{ ...cardStyle, '--i': 3 } as React.CSSProperties}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Notion
        </h2>
        <div style={fieldGap}>
          <label className="ui-text" style={labelStyle}>API Key</label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              type={showNotionKey ? 'text' : 'password'} value={notionKey}
              onChange={(e) => setNotionKey(e.target.value)}
              placeholder="ntn_..."
              style={{ ...inputStyle, flex: 1 }}
            />
            <button type="button" onClick={() => setShowNotionKey(s => !s)} style={toggleBtnStyle}>
              {showNotionKey ? 'Hide' : 'Show'}
            </button>
          </div>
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

      {/* ── Jira ── */}
      <div className="gs-stagger-card" style={{ ...cardStyle, '--i': 4 } as React.CSSProperties}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Jira
        </h2>
        <div style={fieldGap}>
          <label className="ui-text" style={labelStyle}>Instance URL</label>
          <input
            type="text" value={jiraBaseUrl}
            onChange={(e) => setJiraBaseUrl(e.target.value)}
            placeholder="https://yourcompany.atlassian.net"
            style={inputStyle}
          />
        </div>
        <div style={fieldGap}>
          <label className="ui-text" style={labelStyle}>Email</label>
          <input
            type="email" value={jiraEmail}
            onChange={(e) => setJiraEmail(e.target.value)}
            placeholder="steve@company.com"
            style={inputStyle}
          />
        </div>
        <div style={fieldGap}>
          <label className="ui-text" style={labelStyle}>API Token</label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <input
              type={showJiraToken ? 'text' : 'password'} value={jiraApiToken}
              onChange={(e) => setJiraApiToken(e.target.value)}
              placeholder="Your Atlassian API token"
              style={{ ...inputStyle, flex: 1 }}
            />
            <button type="button" onClick={() => setShowJiraToken(s => !s)} style={toggleBtnStyle}>
              {showJiraToken ? 'Hide' : 'Show'}
            </button>
          </div>
          <p className="ui-text" style={hintStyle}>Generate at id.atlassian.com/manage-profile/security/api-tokens</p>
        </div>
        <div>
          <label className="ui-text" style={labelStyle}>Default Project Key</label>
          <input
            type="text" value={jiraDefaultProject}
            onChange={(e) => setJiraDefaultProject(e.target.value)}
            placeholder="MT"
            style={inputStyle}
          />
        </div>
      </div>

      {/* ── Microsoft (Outlook / Teams) ── */}
      <div className="gs-stagger-card" style={{ ...cardStyle, '--i': 5 } as React.CSSProperties}>
        <h2 className="ui-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-sm)' }}>
          Microsoft (Outlook / Teams)
        </h2>
        <div style={fieldGap}>
          <label className="ui-text" style={labelStyle}>Tenant ID</label>
          <input
            type="text" value={outlookTenantId}
            onChange={(e) => setOutlookTenantId(e.target.value)}
            placeholder="common"
            style={inputStyle}
          />
          <p className="ui-text" style={hintStyle}>Azure AD tenant ID. Use "common" for multi-tenant.</p>
        </div>
        <div>
          <label className="ui-text" style={labelStyle}>Client ID</label>
          <input
            type="text" value={outlookClientId}
            onChange={(e) => setOutlookClientId(e.target.value)}
            placeholder="Azure AD application client ID"
            style={inputStyle}
          />
        </div>
      </div>

      {/* ── Save ── */}
      {saveStatus === 'saved' && (
        <div style={{
          padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)',
          background: 'rgba(107, 143, 113, 0.1)', color: 'var(--accent-success)',
          fontSize: '0.875rem', textAlign: 'center',
        }}>Settings saved</div>
      )}
      {saveStatus === 'error' && (
        <div style={{
          padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)',
          background: 'rgba(184, 92, 92, 0.1)', color: 'var(--accent-error)',
          fontSize: '0.875rem', textAlign: 'center',
        }}>Save failed — check console</div>
      )}
      <button
        onClick={save}
        disabled={saving}
        className="ui-text"
        style={{
          width: '100%', padding: '0.75rem',
          borderRadius: 'var(--radius-sm)',
          background: saving ? 'var(--bg-tertiary)' : 'var(--accent-primary)',
          color: saving ? 'var(--text-tertiary)' : 'var(--bg-primary)',
          border: 'none', cursor: saving ? 'not-allowed' : 'pointer',
          fontSize: '0.875rem', fontWeight: 500,
          flexShrink: 0,
        }}
      >
        {saving ? 'Saving...' : 'Save Settings'}
      </button>
    </div>
  );
}

export default SettingsView;
