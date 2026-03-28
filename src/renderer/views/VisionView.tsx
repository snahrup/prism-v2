/**
 * VisionView — Screen capture viewer + vision agent controls.
 *
 * Shows vision status, toggle, manual capture, and displays captures
 * with OCR text and AI analysis. Claude Cowork design system.
 * Vision-agent teal (#5B8A8A) accent throughout.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { Eye, Monitor, ScanLine, Aperture } from 'lucide-react';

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
  analysis?: VisionAnalysis;
  activeWindow?: string;
  apps?: string[];
  monitors?: Array<{ monitorIndex: number; width: number; height: number; ocrText: string; activeWindow: string }>;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 0) return 'just now';
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3_600_000)}h ago`;
}

/* ── Confidence Ring — SVG arc indicator ── */
function ConfidenceRing({ value, size = 40 }: { value: number; size?: number }) {
  const pct = Math.round(value * 100);
  const r = (size - 6) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - value);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r}
          fill="none" stroke="var(--border-subtle)" strokeWidth={3} />
        <circle cx={size / 2} cy={size / 2} r={r}
          fill="none" stroke="var(--agent-vision)" strokeWidth={3}
          strokeDasharray={circ} strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 600ms var(--ease-claude)' }} />
      </svg>
      <div>
        <span className="mono-text" style={{ fontSize: '0.8125rem', color: 'var(--text-primary)', fontWeight: 600 }}>
          {pct}%
        </span>
        <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', display: 'block' }}>
          confidence
        </span>
      </div>
    </div>
  );
}

export default function VisionView() {
  const [visionActive, setVisionActive] = useState(false);
  const [captures, setCaptures] = useState<VisionCapture[]>([]);
  const [selected, setSelected] = useState<VisionCapture | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeMonitorTab, setActiveMonitorTab] = useState(0);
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
    thumbnail: r.monitors?.[0]?.thumbnailDataUrl || r.monitors?.[0]?.screenshotPath || undefined,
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

  // Reset monitor tab when selection changes
  useEffect(() => { setActiveMonitorTab(0); }, [selected?.id]);

  const monitorCount = selected?.monitors?.length ?? 0;
  const activeMonitorData = monitorCount > 1
    ? selected?.monitors?.[activeMonitorTab]
    : null;

  return (
    <div className="prism-grid-bg gs-page-enter" style={{ padding: '1.5rem', height: '100%', display: 'flex', flexDirection: 'column', gap: '1rem' }}>

      {/* ── Header ── */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: '1rem', flexShrink: 0,
        paddingBottom: '0.75rem',
        borderBottom: '1px solid var(--border-subtle)',
      }}>
        {/* Left: title block */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 'var(--radius-md)',
            background: 'color-mix(in srgb, var(--agent-vision) 12%, transparent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Aperture style={{ width: 20, height: 20, color: 'var(--agent-vision)' }} />
          </div>
          <div>
            <h1 className="ui-text" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              Screen Vision
            </h1>
            <p className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
              Capture + OCR + AI analysis
            </p>
          </div>
        </div>

        {/* Center: status + capture count */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          {/* Live status indicator */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{
              width: 8, height: 8, borderRadius: '50%', display: 'inline-block',
              background: visionActive ? 'var(--agent-vision)' : 'var(--text-tertiary)',
              boxShadow: visionActive ? '0 0 6px var(--agent-vision), 0 0 12px color-mix(in srgb, var(--agent-vision) 40%, transparent)' : 'none',
              animation: visionActive ? 'agent-pulse 2s ease-in-out infinite' : 'none',
            }} />
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: visionActive ? 'var(--agent-vision)' : 'var(--text-tertiary)' }}>
              {visionActive ? 'Live' : 'Idle'}
            </span>
            {visionActive && (
              <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                every 30s
              </span>
            )}
          </div>

          {/* Capture count badge */}
          <span className="mono-text" style={{
            fontSize: '0.625rem', color: 'var(--text-tertiary)',
            padding: '0.1875rem 0.5rem', borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)',
          }}>
            {captures.length} capture{captures.length !== 1 ? 's' : ''} this session
          </span>
        </div>

        {/* Right: Capture Now button */}
        <button
          onClick={handleCapture}
          disabled={isCapturing}
          style={{
            padding: '0.4375rem 0.875rem', borderRadius: 'var(--radius-md)',
            border: '1px solid var(--agent-vision)',
            cursor: isCapturing ? 'wait' : 'pointer',
            background: isCapturing ? 'transparent' : 'var(--agent-vision)',
            color: isCapturing ? 'var(--agent-vision)' : 'var(--text-inverse)',
            fontSize: '0.75rem', fontWeight: 500, fontFamily: 'var(--font-ui)',
            opacity: isCapturing ? 0.7 : 1,
            display: 'flex', alignItems: 'center', gap: '0.375rem',
            transition: 'all var(--duration-fast) var(--ease-default)',
          }}
        >
          <ScanLine style={{ width: 14, height: 14 }} />
          {isCapturing ? 'Capturing...' : 'Capture Now'}
        </button>
      </div>

      {/* Error banner */}
      {error && (
        <div style={{
          padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)',
          background: 'color-mix(in srgb, var(--accent-error) 10%, transparent)',
          border: '1px solid color-mix(in srgb, var(--accent-error) 20%, transparent)',
          fontSize: '0.75rem', color: 'var(--accent-error)',
        }}>
          {error}
        </div>
      )}

      {/* ── Two-panel layout ── */}
      <div style={{ flex: 1, display: 'flex', gap: '1rem', minHeight: 0 }}>

        {/* ── Left: Capture list (18rem) ── */}
        <div style={{
          width: '18rem', flexShrink: 0, overflowY: 'auto',
          display: 'flex', flexDirection: 'column', gap: '0.375rem',
        }}>
          {captures.length === 0 && (
            <div style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              height: '100%', textAlign: 'center', padding: '2rem', gap: '1rem',
            }}>
              <Eye className="gs-float" style={{ width: 40, height: 40, opacity: 0.25, color: 'var(--agent-vision)' }} />
              <div>
                <span className="ai-text" style={{ fontSize: '0.9375rem', color: 'var(--text-secondary)', display: 'block' }}>
                  No captures yet
                </span>
                <span className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.25rem', display: 'block' }}>
                  Click "Capture Now" or wait for periodic capture to begin.
                </span>
              </div>
            </div>
          )}

          {captures.map((cap, idx) => {
            const isActive = selected?.id === cap.id;
            const capMonitorCount = cap.monitors?.length ?? 0;
            return (
              <button
                key={cap.id}
                onClick={() => setSelected(cap)}
                className="gs-stagger-card gs-row-hover"
                style={{
                  padding: '0.625rem 0.75rem', textAlign: 'left', cursor: 'pointer',
                  width: '100%', display: 'flex', gap: '0.625rem',
                  background: isActive ? 'color-mix(in srgb, var(--agent-vision) 6%, var(--bg-elevated))' : 'var(--bg-elevated)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid transparent',
                  borderLeft: isActive ? '3px solid var(--agent-vision)' : '3px solid transparent',
                  transition: 'all var(--duration-fast) var(--ease-default)',
                  '--i': Math.min(idx, 14),
                } as React.CSSProperties}
              >
                {/* Left: thumbnail or placeholder */}
                <div style={{
                  width: 44, height: 44, flexShrink: 0, borderRadius: 'var(--radius-sm)',
                  overflow: 'hidden', background: 'color-mix(in srgb, var(--agent-vision) 8%, var(--bg-tertiary))',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {cap.thumbnail ? (
                    <img src={cap.thumbnail} alt="capture"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Eye style={{ width: 18, height: 18, color: 'var(--agent-vision)', opacity: 0.3 }} />
                  )}
                </div>

                {/* Right: info */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* Row 1: time + active window */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                    <span className="mono-text" style={{ fontSize: '0.625rem', color: isActive ? 'var(--agent-vision)' : 'var(--text-tertiary)', flexShrink: 0 }}>
                      {timeAgo(cap.timestamp)}
                    </span>
                    {cap.activeWindow && (
                      <span className="ui-text" style={{
                        fontSize: '0.6875rem', color: 'var(--text-secondary)', fontWeight: 500,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
                      }}>
                        {cap.activeWindow}
                      </span>
                    )}
                    {/* Monitor count badge */}
                    {capMonitorCount > 1 && (
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.1875rem',
                        fontSize: '0.5625rem', fontFamily: 'var(--font-mono)',
                        color: 'var(--agent-vision)', flexShrink: 0,
                        padding: '0.0625rem 0.3125rem', borderRadius: 'var(--radius-sm)',
                        border: '1px solid color-mix(in srgb, var(--agent-vision) 25%, transparent)',
                      }}>
                        <Monitor style={{ width: 10, height: 10 }} />
                        {capMonitorCount}
                      </span>
                    )}
                  </div>

                  {/* Row 2: OCR preview */}
                  {cap.ocrText && (
                    <p className="mono-text" style={{
                      fontSize: '0.5625rem', color: 'var(--text-tertiary)',
                      marginTop: '0.1875rem', lineHeight: 1.4,
                      overflow: 'hidden', textOverflow: 'ellipsis',
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                    }}>
                      {cap.ocrText.slice(0, 140)}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* ── Right: Detail panel ── */}
        <div style={{
          flex: 1, minHeight: 0, overflowY: 'auto',
          background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)',
          padding: '1.5rem',
        }}>
          {!selected ? (
            /* ── Empty state ── */
            <div style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              height: '100%', gap: '1rem',
            }}>
              <div style={{
                width: 72, height: 72, borderRadius: '50%',
                background: 'color-mix(in srgb, var(--agent-vision) 8%, transparent)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Eye className="gs-float" style={{ width: 32, height: 32, color: 'var(--agent-vision)', opacity: 0.35 }} />
              </div>
              <div style={{ textAlign: 'center' }}>
                <span className="ai-text" style={{ fontSize: '1rem', color: 'var(--text-secondary)', display: 'block' }}>
                  Select a capture to view analysis
                </span>
                <span className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.25rem', display: 'block' }}>
                  The vision agent reads your screen and surfaces context.
                </span>
              </div>
            </div>
          ) : (
            <div className="gs-page-enter" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

              {/* ── Capture thumbnail ── */}
              {selected.thumbnail && (
                <div style={{
                  borderRadius: 'var(--radius-md)', overflow: 'hidden',
                  background: 'var(--bg-tertiary)', border: '1px solid var(--border-subtle)',
                }}>
                  <img src={selected.thumbnail} alt="Screen capture" style={{ width: '100%', display: 'block' }} />
                </div>
              )}

              {/* ── Timestamp + window meta row ── */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap',
              }}>
                <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
                  {new Date(selected.timestamp).toLocaleString()}
                </span>
                {selected.activeWindow && (
                  <span className="mono-text" style={{
                    fontSize: '0.6875rem', color: 'var(--text-secondary)',
                    padding: '0.125rem 0.4375rem', borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                  }}>
                    {selected.activeWindow}
                  </span>
                )}
                {/* Confidence ring — top-level if analysis exists */}
                {typeof selected.analysis?.confidence === 'number' && (
                  <div style={{ marginLeft: 'auto' }}>
                    <ConfidenceRing value={selected.analysis.confidence} size={36} />
                  </div>
                )}
              </div>

              {/* ── Hero: AI Context Summary ── */}
              {selected.analysis?.contextSummary && (
                <div className="gs-hero-enter" style={{
                  padding: '1.25rem 1.5rem',
                  background: 'color-mix(in srgb, var(--agent-vision) 5%, var(--bg-elevated))',
                  borderRadius: 'var(--radius-lg)',
                  borderLeft: '3px solid var(--agent-vision)',
                  '--i': 0,
                } as React.CSSProperties}>
                  <p className="ai-text" style={{
                    fontSize: '1.0625rem', color: 'var(--text-primary)',
                    lineHeight: 1.8, fontWeight: 400,
                  }}>
                    {selected.analysis.contextSummary}
                  </p>
                </div>
              )}

              {/* ── Change from previous — warning callout ── */}
              {selected.analysis?.changeFromPrevious && (
                <div className="gs-hero-enter" style={{
                  padding: '0.75rem 1rem',
                  background: 'color-mix(in srgb, var(--accent-warning) 6%, var(--bg-elevated))',
                  borderRadius: 'var(--radius-md)',
                  borderLeft: '3px solid var(--accent-warning)',
                  '--i': 1,
                } as React.CSSProperties}>
                  <span className="ui-text" style={{ fontSize: '0.625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--accent-warning)', display: 'block', marginBottom: '0.25rem' }}>
                    Changed from previous
                  </span>
                  <span className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {selected.analysis.changeFromPrevious}
                  </span>
                </div>
              )}

              {/* ── Application tags ── */}
              {Array.isArray(selected.analysis?.applications) && selected.analysis!.applications.length > 0 && (
                <div className="gs-hero-enter" style={{ '--i': 2 } as React.CSSProperties}>
                  <span className="ui-text" style={{ fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-tertiary)', marginBottom: '0.375rem', display: 'block' }}>
                    Applications
                  </span>
                  <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
                    {selected.analysis!.applications.map((app, i) => (
                      <span key={i} style={{
                        padding: '0.1875rem 0.5rem', borderRadius: 'var(--radius-sm)',
                        background: 'color-mix(in srgb, var(--agent-vision) 10%, transparent)',
                        color: 'var(--agent-vision)',
                        fontSize: '0.6875rem', fontFamily: 'var(--font-mono)', fontWeight: 500,
                        border: '1px solid color-mix(in srgb, var(--agent-vision) 15%, transparent)',
                      }}>{app}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* ── Detected entities — muted, separate row ── */}
              {Array.isArray(selected.analysis?.detectedEntities) && selected.analysis!.detectedEntities.length > 0 && (
                <div className="gs-hero-enter" style={{ '--i': 3 } as React.CSSProperties}>
                  <span className="ui-text" style={{ fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-tertiary)', marginBottom: '0.375rem', display: 'block' }}>
                    Detected Entities
                  </span>
                  <div style={{ display: 'flex', gap: '0.3125rem', flexWrap: 'wrap' }}>
                    {selected.analysis!.detectedEntities.map((entity, i) => (
                      <span key={i} style={{
                        padding: '0.125rem 0.4375rem', borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-tertiary)',
                        color: 'var(--text-secondary)',
                        fontSize: '0.6875rem', fontFamily: 'var(--font-mono)',
                        border: '1px solid var(--border-subtle)',
                      }}>{entity}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* ── Monitor tabs (multi-monitor breakdown) ── */}
              {monitorCount > 1 && (
                <div className="gs-hero-enter" style={{ '--i': 4 } as React.CSSProperties}>
                  <span className="ui-text" style={{ fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-tertiary)', marginBottom: '0.5rem', display: 'block' }}>
                    Monitors ({monitorCount})
                  </span>
                  <div style={{ display: 'flex', gap: '0.25rem', marginBottom: '0.75rem' }}>
                    {selected.monitors!.map((mon, i) => (
                      <button
                        key={i}
                        onClick={() => setActiveMonitorTab(i)}
                        style={{
                          padding: '0.3125rem 0.625rem', borderRadius: 'var(--radius-sm)',
                          border: '1px solid',
                          borderColor: activeMonitorTab === i ? 'var(--agent-vision)' : 'var(--border-subtle)',
                          background: activeMonitorTab === i ? 'color-mix(in srgb, var(--agent-vision) 10%, transparent)' : 'var(--bg-elevated)',
                          color: activeMonitorTab === i ? 'var(--agent-vision)' : 'var(--text-secondary)',
                          fontSize: '0.6875rem', fontFamily: 'var(--font-mono)', cursor: 'pointer',
                          display: 'flex', alignItems: 'center', gap: '0.3125rem',
                          transition: 'all var(--duration-fast) var(--ease-default)',
                        }}
                      >
                        <Monitor style={{ width: 12, height: 12 }} />
                        Monitor {mon.monitorIndex + 1}
                        <span style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>
                          {mon.width}x{mon.height}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Active monitor detail */}
                  {activeMonitorData && (
                    <div style={{
                      padding: '0.75rem', borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-tertiary)', border: '1px solid var(--border-subtle)',
                    }}>
                      {activeMonitorData.activeWindow && (
                        <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                          Active window: {activeMonitorData.activeWindow}
                        </div>
                      )}
                      {activeMonitorData.ocrText && (
                        <pre className="mono-text" style={{
                          fontSize: '0.6875rem',
                          background: 'var(--bg-dark)', borderRadius: 'var(--radius-sm)',
                          padding: '0.625rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                          maxHeight: '10rem', overflow: 'auto', lineHeight: 1.5,
                          color: 'var(--text-primary)',
                        }}>
                          {activeMonitorData.ocrText}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── OCR Text — terminal readout ── */}
              {selected.ocrText && (
                <div className="gs-hero-enter" style={{ '--i': 5 } as React.CSSProperties}>
                  <span className="ui-text" style={{ fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-tertiary)', marginBottom: '0.375rem', display: 'block' }}>
                    OCR Readout
                  </span>
                  <pre className="mono-text" style={{
                    fontSize: '0.6875rem',
                    background: 'var(--bg-dark)',
                    color: 'color-mix(in srgb, var(--agent-vision) 60%, var(--text-primary))',
                    borderRadius: 'var(--radius-md)',
                    padding: '1rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                    maxHeight: '20rem', overflow: 'auto', lineHeight: 1.6,
                    border: '1px solid var(--bg-dark-secondary)',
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
