/**
 * Directive line detection & stripping.
 * Identifies AI-emitted directive lines (SEND @, TASK NEW, etc.)
 * and strips them from display text.
 */

const DIRECTIVE_PATTERNS: RegExp[] = [
  /^SEND\s+@[\w-]+:/i,
  /^MEMORY\s+(fact|decision|pattern|context|discovery)\//i,
  /^TASK\s+(NEW|DONE|ACTIVE|BLOCKED|DEFER|INBOX|PRIORITY)\b/i,
  /^DESKTOP\s+(OPEN|RUN|CLIPBOARD|NOTIFY|FILE_READ|FILE_WRITE):/i,
  /^EMAIL\s+(TO|TEMPLATE):/i,
  /^CALENDAR:/i,
  /^JIRA\s+(CREATE|COMMENT|TRANSITION):/i,
  /^NOTION:/i,
  /^WORKFLOW\s+(CREATE|UPDATE|DELETE|TRIGGER):/i,
  /^TEAMS\s+(SEND|READ):/i,
  /^AGENT\s+SPAWN:/i,
  /^RULE\s+(CREATE|DELETE):/i,
];

/** Returns true if the trimmed line is a directive (should be stripped from display). */
export function isDirectiveLine(line: string): boolean {
  const t = line.trim();
  return DIRECTIVE_PATTERNS.some((p) => p.test(t));
}

/** Strip directive lines from a text block and collapse excess newlines. */
export function stripDirectiveLines(text: string): string {
  return text
    .split('\n')
    .filter((line) => !isDirectiveLine(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Returns true for noise-only responses that should not be shown to the user. */
export function isNoiseResponse(text: string): boolean {
  return !text || text === 'OK' || text === 'Recording...';
}
