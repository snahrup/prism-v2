/**
 * StatusJobsView — MDM Weekly Status Report generation.
 *
 * Ported directly from Prism v1. Runs .bat scripts for:
 *   - Weekly Update (email preview + slide update)
 *   - Status Slide (Jira -> PPTX -> OneDrive)
 *   - Status Email (Jira -> HTML -> Outlook draft)
 *
 * Live terminal output, HTML email preview, PPTX SharePoint link,
 * AI guidance modal, date picker with reporting period display.
 */
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Play,
  Eye,
  Square,
  Loader2,
  Terminal,
  FileText,
  Mail,
  Presentation,
  Trash2,
  X,
  ExternalLink,
  Pencil,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface StatusJob {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  batPath: string;
  previewArgs?: string[];
  previewLabel?: string;
}

const JOBS: StatusJob[] = [
  {
    id: 'weekly-update',
    label: 'Weekly Update',
    description: 'Full pipeline: email preview + slide update',
    icon: FileText,
    batPath: 'weekly_update.bat',
  },
  {
    id: 'status-slide',
    label: 'Status Slide',
    description: 'Jira \u2192 Prism \u2192 PPTX slide \u2192 OneDrive',
    icon: Presentation,
    batPath: 'status_slide.bat',
    previewArgs: ['--dry-run'],
    previewLabel: 'Dry Run',
  },
  {
    id: 'status-email',
    label: 'Status Email',
    description: 'Jira \u2192 Prism \u2192 HTML \u2192 Outlook draft',
    icon: Mail,
    batPath: 'status_email.bat',
    previewArgs: ['--preview-only'],
    previewLabel: 'Preview',
  },
];

interface OutputLine {
  text: string;
  stream: 'stdout' | 'stderr';
  timestamp: number;
}

const MAX_OUTPUT_LINES = 1000;

// Regex to detect preview file path from generate_status.py output
const PREVIEW_PATH_RE = /Preview:\s*(.+\.html)\s*$/i;
// Regex to detect PPTX file path from update_slide.py output
const SLIDE_FILE_RE = /SlideFile:\s*(.+\.pptx)\s*$/i;
// Machine-readable AI status markers from generate_status.py
const AI_STATUS_RE = /@@PRISM_AI_STATUS:(\w+)@@/;

type AiStatus = 'idle' | 'running' | 'success' | 'failed';

export function StatusJobsView() {
  const [runningJobs, setRunningJobs] = useState<Set<string>>(new Set());
  const [output, setOutput] = useState<OutputLine[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const outputEndRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // "Run as of" date state — defaults to today
  const [runAsOfDate, setRunAsOfDate] = useState(() => {
    const d = new Date();
    return d.toISOString().split('T')[0];
  });

  // Guidance modal state
  const [guidanceByJob, setGuidanceByJob] = useState<Record<string, string>>({});
  const [guidanceModalJob, setGuidanceModalJob] = useState<string | null>(null);
  const [guidanceModalText, setGuidanceModalText] = useState('');

  // Preview panel state
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);

  // PPTX slide file state (shown instead of HTML preview when detected)
  const [slideFilePath, setSlideFilePath] = useState<string | null>(null);
  const [slideFileName, setSlideFileName] = useState<string>('');

  // AI status tracking — parsed from @@PRISM_AI_STATUS:...@@ markers
  const [aiStatus, setAiStatus] = useState<AiStatus>('idle');

  // Auto-scroll to bottom when new output arrives
  useEffect(() => {
    if (autoScrollRef.current && outputEndRef.current) {
      outputEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [output]);

  // Track scroll position to disable auto-scroll when user scrolls up
  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 50;
    autoScrollRef.current = atBottom;
  }, []);

  // Subscribe to output and completion events
  useEffect(() => {
    const disposeOutput = window.prism.statusJobs.onOutput(({ jobId, line, stream }) => {
      const isStatusMarker = AI_STATUS_RE.test(line);

      // Don't render machine-readable status markers in the terminal
      if (!isStatusMarker) {
        setOutput((prev) => {
          const next = [...prev, { text: line, stream, timestamp: Date.now() }];
          return next.length > MAX_OUTPUT_LINES ? next.slice(-MAX_OUTPUT_LINES) : next;
        });
      }

      // Detect metadata from stdout (always runs, even for hidden marker lines)
      if (stream === 'stdout') {
        const htmlMatch = line.match(PREVIEW_PATH_RE);
        if (htmlMatch) {
          loadPreview(htmlMatch[1].trim(), jobId);
        }
        const slideMatch = line.match(SLIDE_FILE_RE);
        if (slideMatch) {
          const fullPath = slideMatch[1].trim();
          const name = fullPath.split(/[\\/]/).pop() || fullPath;
          setSlideFilePath(fullPath);
          setSlideFileName(name);
        }
        // Detect AI status markers
        const aiMatch = line.match(AI_STATUS_RE);
        if (aiMatch) {
          setAiStatus(aiMatch[1].toLowerCase() as AiStatus);
        }
        // Also detect "Running through Claude" as running state
        if (line.includes('Running through Claude')) {
          setAiStatus('running');
        }
        // Detect legacy "AI unavailable" fallback (no marker)
        if (line.includes('AI unavailable')) {
          setAiStatus('failed');
        }
      }
    });

    const disposeComplete = window.prism.statusJobs.onComplete(({ jobId, code }) => {
      setRunningJobs((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
      setOutput((prev) => [
        ...prev,
        {
          text: `\n\u2501\u2501\u2501 ${jobId} finished (exit code: ${code ?? 'unknown'}) \u2501\u2501\u2501\n`,
          stream: code === 0 ? 'stdout' : 'stderr',
          timestamp: Date.now(),
        },
      ]);
    });

    return () => {
      disposeOutput();
      disposeComplete();
    };
  }, []);

  const loadPreview = useCallback(async (filePath: string, jobId: string) => {
    setPreviewLoading(true);
    try {
      const html = await window.prism.statusJobs.readPreview(filePath);
      if (html) {
        const job = JOBS.find((j) => j.id === jobId);
        setPreviewHtml(html);
        setPreviewLabel(job?.label || jobId);
      }
    } catch (err) {
      console.error('[StatusJobs] Failed to load preview:', err);
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  const runJob = useCallback(async (jobId: string, extraArgs?: string[]) => {
    if (runningJobs.has(jobId)) return;

    setActiveJobId(jobId);
    setRunningJobs((prev) => new Set(prev).add(jobId));
    setAiStatus('idle');
    autoScrollRef.current = true;

    // Inject --date if set
    const allArgs = [...(extraArgs || [])];
    if (runAsOfDate) {
      allArgs.push('--date', runAsOfDate);
    }

    // Inject --guidance if user provided direction for this job
    const guidance = guidanceByJob[jobId]?.trim();
    if (guidance) {
      allArgs.push('--guidance', guidance);
    }

    // Add header line
    const job = JOBS.find((j) => j.id === jobId);
    const modeLabel = allArgs.length ? ` (${allArgs.join(' ')})` : '';
    setOutput((prev) => [
      ...prev,
      {
        text: `\n\u2501\u2501\u2501 Running: ${job?.label || jobId}${modeLabel} \u2501\u2501\u2501\n`,
        stream: 'stdout',
        timestamp: Date.now(),
      },
    ]);

    if (guidance) {
      setOutput((prev) => [
        ...prev,
        { text: `  \u{1F4DD} Guidance: ${guidance}`, stream: 'stdout', timestamp: Date.now() },
      ]);
    }

    try {
      await window.prism.statusJobs.run(jobId, allArgs.length > 0 ? allArgs : undefined);
    } catch (err: any) {
      setOutput((prev) => [
        ...prev,
        { text: `Error: ${err?.message || 'Failed to start job'}`, stream: 'stderr', timestamp: Date.now() },
      ]);
      setRunningJobs((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  }, [runningJobs, guidanceByJob, runAsOfDate]);

  const killJob = useCallback(async (jobId: string) => {
    try {
      await window.prism.statusJobs.kill(jobId);
    } catch { /* ignore */ }
  }, []);

  const clearOutput = useCallback(() => {
    setOutput([]);
  }, []);

  // Compute reporting period (Wed->Tue) to match Python's _reporting_period_start()
  const reportingPeriod = useMemo(() => {
    if (!runAsOfDate) return '';
    const d = new Date(runAsOfDate + 'T00:00:00');
    const jsDay = d.getDay(); // 0=Sun
    const pyWeekday = (jsDay + 6) % 7; // Convert to Python: 0=Mon
    let daysSinceWed = (pyWeekday - 2 + 7) % 7;
    if (daysSinceWed === 0) daysSinceWed = 7;
    const start = new Date(d);
    start.setDate(start.getDate() - daysSinceWed);
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return `${start.getMonth() + 1}/${start.getDate()} (Wed) \u2192 ${d.getMonth() + 1}/${d.getDate()} (${days[jsDay]})`;
  }, [runAsOfDate]);

  const isAnyRunning = runningJobs.size > 0;
  const hasPreview = !!previewHtml || !!slideFilePath;

  return (
    <div className="prism-grid-bg gs-page-enter" style={{
      display: 'flex', flexDirection: 'column', height: '100%',
      overflow: 'hidden', padding: '1.5rem', gap: '1rem',
    }}>
      {/* Run as of date */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <label className="ui-text" style={{
            fontSize: '0.6875rem', fontWeight: 500, color: 'var(--text-tertiary)',
            textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap',
          }}>
            Run as of
          </label>
          <input
            type="date"
            value={runAsOfDate}
            onChange={(e) => setRunAsOfDate(e.target.value)}
            style={{
              height: '2rem', padding: '0 0.5rem', borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)', background: 'var(--bg-primary)',
              fontSize: '0.875rem', color: 'var(--text-primary)',
              fontFamily: 'var(--font-ui)',
            }}
          />
        </div>
        {reportingPeriod && (
          <span className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
            Period: <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{reportingPeriod}</span>
          </span>
        )}
      </div>

      {/* Job cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', flexShrink: 0 }}>
        {JOBS.map((job, i) => {
          const isRunning = runningJobs.has(job.id);
          const Icon = job.icon;
          return (
            <div
              key={job.id}
              className="gs-stagger-card"
              style={{
                '--i': i,
                border: `1px solid ${isRunning ? 'var(--accent-warning-border, rgba(196, 148, 75, 0.4))' : 'var(--border-subtle)'}`,
                borderRadius: 'var(--radius-md)',
                padding: '1rem',
                background: isRunning ? 'var(--accent-warning-wash, rgba(196, 148, 75, 0.05))' : 'var(--bg-secondary)',
                display: 'flex', flexDirection: 'column', gap: '0.5rem',
                transition: 'border-color var(--duration-fast)',
              } as React.CSSProperties}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Icon size={16} style={{ color: 'var(--text-tertiary)' }} />
                  <span className="ui-text" style={{ fontWeight: 500, fontSize: '0.875rem' }}>{job.label}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  {(job.id === 'status-slide' || job.id === 'status-email') && (
                    <button
                      style={{
                        position: 'relative', padding: '0.25rem', borderRadius: 'var(--radius-sm)',
                        border: 'none', cursor: 'pointer', transition: 'all var(--duration-fast)',
                        background: guidanceByJob[job.id]?.trim() ? 'var(--accent-warning-muted, rgba(196, 148, 75, 0.1))' : 'transparent',
                        color: guidanceByJob[job.id]?.trim() ? 'var(--accent-warning)' : 'var(--text-tertiary)',
                      }}
                      title={guidanceByJob[job.id]?.trim() ? 'Edit AI guidance (active)' : 'Add AI guidance'}
                      onClick={() => {
                        setGuidanceModalJob(job.id);
                        setGuidanceModalText(guidanceByJob[job.id] || '');
                      }}
                    >
                      <Pencil size={14} />
                      {guidanceByJob[job.id]?.trim() && (
                        <span style={{
                          position: 'absolute', top: '-2px', right: '-2px',
                          width: '0.5rem', height: '0.5rem', borderRadius: '50%',
                          background: 'var(--accent-warning)',
                        }} />
                      )}
                    </button>
                  )}
                  {isRunning && (
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: '0.25rem',
                      fontSize: '0.625rem', padding: '0.125rem 0.375rem',
                      borderRadius: 'var(--radius-sm)', border: '1px solid var(--accent-warning-border, rgba(196, 148, 75, 0.4))',
                      color: 'var(--accent-warning)',
                    }}>
                      <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} />
                      Running
                    </span>
                  )}
                </div>
              </div>

              <p className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{job.description}</p>

              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem' }}>
                {isRunning ? (
                  <button
                    style={{
                      flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      gap: '0.25rem', height: '1.75rem', fontSize: '0.75rem',
                      borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                      background: 'var(--accent-error)', color: 'white',
                      fontFamily: 'var(--font-ui)', fontWeight: 500,
                    }}
                    onClick={() => killJob(job.id)}
                  >
                    <Square size={12} /> Stop
                  </button>
                ) : (
                  <>
                    {job.previewArgs && (
                      <button
                        style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          gap: '0.25rem', height: '1.75rem', fontSize: '0.75rem',
                          padding: '0 0.75rem', borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-subtle)', cursor: 'pointer',
                          background: 'transparent', color: 'var(--text-secondary)',
                          fontFamily: 'var(--font-ui)', fontWeight: 500,
                        }}
                        onClick={() => runJob(job.id, job.previewArgs)}
                      >
                        <Eye size={12} /> {job.previewLabel || 'Preview'}
                      </button>
                    )}
                    <button
                      style={{
                        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        gap: '0.25rem', height: '1.75rem', fontSize: '0.75rem',
                        borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                        background: 'var(--accent-primary)', color: 'white',
                        fontFamily: 'var(--font-ui)', fontWeight: 500,
                      }}
                      onClick={() => runJob(job.id)}
                    >
                      <Play size={12} /> Run
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Terminal + Preview split */}
      <div style={{
        flex: 1, minHeight: 0, display: 'flex',
        gap: hasPreview ? '0.75rem' : 0,
      }}>
        {/* Terminal output */}
        <div style={{
          width: hasPreview ? '50%' : '100%',
          display: 'flex', flexDirection: 'column',
          border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)',
          overflow: 'hidden', background: 'var(--bg-dark, #1A1916)',
          transition: 'width var(--duration-normal)',
        }}>
          {/* Terminal header */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '0.375rem 0.75rem', background: 'var(--bg-dark-secondary, #242220)',
            borderBottom: '1px solid rgba(255,255,255,0.06)', flexShrink: 0,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Terminal size={14} style={{ color: 'var(--text-tertiary)' }} />
              <span style={{
                fontSize: '0.75rem', color: 'var(--text-tertiary)',
                fontFamily: 'var(--font-mono)',
              }}>
                {isAnyRunning
                  ? `Running: ${[...runningJobs].join(', ')}`
                  : output.length > 0
                    ? `${output.length} lines`
                    : 'Ready'}
              </span>
              {/* AI Status Badge */}
              {aiStatus !== 'idle' && (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: '0.25rem',
                  fontSize: '0.625rem', fontWeight: 600, padding: '0.125rem 0.5rem',
                  borderRadius: 'var(--radius-sm)', fontFamily: 'var(--font-ui)',
                  textTransform: 'uppercase', letterSpacing: '0.05em',
                  ...(aiStatus === 'success' ? {
                    background: 'color-mix(in srgb, var(--accent-success) 15%, transparent)',
                    color: 'var(--accent-success)',
                    border: '1px solid color-mix(in srgb, var(--accent-success) 30%, transparent)',
                  } : aiStatus === 'failed' ? {
                    background: 'color-mix(in srgb, var(--accent-error) 15%, transparent)',
                    color: 'var(--accent-error)',
                    border: '1px solid color-mix(in srgb, var(--accent-error) 30%, transparent)',
                  } : {
                    background: 'color-mix(in srgb, var(--accent-info) 15%, transparent)',
                    color: 'var(--accent-info)',
                    border: '1px solid color-mix(in srgb, var(--accent-info) 30%, transparent)',
                  }),
                }}>
                  {aiStatus === 'running' && (
                    <Loader2 size={10} style={{ animation: 'spin 1s linear infinite' }} />
                  )}
                  {aiStatus === 'success' ? 'AI Polish' : aiStatus === 'failed' ? 'AI Skipped' : 'AI Working'}
                </span>
              )}
            </div>
            <button
              style={{
                display: 'flex', alignItems: 'center', gap: '0.25rem',
                height: '1.5rem', padding: '0 0.5rem', fontSize: '0.625rem',
                borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                background: 'transparent', color: 'var(--text-tertiary)',
                fontFamily: 'var(--font-ui)',
                opacity: output.length === 0 ? 0.3 : 1,
              }}
              onClick={clearOutput}
              disabled={output.length === 0}
            >
              <Trash2 size={12} /> Clear
            </button>
          </div>

          {/* Output area */}
          <div
            ref={scrollContainerRef}
            style={{
              flex: 1, minHeight: 0, overflowY: 'auto',
              padding: '0.75rem', fontFamily: 'var(--font-mono)',
              fontSize: '0.75rem', lineHeight: 1.6,
            }}
            onScroll={handleScroll}
          >
            {output.length === 0 ? (
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                height: '100%', color: 'rgba(255,255,255,0.2)',
              }}>
                <div style={{ textAlign: 'center' }}>
                  <Terminal size={32} className="gs-float" style={{ margin: '0 auto 0.5rem', opacity: 0.3 }} />
                  <p style={{ fontSize: '0.875rem' }}>Click a button above to run a status job</p>
                  <p style={{ fontSize: '0.625rem', marginTop: '0.25rem', opacity: 0.5 }}>Output will appear here</p>
                </div>
              </div>
            ) : (
              output.map((line, i) => (
                <div
                  key={i}
                  style={{
                    whiteSpace: 'pre-wrap', wordBreak: 'break-all',
                    color: line.stream === 'stderr'
                      ? '#D4817A'
                      : line.text.startsWith('\u2501\u2501\u2501')
                        ? '#D4A574'
                        : '#A8A29E',
                    fontWeight: line.text.startsWith('\u2501\u2501\u2501') ? 700 : 400,
                  }}
                >
                  {line.text}
                </div>
              ))
            )}
            <div ref={outputEndRef} />
          </div>
        </div>

        {/* Preview panel */}
        {hasPreview && (
          <div style={{
            width: '50%', display: 'flex', flexDirection: 'column',
            border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)',
            overflow: 'hidden', background: 'var(--bg-secondary)',
          }}>
            {/* Preview header */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '0.375rem 0.75rem', background: 'var(--bg-tertiary)',
              borderBottom: '1px solid var(--border-subtle)', flexShrink: 0,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Eye size={14} style={{ color: 'var(--text-tertiary)' }} />
                <span className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 500 }}>
                  {previewLoading
                    ? 'Loading preview...'
                    : previewHtml
                      ? `Preview: ${previewLabel}`
                      : `Slide: ${slideFileName}`}
                </span>
              </div>
              <button
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  height: '1.5rem', width: '1.5rem', borderRadius: 'var(--radius-sm)',
                  border: 'none', cursor: 'pointer',
                  background: 'transparent', color: 'var(--text-tertiary)',
                }}
                onClick={() => {
                  setPreviewHtml(null);
                  setPreviewLabel('');
                  setSlideFilePath(null);
                  setSlideFileName('');
                }}
              >
                <X size={14} />
              </button>
            </div>

            {/* Preview content */}
            <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
              {previewLoading ? (
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  height: '100%', background: 'white',
                }}>
                  <Loader2 size={24} style={{ animation: 'spin 1s linear infinite', color: 'var(--text-tertiary)' }} />
                </div>
              ) : previewHtml ? (
                <iframe
                  srcDoc={previewHtml}
                  sandbox="allow-same-origin"
                  style={{ width: '100%', height: '100%', border: 'none', background: '#ffffff' }}
                  title="Email Preview"
                />
              ) : slideFilePath ? (
                <div style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center',
                  justifyContent: 'center', height: '100%', gap: '1.25rem', padding: '1.5rem',
                }}>
                  <Presentation size={64} className="gs-float" style={{ color: 'var(--text-tertiary)', opacity: 0.3 }} />
                  <div style={{ textAlign: 'center' }}>
                    <p className="ui-text" style={{ fontSize: '0.875rem', fontWeight: 500 }}>{slideFileName}</p>
                    <p className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>
                      PPTX cannot be previewed inline
                    </p>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%', maxWidth: '16rem' }}>
                    <button
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        gap: '0.5rem', height: '2.25rem', fontSize: '0.75rem',
                        borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                        background: 'var(--accent-primary)', color: 'white', width: '100%',
                        fontFamily: 'var(--font-ui)', fontWeight: 500,
                      }}
                      onClick={async () => {
                        const url = await window.prism.statusJobs.getSharePointUrl(slideFileName);
                        window.open(url, '_blank');
                      }}
                    >
                      <ExternalLink size={14} /> Open on SharePoint
                    </button>
                    <p className="ui-text" style={{
                      fontSize: '0.625rem', color: 'var(--text-tertiary)',
                      textAlign: 'center', marginTop: '0.25rem', opacity: 0.6,
                    }}>
                      Opens in PowerPoint Online in your browser
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Guidance modal */}
      {guidanceModalJob && (
        <div className="gs-modal-backdrop" style={{
          position: 'fixed', inset: 0, zIndex: 50,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.5)',
        }}>
          <div className="gs-modal-enter" style={{
            background: 'var(--bg-secondary)', border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-md)',
            width: '100%', maxWidth: '28rem', margin: '0 1rem',
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-subtle)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Pencil size={16} style={{ color: 'var(--accent-warning)' }} />
                <span className="ui-text" style={{ fontWeight: 500, fontSize: '0.875rem' }}>
                  AI Guidance — {JOBS.find((j) => j.id === guidanceModalJob)?.label}
                </span>
              </div>
              <button
                style={{
                  padding: '0.25rem', border: 'none', cursor: 'pointer',
                  background: 'transparent', color: 'var(--text-tertiary)',
                }}
                onClick={() => setGuidanceModalJob(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '1rem' }}>
              <p className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginBottom: '0.75rem' }}>
                Give the AI priority direction for this run. This overrides default behavior — emphasize wins, call out specific projects, set the tone.
              </p>
              <textarea
                style={{
                  width: '100%', height: '8rem', borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)', background: 'var(--bg-primary)',
                  padding: '0.5rem 0.75rem', fontSize: '0.875rem', resize: 'none',
                  color: 'var(--text-primary)', fontFamily: 'var(--font-ui)',
                }}
                placeholder="e.g., We finally got the FMD overnight load working and found the root cause of the cycle issue. Emphasize that breakthrough &#x2014; we're feeling really confident about the project trajectory."
                value={guidanceModalText}
                onChange={(e) => setGuidanceModalText(e.target.value)}
                autoFocus
              />
              <div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                marginTop: '0.75rem',
              }}>
                {guidanceModalText.trim() ? (
                  <button
                    style={{
                      fontSize: '0.75rem', color: 'var(--text-tertiary)',
                      background: 'transparent', border: 'none', cursor: 'pointer',
                      fontFamily: 'var(--font-ui)',
                    }}
                    onClick={() => {
                      setGuidanceModalText('');
                      setGuidanceByJob((prev) => {
                        const next = { ...prev };
                        delete next[guidanceModalJob!];
                        return next;
                      });
                      setGuidanceModalJob(null);
                    }}
                  >
                    Clear guidance
                  </button>
                ) : <div />}
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    style={{
                      height: '1.75rem', padding: '0 0.75rem', fontSize: '0.75rem',
                      borderRadius: 'var(--radius-sm)', cursor: 'pointer',
                      border: '1px solid var(--border-subtle)', background: 'transparent',
                      color: 'var(--text-secondary)', fontFamily: 'var(--font-ui)', fontWeight: 500,
                    }}
                    onClick={() => setGuidanceModalJob(null)}
                  >
                    Cancel
                  </button>
                  <button
                    style={{
                      height: '1.75rem', padding: '0 0.75rem', fontSize: '0.75rem',
                      borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                      background: 'var(--accent-primary)', color: 'white',
                      fontFamily: 'var(--font-ui)', fontWeight: 500,
                    }}
                    onClick={() => {
                      setGuidanceByJob((prev) => ({
                        ...prev,
                        [guidanceModalJob!]: guidanceModalText,
                      }));
                      setGuidanceModalJob(null);
                    }}
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default StatusJobsView;
