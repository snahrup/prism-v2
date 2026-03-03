/**
 * PrismContext — Central state provider for all Prism views and components.
 *
 * Exposes core state (view, listening status, agent health, mode, etc.)
 * and actions (setView, togglePin, pauseListening, etc.) to the entire
 * component tree without prop-drilling.
 *
 * Created by App.tsx, consumed via usePrismState() hook.
 */
import { createContext, useContext } from 'react';
import type { AppView, AssistantMode } from '@shared/types';

export interface PrismState {
  // Navigation
  view: AppView;
  setView: (v: AppView) => void;

  // Boot
  isReady: boolean;

  // Listening
  isListening: boolean;
  deepgramStatus: string;
  mode: AssistantMode;

  // Agents
  visionActive: boolean;

  // Streaming
  isStreaming: boolean;

  // Suggestions
  suggestions: string[];

  // Errors
  errors: Array<{ id: string; msg: string }>;

  // Theme
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;

  // Window
  isPinned: boolean;
  togglePin: () => void;

  // Actions
  pauseListening: () => void;
  resumeListening: () => Promise<void>;
  handleModeChange: (m: AssistantMode) => void;
  dismissError: (id: string) => void;
  generateDigest: () => void;
  refreshContext: () => Promise<void>;
}

const PrismContext = createContext<PrismState | null>(null);

export function PrismProvider({ value, children }: { value: PrismState; children: React.ReactNode }) {
  return <PrismContext.Provider value={value}>{children}</PrismContext.Provider>;
}

export function usePrismState(): PrismState {
  const ctx = useContext(PrismContext);
  if (!ctx) throw new Error('usePrismState must be used within PrismProvider');
  return ctx;
}
