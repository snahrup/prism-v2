# PACKET INDEX: SettingsView

**Source Audit**: `docs/audits/AUDIT-SettingsView.md`
**Date**: 2026-03-25

---

## Packet Sequence

Execute in order. Each packet is self-contained and testable.

---

### PACKET 1: Critical Safety Fixes

**Goal**: Eliminate the main-process-blocking reauth call and fix the vision toggle that silently does nothing.
**Effort**: Small (1-2 hours)
**Files**: `src/main/ipc-bridge.ts`, `src/renderer/views/SettingsView.tsx`

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 1.1 | Replace execSync with async spawn for auth:reauth | T1 | In ipc-bridge.ts L286-295, replace `execSync('claude auth login')` with `execFile` from `child_process/promises` (or spawn with stdout/stderr capture). Wrap in a Promise with the 30s timeout. Return `{ success, error }` as before. This unblocks the Electron main process during auth. |
| 1.2 | Wire visionEnabled toggle to vision agent | T2 | In SettingsView.tsx `save()` (L162-205), after the `settings.set()` call succeeds, add: `await window.prism.vision.toggle(visionEnabled)`. This makes the checkbox take immediate effect without restart. |
| 1.3 | Add auth:status and auth:reauth to teardown list | T7 | In ipc-bridge.ts L1386-1471, add `'auth:status'` and `'auth:reauth'` to the `channels` array so they are properly cleaned up on bridge teardown. |

**Verification**: Toggle vision off in settings, save, confirm vision agent stops (check agent health). Re-authenticate without app freeze. Tear down and re-init IPC bridge without handler leaks.

---

### PACKET 2: Missing Settings Fields

**Goal**: Expose the 8+ PrismSettings properties that have no UI controls.
**Effort**: Medium (2-3 hours)
**Files**: `src/renderer/views/SettingsView.tsx`

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 2.1 | Add OpenAI API Key field | T3 | Add to a new "AI Models" card section. Secret field with show/hide toggle. Key: `openaiApiKey`. Hint: "Required for vision OCR (GPT-4o-mini)". |
| 2.2 | Add Assistant Mode selector | T3 | Add to a new "Behavior" card. Dropdown with options: `proactive`, `attentive`, `laid-back`, `meeting`, `focus`. Key: `defaultMode`. |
| 2.3 | Add GraphRAG section | T3 | New card with: Base URL (text, default `http://localhost:3000`), Export Interval (number input in minutes, convert to ms), Warming Enabled (checkbox). Keys: `graphragBaseUrl`, `graphragExportIntervalMs`, `graphragWarmingEnabled`. |
| 2.4 | Add Vision Ignored Windows field | T3 | Add to the Vision card below the enable checkbox. Comma-separated text input or tag-style input. Key: `visionIgnoredWindows`. Hint: "Window titles to exclude from screen capture (comma-separated)". |
| 2.5 | Wire new fields into load and save | T3 | Update the `useEffect` (L132-160) to read all new fields from `settings.get()`. Update `save()` (L162-205) to include all new fields in the `settings.set()` call. |

**Verification**: All new fields load from existing settings.json values. Save persists them. Re-open Settings and values are preserved.

---

### PACKET 3: Accessibility Overhaul

**Goal**: Make the settings form fully keyboard-navigable and screen-reader-compatible.
**Effort**: Medium (2 hours)
**Files**: `src/renderer/views/SettingsView.tsx`

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 3.1 | Add id attributes to all inputs and htmlFor to all labels | A2 | Every `<label>` gets `htmlFor="settings-{fieldName}"`, every `<input>`/`<select>` gets `id="settings-{fieldName}"`. This creates proper label-input association for screen readers. |
| 3.2 | Add ARIA structure to auth section | A1 | Wrap auth card content in a `role="group"` with `aria-label="Authentication status"`. Add `aria-label` to the status icon div. Add `role="status"` to the status badge span. |
| 3.3 | Add text alternatives for status emoji | A5 | Replace raw emoji with `<span aria-hidden="true">` + a visually-hidden `<span className="sr-only">` with text like "Connected", "Checking", "Warning", "Disconnected". |
| 3.4 | Add aria-labels to show/hide toggle buttons | A6 | Each toggle button gets `aria-label="Show {fieldName}"` / `aria-label="Hide {fieldName}"` (e.g., "Show Deepgram API Key"). |
| 3.5 | Add aria-live region for save status | A7 | Wrap the success/error banners (L532-545) in a `<div aria-live="polite">` container that persists in the DOM (render empty when no status). |
| 3.6 | Add role="status" to loading skeleton | A4 | On the "Loading settings..." element (L262), add `role="status" aria-live="polite"`. |
| 3.7 | Replace outline:none with custom focus ring | C2, I2 | Remove `outline: 'none'` from inputStyle. Add `outline: '2px solid transparent'` and use a CSS class with `:focus-visible { outline-color: var(--accent-primary) }` for all inputs. |

**Verification**: Tab through entire form -- every field is reachable and visually focused. VoiceOver/NVDA announces field labels, auth status, and save feedback. No raw emoji announced.

---

### PACKET 4: Component Extraction & Form State

**Goal**: Break the 567-line god component into focused sub-components and consolidate form state.
**Effort**: Medium-Large (3-4 hours)
**Files**: `src/renderer/views/SettingsView.tsx` (split into multiple files)
**Depends on**: Packets 1-3

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 4.1 | Extract style objects to module level | M3 | Move `cardStyle`, `inputStyle`, `labelStyle`, `hintStyle`, `fieldGap`, `toggleBtnStyle` outside the component as `const` declarations. They don't depend on props or state. |
| 4.2 | Consolidate form state into useReducer | M1, M4 | Replace 16 individual `useState` calls with a single `useReducer<SettingsFormState>`. The reducer handles `LOAD` (bulk set from API), `SET_FIELD` (single field update), and `RESET`. This eliminates the manual save dependency array (M4). |
| 4.3 | Extract AuthCard component | M2 | Create `src/renderer/views/settings/AuthCard.tsx` that encapsulates auth status checking, re-auth flow, and the auth card UI. Props: none (self-contained, calls window.prism.auth directly). |
| 4.4 | Extract SettingsCard component | M2 | Create a reusable `SettingsCard` component (title, children) that applies the cardStyle and consistent h2 styling. Use it for all 6+ sections. |
| 4.5 | Extract SecretField component | M2 | Create `src/renderer/views/settings/SecretField.tsx` for the show/hide pattern. Props: `label`, `value`, `onChange`, `placeholder`, `hint?`. Encapsulates the toggle button and input. Eliminates 4 duplicate show/hide state pairs. |
| 4.6 | Fix preload type to use PrismSettings | TS1, TS2 | In `src/global.d.ts` and `src/preload/index.ts`, change `settings.get()` return type from `Record<string, unknown>` to `Promise<PrismSettings>` and `settings.set()` param from `Record<string, unknown>` to `Partial<PrismSettings>`. Import from shared types. |

**Verification**: Settings page looks and behaves identically. Form state is a single object. Sub-components render correctly in isolation. TypeScript compiles with no `as` casts in SettingsView.

---

### PACKET 5: UX Enhancements

**Goal**: Add missing interaction patterns that users expect from a settings page.
**Effort**: Medium (2-3 hours)
**Files**: `src/renderer/views/SettingsView.tsx` (or extracted components)
**Depends on**: Packet 4

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 5.1 | Add Ctrl+S keyboard shortcut | I1 | Register a `keydown` listener in a `useEffect` that calls `save()` on `Ctrl+S` / `Cmd+S`. Prevent default to avoid browser save dialog. Clean up on unmount. |
| 5.2 | Add dirty state detection + unsaved changes warning | Missing | Compare current form state against last-loaded state. Show a subtle "Unsaved changes" indicator near the save button. Optionally warn on navigation (via `beforeunload` or a custom hook). |
| 5.3 | Add "Test Connection" buttons for integrations | Missing | Add a "Test" button next to each integration card (Jira, Notion, Outlook). Each calls a lightweight API endpoint (e.g., Jira: `GET /myself`, Notion: search for 1 result, Outlook: `GET /me`). Show inline pass/fail result. |
| 5.4 | Add "Reset to Defaults" button | Missing | Add a secondary button next to "Save Settings" that resets form state to `DEFAULT_SETTINGS` values. Requires confirmation (simple `window.confirm` or inline "Are you sure?" toggle). |
| 5.5 | Add restart-required indicator | Missing | For fields where changes only take effect on restart (Deepgram key, Notion key, Jira credentials, Outlook credentials), add a small "(restart required)" hint. Or better: after saving changed integration keys, show a banner: "Some changes require an app restart to take effect. [Restart Now]". |
| 5.6 | Add hover/focus states to save button | I3 | Move the save button to a CSS class with `:hover { background: var(--accent-primaryHover) }` and `:focus-visible { outline: 2px solid var(--accent-primary); outline-offset: 2px }`. |
| 5.7 | Add mic permission error feedback | T9 | If `enumerateMics()` fails, show a small warning in the Audio section: "Microphone access denied. Grant permission in system settings." instead of silently falling back. |

**Verification**: Ctrl+S saves. Dirty indicator shows when form is modified. Test buttons return pass/fail for configured integrations. Reset clears form to defaults. Restart banner appears when needed.

---

### PACKET 6: Input Validation & Security

**Goal**: Add client-side validation and improve security posture.
**Effort**: Small-Medium (1-2 hours)
**Files**: `src/renderer/views/SettingsView.tsx`, `src/main/ipc-bridge.ts`
**Depends on**: Packet 4

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 6.1 | Add URL validation for Jira base URL | T6 | Validate that `jiraBaseUrl` is a valid HTTPS URL before save. Show inline error: "Must be a valid HTTPS URL (e.g., https://company.atlassian.net)". |
| 6.2 | Add email validation for Jira email | T6 | Basic email format check on `jiraEmail`. |
| 6.3 | Add UUID validation for Outlook tenant/client IDs | T6 | Validate UUID format or "common" for tenant ID. Validate UUID format for client ID. |
| 6.4 | Add Notion key format validation | T6 | Check prefix `ntn_` or `secret_`. Warn if format doesn't match. |
| 6.5 | Add server-side type validation in settings:set | T6 | In ipc-bridge.ts, validate the incoming settings object against the PrismSettings schema before calling `configStore.set()`. Reject unknown keys. Validate value types (string, boolean, number). Return `{ success: false, error }` on validation failure. |
| 6.6 | Normalize auth token expiry | T11 | In the `auth:status` handler, check if `expiresAt` is in seconds (< 10^12) vs milliseconds and normalize to milliseconds before comparison. |

**Verification**: Save with invalid Jira URL shows inline error. Save with malformed email shows warning. Server rejects payload with unknown keys. Auth expiry comparison works with both second and millisecond timestamps.
