/**
 * usePrismContext — Context state management (Notion, Nexus, refresh).
 *
 * v2 adapter: Uses window.prism.settings.get() and window.prism.blocks.*
 * instead of legacy window.prism.getContextStatus/refreshContext.
 */
import { useState, useCallback, useEffect } from 'react';
import { CONTEXT_REFRESH_DELAY_MS, CONTEXT_REFRESH_INTERVAL_MS } from '../lib/constants';

export interface ContextStatus {
  loaded: boolean;
  contextLength: number;
  contextPreview: string;
}

export interface ContextRefreshResult {
  contextLength: number;
  notionLoaded: boolean;
  nexusLoaded: boolean;
  notionLastEdited: string | null;
}

export function usePrismContext() {
  const [context, setContext] = useState('');
  const [feedSynced, setFeedSynced] = useState(false);
  const [feedLastEdited, setFeedLastEdited] = useState<string | null>(null);
  const [contextStatus, setContextStatus] = useState<ContextStatus | null>(null);
  const [lastContextRefresh, setLastContextRefresh] = useState<number | null>(null);
  const [contextRefreshResult, setContextRefreshResult] = useState<ContextRefreshResult | null>(null);

  const refreshContext = useCallback(async () => {
    try {
      // v2: blocks-based context refresh — get all memory blocks
      const blocks = await window.prism.blocks.getAll();
      if (blocks) {
        const totalLength = JSON.stringify(blocks).length;
        setLastContextRefresh(Date.now());
        setContextRefreshResult({
          contextLength: totalLength,
          notionLoaded: true,
          nexusLoaded: true,
          notionLastEdited: null,
        });
        setContextStatus({
          loaded: true,
          contextLength: totalLength,
          contextPreview: `${Object.keys(blocks).length} memory blocks loaded`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      console.warn('[Prism] Context refresh failed:', msg);
    }
  }, []);

  // Auto-refresh: 30s initial delay, then every 5 minutes
  useEffect(() => {
    const initialTimeout = setTimeout(refreshContext, CONTEXT_REFRESH_DELAY_MS);
    const interval = setInterval(refreshContext, CONTEXT_REFRESH_INTERVAL_MS);
    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, [refreshContext]);

  return {
    context, setContext,
    feedSynced, setFeedSynced,
    feedLastEdited, setFeedLastEdited,
    contextStatus, setContextStatus,
    lastContextRefresh, setLastContextRefresh,
    contextRefreshResult, setContextRefreshResult,
    refreshContext,
  } as const;
}
