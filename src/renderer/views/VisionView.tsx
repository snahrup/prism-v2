/**
 * VisionView — Screen capture viewer + vision agent controls.
 *
 * Shows vision status, toggle, manual capture, and displays captures
 * with OCR text and AI analysis. Claude Cowork design system.
 */
import { useState, useEffect, useCallback, useRef } from 'react';

interface VisionAnalysis {
  applications: string[];
  contextSummary: string;
  detectedEntities: string[];
  changeFromPrevious: string;
  confidence: number;
}

interface VisionCapture {
  id: string;
  timestamp: number;
  thumbnail?: string;
  ocrText?: string;
  analysis?: VisionAnalysis | string;
  activeWindow?: string;
  apps?: string[];
  monitors?: Array<{ monitorIndex: number; width: number; height: number; ocrText: string; activeWindow: string }>;
}

interface Props {
  onBack: () => void;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 0) return 'just now';
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3_600_000)}h ago`;
}

export default function VisionView({ onBack }: Props) {
  const [visionActive, setVisionActive] = useState(true);
  const [captures, setCaptures] = useState<VisionCapture[]>([]);
  const [selected, setSelected] = useState<VisionCapture | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Normalize raw capture from IPC into our local shape.
  // The backend VisionCapture has: { id, timestamp, monitors[], analysis? }
  // monitors[].screenshotPath is always '' (vision agent sets it to empty string),
  // so thumbnail will always be undefined. This is a backend gap — see audit.
  const normalizeCapture = useCallback((r: any): VisionCapture => ({
    id: r.id ?? `vc-${(r.timestamp ?? Date.now()).toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: r.timestamp ?? Date.now(),
    analysis: r.analysis,
    monitors: r.monitors,
    activeWindow: r.monitors?.[0]?.activeWindow ?? undefined,
    ocrText: Array.isArray(r.monitors)
      ? r.monitors.map((m: any) => m.ocrText).filter(Boolean).join('\n') || undefined
      : undefined,
    thumbnail: r.monitors?.[0]?.screenshotPath || undefined,
    apps: r.analysis?.applications ?? undefined,
  }), []);

  // Load initial status
  useEffect(() => {
    let cancelled = false;
    window.prism.vision.getStatus().then((status: unknown) => {
      if (cancelled || !mountedRef.current) return;
      const s = status as { capturing?: boolean; lastCapture?: any };
      setVisionActive(!!s.capturing);
      if (s.lastCapture) {
        const cap = normalizeCapture(s.lastCapture);
        setCaptures([cap]);
        setSelected(cap);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [normalizeCapture]);

  // Subscribe to new captures
  useEffect(() => {
    const dispose = window.prism.vision.onCapture((raw: unknown) => {
      if (!mountedRef.current) return;
      const capture = normalizeCapture(raw);
      setCaptures(prev => {
        // Deduplicate by id to prevent double-add from captureNow + bus report
        if (prev.some(c => c.id === capture.id)) return prev;
        return [capture, ...prev].slice(0, 50);
      });
      setSelected(capture);
    });
    return dispose;
  }, [normalizeCapture]);

  const handleCapture = useCallback(async () => {
    setIsCapturing(true);
    setError(null);
    try {
      const result = await window.prism.vision.captureNow() as { success?: boolean; capture?: any; error?: string };
      if (!mountedRef.current) return;
      if (result.success && result.capture) {
        const cap = normalizeCapture(result.capture);
        setCaptures(prev => {
          if (prev.some(c => c.id === cap.id)) return prev;
          return [cap, ...prev].slice(0, 50);
        });
        setSelected(cap);
      } else if (result.error) {
        setError(result.error);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Capture failed');
    } finally {
      if (mountedRef.current) setIsCapturing(false);
    }
  }, [normalizeCapture]);

  return (
    <div className="prism-grid-bg" style={{ padding: '1.5rem', height: '100%', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Header + Controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexShrink: 0 }}>
        <div style={{ flex: 1 }}>
          <h1 className="ui-text" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Screen Vision
          </h1>
          <p className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
            Screen capture + OCR + AI analysis of what's on your screen.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {/* Status — vision is always-on */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <span className={`agent-dot ${visionActive ? 'healthy active' : 'stopped'}`} />
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
              {visionActive ? 'Capturing every 30s' : 'Initializing...'}
            </span>
          </div>

          {/* Capture Now — manual trigger */}
          <button
            onClick={handleCapture}
            disabled={isCapturing}
            style={{
              padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-md)',
              border: 'none', cursor: isCapturing ? 'wait' : 'pointer',
              background: 'var(--accent-primary)', color: 'var(--text-inverse)',
              fontSize: '0.75rem', fontWeight: 500, fontFamily: 'var(--font-ui)',
              opacity: isCapturing ? 0.7 : 1,
            }}
          >
            {isCapturing ? 'Capturing...' : 'Capture Now'}
          </button>
        </div>
      </div>

      {error && (
        <div style={{
          padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)',
          background: 'rgba(184, 92, 92, 0.1)', border: '1px solid rgba(184, 92, 92, 0.2)',
          fontSize: '0.75rem', color: 'var(--accent-error)',
        }}>
          {error}
        </div>
      )}

      {/* Two-panel layout */}
      <div style={{ flex: 1, display: 'flex', gap: '1rem', minHeight: 0 }}>
        {/* Left: Capture list */}
        <div style={{ width: '16rem', flexShrink: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
          {captures.length === 0 && (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              height: '100%', color: 'var(--text-tertiary)', fontSize: '0.8125rem',
              textAlign: 'center', padding: '2rem',
            }}>
              <span className="ai-text">
                No captures yet. Click "Capture Now" or start periodic captures.
              </span>
            </div>
          )}

          {captures.map((cap) => {
            const isActive = selected?.id === cap.id;
            return (
              <button
                key={cap.id}
                onClick={() => setSelected(cap)}
                className="prism-card"
                style={{
                  padding: '0.625rem', textAlign: 'left', cursor: 'pointer',
                  width: '100%',
                  border: isActive ? '1px solid var(--accent-primary)' : '1px solid transparent',
                }}
              >
                {/* Thumbnail */}
                {cap.thumbnail && (
                  <div style={{
                    width: '100%', height: '5rem', borderRadius: 'var(--radius-sm)',
                    overflow: 'hidden', marginBottom: '0.375rem',
                    background: 'var(--bg-tertiary)',
                  }}>
                    <img
                      src={cap.thumbnail}
                      alt="Screen capture"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                    {timeAgo(cap.timestamp)}
                  </span>
                  {cap.activeWindow && (
                    <span className="ui-text" style={{
                      fontSize: '0.625rem', color: 'var(--text-secondary)',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      flex: 1,
                    }}>
                      {cap.activeWindow}
                    </span>
                  )}
                </div>

                {cap.ocrText && (
                  <p className="mono-text" style={{
                    fontSize: '0.5625rem', color: 'var(--text-tertiary)',
                    marginTop: '0.25rem', lineHeight: 1.4,
                    overflow: 'hidden', textOverflow: 'ellipsis',
                    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                  }}>
                    {cap.ocrText.slice(0, 120)}
                  </p>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Detail panel */}
        <div className="prism-panel flex-1 min-h-0 overflow-y-auto" style={{ padding: '1.25rem' }}>
          {!selected ? (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              height: '100%', color: 'var(--text-tertiary)',
            }}>
              <span className="ai-text" style={{ fontSize: '0.9375rem', textAlign: 'center' }}>
                Select a capture to view details
              </span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Capture image */}
              {selected.thumbnail && (
                <div style={{
                  borderRadius: 'var(--radius-md)', overflow: 'hidden',
                  background: 'var(--bg-tertiary)',
                }}>
                  <img
                    src={selected.thumbnail}
                    alt="Screen capture"
                    style={{ width: '100%', display: 'block' }}
                  />
                </div>
              )}

              {/* Meta */}
              <div className="mono-text" style={{
                fontSize: '0.6875rem', color: 'var(--text-tertiary)',
                display: 'flex', gap: '1rem', flexWrap: 'wrap',
              }}>
                <span>{new Date(selected.timestamp).toLocaleString()}</span>
                {selected.activeWindow && <span>Window: {selected.activeWindow}</span>}
                {selected.apps && selected.apps.length > 0 && (
                  <span>Apps: {selected.apps.join(', ')}</span>
                )}
              </div>

              {/* AI Analysis */}
              {selected.analysis && (
                <div>
                  <h4 style={{
                    fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase',
                    letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: '0.375rem',
                  }}>Analysis</h4>
                  {typeof selected.analysis === 'string' ? (
                    <div className="ai-text" style={{
                      fontSize: '0.875rem', color: 'var(--text-secondary)',
                      lineHeight: 1.75,
                    }}>
                      {selected.analysis}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-primary)', lineHeight: 1.75 }}>
                        {selected.analysis.contextSummary}
                      </div>
                      {Array.isArray(selected.analysis.applications) && selected.analysis.applications.length > 0 && (
                        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
                          {selected.analysis.applications.map((app, i) => (
                            <span key={i} style={{
                              padding: '0.125rem 0.5rem', borderRadius: 'var(--radius-sm)',
                              background: 'rgba(196, 112, 75, 0.1)', color: 'var(--accent-primary)',
                              fontSize: '0.6875rem', fontFamily: 'var(--font-mono)',
                            }}>{app}</span>
                          ))}
                        </div>
                      )}
                      {Array.isArray(selected.analysis.detectedEntities) && selected.analysis.detectedEntities.length > 0 && (
                        <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>
                          Entities: {selected.analysis.detectedEntities.join(', ')}
                        </div>
                      )}
                      {selected.analysis.changeFromPrevious && (
                        <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
                          Change: {selected.analysis.changeFromPrevious}
                        </div>
                      )}
                      {typeof selected.analysis.confidence === 'number' && (
                        <div className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                          Confidence: {Math.round(selected.analysis.confidence * 100)}%
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* OCR Text */}
              {selected.ocrText && (
                <div>
                  <h4 style={{
                    fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase',
                    letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: '0.375rem',
                  }}>OCR Text</h4>
                  <pre className="mono-text" style={{
                    fontSize: '0.6875rem', color: 'var(--text-secondary)',
                    background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
                    padding: '0.75rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                    maxHeight: '20rem', overflow: 'auto', lineHeight: 1.5,
                  }}>
                    {selected.ocrText}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
