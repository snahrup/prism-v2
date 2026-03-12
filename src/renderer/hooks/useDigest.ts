/**
 * useDigest — Digest pipeline, background digest.
 *
 * v2 adapter: Subscribes to window.prism.digest.onComplete() and uses
 * window.prism.sessions.* for persistence.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import type { TranscriptEntry } from '@shared/types';
import type { AssistantMode } from '@shared/types';
import { BG_DIGEST_INTERVAL_MS, BG_DIGEST_MIN_INTERVAL_MS, BG_DIGEST_ENTRY_THRESHOLD } from '../lib/constants';

type PipelineStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export type PipelineStep = { label: string; desc: string; status: PipelineStatus; detail?: string };

interface UseDigestOpts {
  pushError: (msg: string) => void;
  addSuggestion: (text: string) => void;
  getView: () => string;
  getTranscriptSnapshot: () => TranscriptEntry[];
  getSuggestionsSnapshot: () => string[];
  getContext: () => string;
  getMode: () => AssistantMode;
  getSessionStartTime: () => number;
  getSessionId: () => string;
}

export function useDigest({
  pushError,
  addSuggestion,
  getView,
  getTranscriptSnapshot,
  getSuggestionsSnapshot,
  getContext,
  getMode,
  getSessionStartTime,
  getSessionId,
}: UseDigestOpts) {
  const [digestText, setDigestText] = useState('');
  const [isDigesting, setIsDigesting] = useState(false);
  const [digestPipeline, setDigestPipeline] = useState<PipelineStep[]>([]);
  const [bgDigestStatus, setBgDigestStatus] = useState<
    null | 'running' | { success: boolean; detail: string; timestamp: number }
  >(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const bgDigestBusyRef = useRef(false);
  const lastBgDigestRef = useRef(0);
  const lastDigestedCountRef = useRef(0);

  // v2: Subscribe to digest completion events
  // ipc-bridge broadcasts { digest, sessionId, contextUpdates, timestamp }
  // on success, or { error } on failure.
  useEffect(() => {
    const dispose = window.prism.digest.onComplete((data: unknown) => {
      const d = data as { digest?: string; text?: string; error?: string };
      const digestContent = d.digest ?? d.text;
      if (digestContent) {
        setDigestText(digestContent);
        setIsDigesting(false);
        addSuggestion('Digest generated successfully.');
      } else if (d.error) {
        setIsDigesting(false);
        pushError(`Digest failed: ${d.error}`);
      }
    });
    return () => dispose();
  }, [addSuggestion, pushError]);

  // Manual digest generation
  const generateDigest = useCallback(async () => {
    setIsDigesting(true);

    const steps: PipelineStep[] = [
      { label: 'AI Digest', desc: 'Analyzing transcript + insights', status: 'running' },
      { label: 'Session Save', desc: 'Save digest to local session file', status: 'pending' },
      { label: 'Context Reload', desc: 'Reload context into AI engine', status: 'pending' },
    ];
    setDigestPipeline([...steps]);

    const updateStep = (idx: number, patch: Partial<PipelineStep>) => {
      steps[idx] = { ...steps[idx], ...patch };
      setDigestPipeline([...steps]);
    };

    const transcriptSnapshot = [...getTranscriptSnapshot()];
    const suggestionsSnapshot = [...getSuggestionsSnapshot()];

    const fullTranscript = transcriptSnapshot
      .filter((e) => e.isFinal)
      .map((e) => `[${new Date(e.timestamp).toLocaleTimeString()}] ${e.speaker}: ${e.text}`)
      .join('\n');

    const conversationLog = suggestionsSnapshot
      .map((s, i) => `[Insight ${i + 1}]\n${s}`)
      .join('\n\n');

    // Step 1: Generate digest via Summary Agent
    try {
      const result = await window.prism.digest.generate(
        fullTranscript.substring(0, 8000),
        conversationLog.substring(0, 4000),
      );
      // IPC returns { success, response: DigestResult | null }
      // DigestResult has a .rawText field with the markdown string
      let digest = '';
      if (typeof result === 'string') {
        digest = result;
      } else if (result && typeof result === 'object') {
        const r = result as { response?: { rawText?: string } | string | null; success?: boolean };
        if (typeof r.response === 'string') {
          digest = r.response;
        } else if (r.response && typeof r.response === 'object' && r.response.rawText) {
          digest = r.response.rawText;
        }
      }
      setDigestText(digest);
      updateStep(0, { status: 'done', detail: `${digest.length} chars` });

      setIsDigesting(false);

      // Step 2: Session data is persisted via observation log
      updateStep(1, { status: 'done', detail: 'Auto-persisted' });

      // Step 3: Context reload
      updateStep(2, { status: 'running' });
      try {
        const blocks = await window.prism.blocks.getAll();
        if (blocks) {
          updateStep(2, { status: 'done', detail: `${Object.keys(blocks).length} blocks loaded` });
        } else {
          updateStep(2, { status: 'skipped', detail: 'No blocks available' });
        }
      } catch {
        updateStep(2, { status: 'failed', detail: 'Context reload failed' });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setDigestText(`Error generating digest: ${msg}`);
      updateStep(0, { status: 'failed', detail: msg });
      setIsDigesting(false);
    }
  }, [getTranscriptSnapshot, getSuggestionsSnapshot]);

  // Background auto-digest
  const runBackgroundDigest = useCallback(async () => {
    if (bgDigestBusyRef.current) return;
    if (getView() === 'digest') return;
    bgDigestBusyRef.current = true;
    setBgDigestStatus('running');

    try {
      const transcriptSnapshot = [...getTranscriptSnapshot()];
      const fullTranscript = transcriptSnapshot
        .filter((e) => e.isFinal)
        .map((e) => `[${new Date(e.timestamp).toLocaleTimeString()}] ${e.speaker}: ${e.text}`)
        .join('\n');

      await window.prism.digest.generate(fullTranscript.substring(0, 6000));

      lastBgDigestRef.current = Date.now();
      lastDigestedCountRef.current = transcriptSnapshot.filter((e) => e.isFinal).length;
      const ts = Date.now();
      setBgDigestStatus({ success: true, detail: 'Auto-digest saved', timestamp: ts });
      setTimeout(() => setBgDigestStatus((prev) =>
        prev && typeof prev === 'object' && prev.timestamp === ts ? null : prev
      ), 15_000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setBgDigestStatus({ success: false, detail: msg, timestamp: Date.now() });
    } finally {
      bgDigestBusyRef.current = false;
    }
  }, [getView, getTranscriptSnapshot]);

  // Auto-digest interval
  useEffect(() => {
    const interval = setInterval(() => {
      const transcriptSnapshot = getTranscriptSnapshot();
      const finalCount = transcriptSnapshot.filter((e) => e.isFinal).length;
      const timeSinceLast = Date.now() - lastBgDigestRef.current;

      if (finalCount < 10) return;
      if (timeSinceLast >= BG_DIGEST_MIN_INTERVAL_MS || (finalCount - lastDigestedCountRef.current) >= BG_DIGEST_ENTRY_THRESHOLD) {
        runBackgroundDigest();
      }
    }, BG_DIGEST_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [runBackgroundDigest, getTranscriptSnapshot]);

  // Sync digest to Notion via Chat Agent directive
  const syncToNotion = useCallback(async () => {
    if (isSyncing || !digestText) return;
    setIsSyncing(true);
    try {
      await window.prism.chat.send({
        text: `NOTION UPDATE: Session Digest\n\n${digestText}`,
      });
      addSuggestion('Digest synced to Notion.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Notion sync failed';
      pushError(msg);
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing, digestText, addSuggestion, pushError]);

  return {
    digestText, setDigestText,
    isDigesting, setIsDigesting,
    digestPipeline, setDigestPipeline,
    bgDigestStatus,
    isSyncing,
    generateDigest, runBackgroundDigest, syncToNotion,
  } as const;
}
