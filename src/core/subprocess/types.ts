// ── Subprocess Orchestration Types ─────────────────────────────

export type SubprocessStatus = 'spawning' | 'running' | 'idle' | 'errored' | 'exited';

export interface SubprocessInfo {
  id: string;
  repo: string;
  repoName: string;
  task: string;
  status: SubprocessStatus;
  pid: number | null;
  spawnedAt: number;
  exitedAt?: number;
  exitCode?: number | null;
  lastActivity: number;
  conversationLog: SubprocessMessage[];
  initiatedBy: 'orchestrator' | 'user';
}

export interface SubprocessMessage {
  id: string;
  timestamp: number;
  direction: 'to-subprocess' | 'from-subprocess';
  content: string;
  type: 'prompt' | 'response' | 'tool-use' | 'error' | 'system';
}

export interface SpawnOptions {
  repo: string;
  task: string;
  initialPrompt?: string;
  model?: string;
  maxTurns?: number;
  timeout?: number;
}
