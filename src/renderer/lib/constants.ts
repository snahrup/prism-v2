/** Shared numeric constants for the renderer. */

export const MAX_TRANSCRIPT = 500;
export const MAX_SUGGESTIONS = 50;
export const MAX_ERRORS = 20;
export const ERROR_DISMISS_MS = 15_000;

// Analysis & streaming
export const SILENCE_GAP_MS = 3_500;
export const ANALYSIS_INTERVAL_MS = 15_000;
export const ANALYSIS_STALE_MS = 120_000;

// Context refresh
export const CONTEXT_REFRESH_DELAY_MS = 30_000;
export const CONTEXT_REFRESH_INTERVAL_MS = 5 * 60_000;

// Auto-save & digest
export const AUTO_SAVE_INTERVAL_MS = 120_000;
export const BG_DIGEST_INTERVAL_MS = 120_000;
export const BG_DIGEST_MIN_INTERVAL_MS = 30 * 60_000;
export const BG_DIGEST_ENTRY_THRESHOLD = 100;

// Wake word
export const WAKE_WINDOW_MS = 5_000;
