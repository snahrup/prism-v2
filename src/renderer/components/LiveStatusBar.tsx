// DEPRECATED: This component is not imported anywhere. Superseded by AppSidebar status indicators. Safe to delete.

/**
 * LiveStatusBar -- Top status bar showing live connection states.
 *
 * Ported from Prism v1 with Claude Cowork design system.
 * Shows Deepgram (audio), Vision (screen), Nexus, and voice agent status.
 * Includes pin, pause/resume, and window mode controls.
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Mic, Monitor, Camera, AudioLines, Pause, Play,
  Pin, PinOff, PictureInPicture2, PanelTopClose, Network,
} from 'lucide-react';

interface LiveStatusBarProps {
  isListening: boolean;
  deepgramStatus: string;
  visionStatus?: string;
  webcamActive?: boolean;
  voiceAgentActive?: boolean;
  voiceAgentStatus?: string;
  isPinned: boolean;
  mode: string;
  onTogglePin: () => void;
  onPause: () => void;
  onResume: () => void;
  onEnterWidgetMode?: () => void;
  onEnterBarMode?: () => void;
}

export default function LiveStatusBar({
  isListening, deepgramStatus, visionStatus, webcamActive,
  voiceAgentActive, voiceAgentStatus, isPinned, mode,
  onTogglePin, onPause, onResume, onEnterWidgetMode, onEnterBarMode,
}: LiveStatusBarProps) {
  const [nexusStatus, setNexusStatus] = useState<'connected' | 'disconnected'>('disconnected');
  const mountedRef = useRef(true);

  // Nexus health check — uses AbortController to cancel in-flight fetch on unmount
  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();

    const checkNexusHealth = async () => {
      try {
        const response = await fetch('http://localhost:3777/api/health', {
          method: 'GET',
          signal: controller.signal,
        });
        if (mountedRef.current) {
          setNexusStatus(response.ok ? 'connected' : 'disconnected');
        }
      } catch {
        if (mountedRef.current) {
          setNexusStatus('disconnected');
        }
      }
    };
    checkNexusHealth();
    const interval = setInterval(checkNexusHealth, 30_000);
    return () => {
      mountedRef.current = false;
      controller.abort();
      clearInterval(interval);
    };
  }, []);

  const handleMinimize = useCallback(() => window.prism.window.minimize(), []);
  const handleMaximize = useCallback(() => window.prism.window.maximize(), []);
  const handleClose = useCallback(() => window.prism.window.close(), []);

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-center gap-3"
      style={{
        padding: '0.375rem 1rem',
        borderBottom: '1px solid var(--border-subtle)',
        background: 'var(--bg-secondary)',
      }}
    >
      {/* Drag region */}
      <div className="flex-1 flex items-center gap-4" style={{ WebkitAppRegion: 'drag' } as any}>
        {/* Deepgram status */}
        <StatusPill
          label={deepgramStatus === 'connected' ? 'Live' : deepgramStatus.startsWith('error') ? 'Error' : 'Off'}
          icon={<Mic className="w-3 h-3" />}
          status={deepgramStatus === 'connected' ? 'healthy' : deepgramStatus.startsWith('error') ? 'unhealthy' : 'stopped'}
          title={`Deepgram: ${deepgramStatus}`}
        />

        {/* Vision status */}
        {visionStatus && visionStatus !== 'stopped' && (
          <StatusPill
            label="Screen"
            icon={<Monitor className="w-3 h-3" />}
            status={visionStatus === 'running' ? 'healthy' : visionStatus === 'starting' ? 'degraded' : visionStatus === 'error' ? 'unhealthy' : 'stopped'}
            title={`Vision: ${visionStatus}`}
          />
        )}

        {/* Webcam */}
        {webcamActive && (
          <StatusPill label="Cam" icon={<Camera className="w-3 h-3" />} status="healthy" title="Webcam active" />
        )}

        {/* Nexus */}
        <StatusPill
          label="Nexus"
          icon={<Network className="w-3 h-3" />}
          status={nexusStatus === 'connected' ? 'healthy' : 'unhealthy'}
          title={`Nexus: ${nexusStatus}`}
        />

        {/* Voice agent */}
        {voiceAgentActive && (
          <StatusPill
            label="Voice"
            icon={<AudioLines className="w-3 h-3" />}
            status={voiceAgentStatus === 'connected' ? 'healthy' : 'degraded'}
            title={`Voice: ${voiceAgentStatus}`}
            pulse
          />
        )}

        {/* Mode badge */}
        <div style={{
          marginLeft: 'auto',
          padding: '0.125rem 0.5rem',
          borderRadius: 'var(--radius-xl)',
          background: 'var(--bg-tertiary)',
          fontSize: '0.625rem', fontWeight: 500,
          color: 'var(--text-tertiary)',
        }}>
          {mode === 'proactive' ? 'Proactive' : mode === 'attentive' ? 'Attentive' : mode === 'meeting' ? 'Meeting' : mode === 'focus' ? 'Focus' : 'Laid Back'}
        </div>
      </div>

      {/* Controls (no drag) */}
      <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as any}>
        {/* Pin */}
        <BarButton
          onClick={onTogglePin}
          active={isPinned}
          title={isPinned ? 'Unpin' : 'Pin on top'}
        >
          {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
        </BarButton>

        {/* Pause/Resume */}
        {isListening ? (
          <BarButton onClick={onPause} title="Pause">
            <Pause className="w-3.5 h-3.5" />
          </BarButton>
        ) : (
          <BarButton onClick={onResume} active title="Resume">
            <Play className="w-3.5 h-3.5" />
          </BarButton>
        )}

        {/* Widget / Bar mode */}
        {onEnterWidgetMode && (
          <BarButton onClick={onEnterWidgetMode} title="Floating overlay">
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </BarButton>
        )}
        {onEnterBarMode && (
          <BarButton onClick={onEnterBarMode} title="Ambient bar mode">
            <PanelTopClose className="w-3.5 h-3.5" />
          </BarButton>
        )}

        {/* Window controls */}
        <div className="flex items-center gap-0.5" style={{ marginLeft: '0.25rem' }}>
          <BarButton onClick={handleMinimize} title="Minimize">
            <svg width="10" height="1" viewBox="0 0 10 1"><rect width="10" height="1" fill="currentColor" /></svg>
          </BarButton>
          <BarButton onClick={handleMaximize} title="Maximize">
            <svg width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          </BarButton>
          <BarButton onClick={handleClose} title="Close" danger>
            <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 2L8 8M8 2L2 8" stroke="currentColor" strokeWidth="1.2" /></svg>
          </BarButton>
        </div>
      </div>
    </motion.div>
  );
}

// ── Sub-components ────────────────────────────────────────────

type DotStatus = 'healthy' | 'degraded' | 'unhealthy' | 'stopped';

function StatusPill({ label, icon, status, title, pulse }: {
  label: string;
  icon: React.ReactNode;
  status: DotStatus;
  title: string;
  pulse?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5" title={title}>
      <span
        className={`agent-dot ${pulse ? 'active' : ''}`}
        style={{
          background: status === 'healthy' ? 'var(--accent-success)'
            : status === 'degraded' ? 'var(--accent-warning)'
            : status === 'unhealthy' ? 'var(--accent-error)'
            : 'var(--text-tertiary)',
          width: '6px', height: '6px',
        }}
      />
      <span style={{ color: 'var(--text-tertiary)' }}>{icon}</span>
      <span style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>{label}</span>
    </div>
  );
}

function BarButton({ children, onClick, title, active, danger }: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        padding: '0.25rem',
        borderRadius: 'var(--radius-sm)',
        background: 'transparent',
        color: active ? 'var(--accent-primary)' : 'var(--text-tertiary)',
        border: 'none',
        cursor: 'pointer',
        transition: 'all var(--duration-fast)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = danger ? 'rgba(184, 92, 92, 0.1)' : 'var(--bg-tertiary)';
        if (danger) e.currentTarget.style.color = 'var(--accent-error)';
        else if (!active) e.currentTarget.style.color = 'var(--text-primary)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent';
        e.currentTarget.style.color = active ? 'var(--accent-primary)' : 'var(--text-tertiary)';
      }}
    >
      {children}
    </button>
  );
}
