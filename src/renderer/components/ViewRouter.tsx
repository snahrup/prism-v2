/**
 * ViewRouter — View switch with error boundaries.
 * Lazy-loads heavy views, eager-loads ListeningView + SettingsView.
 *
 * v2: Simplified prop surface — views consume PrismContext directly.
 */
import { Suspense, lazy, Component, type ErrorInfo, type ReactNode } from 'react';
import type { AppView, TranscriptEntry, ChatMessage, AssistantMode, ChatPayload } from '@shared/types';
import type { PipelineStep } from '../hooks/useDigest';

// Eager loads
import { ListeningView } from '../views/ListeningView';
import { SettingsView } from '../views/SettingsView';

// Lazy loads
const DigestView = lazy(() => import('../views/DigestView').then(m => ({ default: m.DigestView })));
const MeetingView = lazy(() => import('../views/MeetingView').then(m => ({ default: m.MeetingView })));

// Error boundary for individual views
class ViewErrorBoundary extends Component<
  { children: ReactNode; viewName: string; onReset?: () => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[Prism] View "${this.props.viewName}" crashed:`, error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', gap: '1rem', padding: '2rem', textAlign: 'center',
        }}>
          <div style={{ color: 'var(--accent-error)', fontSize: '1.125rem', fontWeight: 600 }}>View Error</div>
          <p className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', maxWidth: '30rem' }}>
            The <strong>{this.props.viewName}</strong> view crashed. The rest of the app is still running.
          </p>
          <pre className="mono-text" style={{
            fontSize: '0.75rem', color: 'var(--accent-error)',
            background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)',
            padding: '0.75rem', maxWidth: '32rem', overflow: 'auto', textAlign: 'left',
          }}>
            {this.state.error.message}
          </pre>
          <button
            onClick={() => { this.setState({ error: null }); this.props.onReset?.(); }}
            style={{
              padding: '0.5rem 1rem', borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-primary)', color: 'white',
              fontSize: '0.875rem', fontWeight: 500, border: 'none', cursor: 'pointer',
            }}
          >Try Again</button>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface ViewRouterProps {
  view: AppView;
  setView: (v: AppView) => void;
  // Listening view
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
  handleModeChange: (m: AssistantMode) => void;
  sessionStartTime: number;
  deepgramStatus: string;
  isListening: boolean;
  handleChat: (input: ChatPayload | string) => void | Promise<void>;
  activeWindow: string;
  wordCount: number;
  // Digest
  digestText: string;
  isDigesting: boolean;
  digestPipeline: PipelineStep[];
  onDigestBack: () => void;
  // Settings
  handleSettingsSaved: () => void;
  // Errors
  errors: { id: string; msg: string }[];
  dismissError: (id: string) => void;
}

export default function ViewRouter(props: ViewRouterProps) {
  const { view, setView, errors, dismissError } = props;
  const goHome = () => setView('listening');

  return (
    <Suspense fallback={
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100%', color: 'var(--text-tertiary)',
      }}>
        <span className="ui-text">Loading...</span>
      </div>
    }>
      {/* Error banner */}
      {errors.length > 0 && (
        <div style={{ marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {errors.map((err) => (
            <div key={err.id} style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)',
              background: 'rgba(184, 92, 92, 0.1)', border: '1px solid rgba(184, 92, 92, 0.2)',
              fontSize: '0.875rem', color: 'var(--accent-error)',
            }}>
              <span>{err.msg}</span>
              <button
                onClick={() => dismissError(err.id)}
                style={{ marginLeft: '0.5rem', color: 'var(--accent-error)', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: '1rem' }}
              >x</button>
            </div>
          ))}
        </div>
      )}

      {view === 'settings' && (
        <ViewErrorBoundary viewName="Settings" onReset={goHome}>
          <SettingsView onSaved={props.handleSettingsSaved} />
        </ViewErrorBoundary>
      )}

      {view === 'listening' && (
        <ViewErrorBoundary viewName="Listening">
          <ListeningView
            transcript={props.transcript}
            suggestions={props.suggestions}
            currentStreaming={props.currentStreaming}
            isStreaming={props.isStreaming}
            thinkingText={props.thinkingText}
            agentStatus={props.agentStatus}
            chatResponses={props.chatResponses}
            chatMessages={props.chatMessages}
            chatStreaming={props.chatStreaming}
            isChatStreaming={props.isChatStreaming}
            mode={props.mode}
            setMode={props.handleModeChange}
            startTime={props.sessionStartTime}
            deepgramStatus={props.deepgramStatus}
            isListening={props.isListening}
            onChat={props.handleChat}
            activeWindow={props.activeWindow}
            wordCount={props.wordCount}
          />
        </ViewErrorBoundary>
      )}

      {view === 'meeting' && (
        <ViewErrorBoundary viewName="Meeting" onReset={goHome}>
          <MeetingView />
        </ViewErrorBoundary>
      )}

      {view === 'digest' && (
        <ViewErrorBoundary viewName="Digest" onReset={goHome}>
          <DigestView
            digestText={props.digestText}
            isDigesting={props.isDigesting}
            transcript={props.transcript}
            pipeline={props.digestPipeline}
            onBack={props.onDigestBack}
          />
        </ViewErrorBoundary>
      )}

      {/* Stub views for routes not yet ported */}
      {['cortex', 'tasks', 'jira-board', 'email', 'calendar', 'teams', 'workflows'].includes(view) && (
        <ViewErrorBoundary viewName={view} onReset={goHome}>
          <div className="prism-grid-bg" style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'center', height: '100%', gap: '1rem',
          }}>
            <span className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {view.charAt(0).toUpperCase() + view.slice(1).replace('-', ' ')}
            </span>
            <span className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)' }}>
              This view will be ported in a future session.
            </span>
            <button
              onClick={goHome}
              style={{
                padding: '0.5rem 1rem', borderRadius: 'var(--radius-sm)',
                background: 'var(--accent-primary)', color: 'white',
                fontSize: '0.875rem', border: 'none', cursor: 'pointer',
              }}
            >Back to Listening</button>
          </div>
        </ViewErrorBoundary>
      )}
    </Suspense>
  );
}
