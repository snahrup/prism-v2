/**
 * useSubprocesses — Tracks active Claude Code subprocess sessions.
 *
 * Subscribes to subprocess events (spawn, output, status, exit) from
 * window.prism.subprocess and provides state + actions for the UI.
 */
import { useState, useEffect, useCallback, useRef } from 'react';

export interface SubprocessCard {
  id: string;
  repo: string;
  repoName: string;
  task: string;
  status: string;
  spawnedAt: number;
  lastActivity: number;
  outputTail: string[];
  conversationLog: Array<{
    id: string;
    timestamp: number;
    direction: 'to-subprocess' | 'from-subprocess';
    content: string;
    type: string;
  }>;
}

const MAX_CONVERSATION_LOG = 500;

export function useSubprocesses() {
  const [subprocesses, setSubprocesses] = useState<SubprocessCard[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  // Track mount state for async safety
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Load existing on mount
  useEffect(() => {
    if (!window.prism?.subprocess) return;
    window.prism.subprocess.list().then((list: any[]) => {
      if (list?.length) {
        setSubprocesses(list.map((sp: any) => ({
          id: sp.id,
          repo: sp.repo,
          repoName: sp.repoName,
          task: sp.task,
          status: sp.status,
          spawnedAt: sp.spawnedAt,
          lastActivity: sp.lastActivity || sp.spawnedAt,
          outputTail: [],
          conversationLog: sp.conversationLog || [],
        })));
      }
    }).catch(() => {});
  }, []);

  // Subscribe to real-time events
  useEffect(() => {
    if (!window.prism?.subprocess) return;

    const disposers = [
      window.prism.subprocess.onSpawned((info: any) => {
        setSubprocesses(prev => {
          if (prev.some(s => s.id === info.id)) return prev;
          return [...prev, {
            id: info.id,
            repo: info.repo,
            repoName: info.repoName,
            task: info.task,
            status: info.status,
            spawnedAt: info.spawnedAt,
            lastActivity: info.spawnedAt,
            outputTail: [],
            conversationLog: info.conversationLog || [],
          }];
        });
      }),

      window.prism.subprocess.onOutput((data: any) => {
        setSubprocesses(prev => prev.map(sp => {
          if (sp.id !== data.id) return sp;
          const newEntry = {
            id: `sm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            direction: (data.direction || 'from-subprocess') as 'to-subprocess' | 'from-subprocess',
            content: data.content,
            type: data.type,
          };
          const newLog = [...sp.conversationLog, newEntry];
          return {
            ...sp,
            lastActivity: Date.now(),
            outputTail: [...sp.outputTail.slice(-49), data.content],
            // Cap conversation log to prevent unbounded memory growth
            conversationLog: newLog.length > MAX_CONVERSATION_LOG
              ? newLog.slice(-MAX_CONVERSATION_LOG)
              : newLog,
          };
        }));
      }),

      window.prism.subprocess.onStatusChanged((data: any) => {
        setSubprocesses(prev => prev.map(sp =>
          sp.id === data.id ? { ...sp, status: data.to } : sp
        ));
      }),

      window.prism.subprocess.onExited((data: any) => {
        setSubprocesses(prev => prev.map(sp =>
          sp.id === data.id ? { ...sp, status: 'exited' } : sp
        ));
      }),
    ];

    return () => disposers.forEach(d => d());
  }, []);

  const sendMessage = useCallback(async (id: string, text: string) => {
    if (!window.prism?.subprocess) return false;
    try {
      const result = await window.prism.subprocess.sendMessage(id, text);
      if (result.success && mountedRef.current) {
        setSubprocesses(prev => prev.map(sp =>
          sp.id === id ? {
            ...sp,
            conversationLog: [...sp.conversationLog, {
              id: `sm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
              timestamp: Date.now(),
              direction: 'to-subprocess' as const,
              content: text,
              type: 'prompt',
            }],
          } : sp
        ));
      }
      return result.success;
    } catch {
      return false;
    }
  }, []);

  const kill = useCallback(async (id: string) => {
    if (!window.prism?.subprocess) return false;
    try {
      const result = await window.prism.subprocess.kill(id);
      return result.success;
    } catch {
      return false;
    }
  }, []);

  const dismiss = useCallback((id: string) => {
    setSubprocesses(prev => prev.filter(sp => sp.id !== id));
    setActiveId(prev => prev === id ? null : prev);
  }, []);

  return {
    subprocesses,
    activeId,
    setActiveId,
    sendMessage,
    kill,
    dismiss,
    hasActive: subprocesses.some(s => s.status === 'running' || s.status === 'spawning'),
  };
}
