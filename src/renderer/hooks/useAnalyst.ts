/**
 * useAnalyst — Ambient coaching suggestions from the Analyst agent.
 *
 * v2 adapter: Subscribes to window.prism.analyst.onSuggestion() instead
 * of legacy analyst:suggestion-start/delta/end channels.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { MAX_SUGGESTIONS } from '../lib/constants';
import { stripDirectiveLines, isNoiseResponse } from '../lib/directives';
import type { StreamCoordinator } from './useStreamCoordinator';

interface UseAnalystOpts {
  pushError: (msg: string) => void;
  coordinator: StreamCoordinator;
}

export function useAnalyst({ pushError, coordinator }: UseAnalystOpts) {
  const [suggestions, setSuggestions] = useState<string[]>([
    'Prism is online and listening. Your agents are warming up — insights will appear here as I observe your workflow.',
  ]);
  const [insightScreenshots, setInsightScreenshots] = useState<Record<string, string>>({});
  const [debugContext, setDebugContext] = useState<unknown>(null);

  // Snapshot ref for suggestions
  const suggestionsRef = useRef(suggestions);
  useEffect(() => { suggestionsRef.current = suggestions; }, [suggestions]);

  const addSuggestion = useCallback((text: string) => {
    setSuggestions((prev) => {
      const updated = [...prev, text];
      return updated.length > MAX_SUGGESTIONS ? updated.slice(-MAX_SUGGESTIONS) : updated;
    });
  }, []);

  const getSuggestionsSnapshot = useCallback(() => suggestionsRef.current, []);

  // v2: Subscribe to analyst suggestion events
  useEffect(() => {
    const disposers = [
      window.prism.analyst.onSuggestion((report: unknown) => {
        const r = report as { type?: string; text?: string; delta?: string; error?: string };

        if (r.type === 'start') {
          coordinator.claimStream('analyze');
          coordinator.setIsStreaming(true);
          coordinator.setCurrentStreaming('');
          coordinator.resetAnalystAcc();
        } else if (r.type === 'delta' && r.delta) {
          coordinator.feedAnalystDelta(r.delta);
        } else if (r.type === 'end' && r.text) {
          coordinator.finishAnalyst();
          const cleanText = stripDirectiveLines(r.text);
          if (cleanText && !isNoiseResponse(cleanText)) {
            addSuggestion(cleanText);
          }
        } else if (r.type === 'error' && r.error) {
          coordinator.finishAnalyst();
          pushError(r.error);
        } else if (r.text) {
          // Simple text suggestion (non-streaming)
          const cleanText = stripDirectiveLines(r.text);
          if (cleanText && !isNoiseResponse(cleanText)) {
            addSuggestion(cleanText);
          }
        }
      }),
    ];

    return () => disposers.forEach((d) => d());
  }, [pushError, coordinator, addSuggestion]);

  return {
    suggestions, setSuggestions, insightScreenshots, setInsightScreenshots,
    debugContext,
    addSuggestion, getSuggestionsSnapshot,
  } as const;
}
