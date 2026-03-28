# AUDIT: SettingsView

**Target**: `src/renderer/views/SettingsView.tsx`
**Date**: 2026-03-25
**Auditor**: Claude Opus 4.6

---

## Architecture Chain

```
SettingsView.tsx (567 LOC, stateful form component)
  Props: { onSaved: () => void }
    App.tsx L182-184 -> boot.handleSettingsSaved() -> useBoot.ts L182-189
      If needsSetup was true -> setNeedsSetup(false) (navigates away from settings)
      Else -> pauseListening() (no-op in many contexts)

  DATA SOURCES:
    window.prism.settings.get() -> IPC 'settings:get'
      -> ipc-bridge.ts L245-247 -> configStore.getAll()
        -> index.ts L122-133: loadSettings()
          -> Reads %APPDATA%/prism-v2/prism-data/settings.json
          -> Merges with DEFAULT_SETTINGS (L91-99)
          -> Auto-migrates from v1 path on first run

    window.prism.settings.set() -> IPC 'settings:set'
      -> ipc-bridge.ts L249-252 -> configStore.set(settings)
        -> index.ts L135-144: saveSettings()
          -> loadSettings() again (re-reads file), merges partial, writes JSON

    window.prism.auth.status() -> IPC 'auth:status'
      -> ipc-bridge.ts L255-284
        -> Reads ~/.claude/.credentials.json
        -> Checks claudeAiOauth.accessToken OR oauth.access_token OR accessToken
        -> Checks expiry against Date.now()

    window.prism.auth.reauth() -> IPC 'auth:reauth'
      -> ipc-bridge.ts L286-295
        -> execSync('claude auth login', { timeout: 30_000 })
        -> BLOCKING call (30s timeout) - freezes main process

    navigator.mediaDevices.enumerateDevices()
      -> Direct browser API for mic enumeration (no IPC)
```

---

## PASS 1: TRUTH AUDIT

### Data Flow Classification

| Data Source | Flow | Classification | Notes |
|---|---|---|---|
| `window.prism.settings.get()` | IPC -> loadSettings() -> settings.json | **REAL** | Reads from disk, merges with defaults. Works correctly. |
| `window.prism.settings.set()` | IPC -> saveSettings() -> settings.json | **REAL** | Writes to disk. Partial merge works. |
| `window.prism.auth.status()` | IPC -> reads ~/.claude/.credentials.json | **REAL** | Reads actual credential file. Multi-path token extraction. |
| `window.prism.auth.reauth()` | IPC -> execSync('claude auth login') | **REAL but DANGEROUS** | Synchronous exec blocks Electron main process up to 30s. |
| `navigator.mediaDevices.enumerateDevices()` | Direct browser API | **REAL** | Gets actual audio input devices from OS. |
| `deepgramApiKey` | Saved to settings.json, read by Deepgram client at bootstrap | **REAL** | But changes require restart to take effect (Deepgram client created once at bootstrap). |
| `notionApiKey` / `notionFeedPageId` | Saved to settings.json | **REAL** | Notion client reads from env vars at bootstrap; saved settings may not propagate without restart. |
| `jiraBaseUrl` / `jiraEmail` / `jiraApiToken` | Saved to settings.json | **REAL** | Same bootstrap-time issue. Jira client created once. |
| `outlookTenantId` / `outlookClientId` | Saved to settings.json | **REAL** | MS Graph client reads at bootstrap. Changes need restart. |
| `elevenLabsApiKey` / `elevenLabsAgentId` | Saved to settings.json | **PARTIAL** | Saved correctly, but the ElevenLabs signed-url handler re-reads from configStore.getAll() each time (ipc-bridge L1123), so these DO take effect immediately. |
| `visionEnabled` | Saved to settings.json | **PARTIAL** | Saved, but toggling does NOT call `window.prism.vision.toggle()` -- the vision agent is only started at app boot (index.ts L338-342). |
| `selectedMicDeviceId` | Saved to settings.json | **PARTIAL** | Saved, but the audio bridge reads this at connection time, so it may take effect on next Deepgram reconnect. |

### Findings

| # | Severity | Line(s) | File | Finding |
|---|---|---|---|---|
| T1 | **HIGH** | L286-295 | ipc-bridge.ts | **execSync blocks main process**: `auth:reauth` uses `execSync('claude auth login')` with a 30-second timeout. This blocks the Electron main process entirely -- no IPC, no window events, no rendering. If `claude` CLI is not installed or the command hangs, the app freezes for up to 30s. Should use `execAsync` or `spawn` with proper timeout handling. |
| T2 | **HIGH** | L147, L169-183 | SettingsView.tsx | **visionEnabled not applied on save**: The checkbox writes to settings.json but does NOT call `window.prism.vision.toggle(visionEnabled)`. The vision agent is only started at boot time (index.ts L338). User toggles the checkbox, saves, sees "saved" -- but vision state doesn't change until app restart. |
| T3 | **MEDIUM** | L91-99 vs L36-68 | index.ts, SettingsView.tsx | **Missing UI fields for 8 PrismSettings properties**: `PrismSettings` interface has: `openaiApiKey`, `defaultMode`, `visionIgnoredWindows`, `jiraProjects`, `actionEngineEnabled`, `actionAutoExecuteThreshold`, `actionMaxConcurrentAgents`, `actionDefaultModel`, `graphragBaseUrl`, `graphragExportIntervalMs`, `graphragWarmingEnabled`. None of these have UI fields in SettingsView. The `openaiApiKey` is particularly notable since vision OCR needs it (per CLAUDE.md env table). |
| T4 | **MEDIUM** | L255-284 | ipc-bridge.ts | **Auth token path guessing is fragile**: The handler tries 3 different JSON paths (`claudeAiOauth.accessToken`, `oauth.access_token`, `accessToken`) and 3 for expiry. If the Claude CLI changes its credential format, this silently fails. No logging of which path matched. |
| T5 | **MEDIUM** | L134, L169-183 | SettingsView.tsx | **Settings.get returns full object but save sends partial**: `settings.get()` returns `PrismSettings` with all fields including `openaiApiKey`, `defaultMode`, etc. But the save function (L169-183) only sends the 13 fields visible in the UI. The `saveSettings()` function does a merge (index.ts L136-137), so existing fields are preserved. However, if the user saves when `openaiApiKey` was set via environment variable fallback (L92), the env var value is NOT in the file, so the merge base doesn't have it -- this is safe but confusing. |
| T6 | **MEDIUM** | L245-252 | ipc-bridge.ts | **No validation on settings:set**: The IPC handler blindly accepts any `Partial<PrismSettings>` and writes it. No type checking, no value validation, no sanitization. Malicious or buggy renderer code could write arbitrary keys to settings.json. |
| T7 | **LOW** | L1386-1471 | ipc-bridge.ts | **auth:status and auth:reauth not in teardown channel list**: The `destroyIpcBridge()` function removes handlers for a list of channels but `auth:status` and `auth:reauth` are missing from that list. These handlers will leak if the bridge is torn down and re-initialized. |
| T8 | **LOW** | L262 | SettingsView.tsx (via ipc-bridge) | **Animation 'pulse' relies on globals.css**: The skeleton loading state uses `animation: 'pulse 2s infinite'` (L262). This animation is defined in `globals.css L359-362` but is not guaranteed to be loaded before `styles.css`. Works in practice because both are bundled. |
| T9 | **LOW** | L114-129 | SettingsView.tsx | **Mic enumeration error swallowed**: If `getUserMedia` fails (permission denied), the error is logged but no user feedback is shown. The mic dropdown will just show "System Default" with no devices. |
| T10 | **LOW** | L80-92 | SettingsView.tsx | **Auth check called on every mount**: The `checkAuth()` function reads `~/.claude/.credentials.json` every time SettingsView mounts. This is a synchronous file read in the main process. For a settings page that may be opened frequently, this is wasteful. |
| T11 | **LOW** | L267-268 | ipc-bridge.ts | **Token expiry comparison may have timezone issues**: `Date.now() > expiresAt` assumes `expiresAt` is a Unix timestamp in milliseconds. If the credentials file stores it in seconds (common in OAuth), all tokens will appear expired. No normalization is applied. |
| T12 | **INFO** | L4-5 | SettingsView.tsx | **Comment claims design-system classes used but they're not**: The docstring says "Uses design-system prism-card, prism-panel, agent-dot classes" but the component uses only `prism-grid-bg`, `ui-text`, and `mono-text` CSS classes. No `prism-card`, `prism-panel`, or `agent-dot` classes are used. |
| T13 | **INFO** | L207-244 | SettingsView.tsx | **Inline CSSProperties objects**: 6 style objects are defined inside the render function body (not in the return). They are stable across renders since they don't depend on state, but they are re-created on every render. Should be extracted to module-level constants or useMemo. |
| T14 | **INFO** | L183 | SettingsView.tsx | **Type assertion**: `as Record<string, unknown>` cast on the settings object passed to `window.prism.settings.set()`. The actual type is `Partial<PrismSettings>` but the preload API types it as `Record<string, unknown>`. |

### Missing Features

1. **No "Test Connection" for any integration** -- Jira, Notion, Outlook all have credential fields but no way to verify they work without leaving Settings.
2. **No OpenAI API key field** -- Required for vision OCR but not exposed in UI.
3. **No defaultMode selector** -- `AssistantMode` is in PrismSettings but no UI control.
4. **No GraphRAG configuration** -- `graphragBaseUrl`, `graphragExportIntervalMs`, `graphragWarmingEnabled` all missing.
5. **No Action Engine configuration** -- 4 action engine settings in PrismSettings with no UI.
6. **No visionIgnoredWindows configuration** -- No way to exclude windows from screen capture.
7. **No "Reset to Defaults" button** -- No way to revert to DEFAULT_SETTINGS.
8. **No dirty state detection** -- No warning if user navigates away with unsaved changes.
9. **Settings don't take effect without restart** -- No indication to user that changed API keys need an app restart to propagate to integration clients.

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy Assessment

| Aspect | Rating | Notes |
|---|---|---|
| **Information density** | Medium | 6 cards with clear grouping. Scrollable. Adequate for current field count. |
| **Card headers** | Inconsistent | Auth section uses uppercase 0.6875rem (L283), all others use 1rem normal case (L348, L407, etc.). The Auth card header looks like a sub-label, not a section header. |
| **Field layout** | Good | Consistent label-above-input pattern. Secret fields have show/hide toggles. |
| **Auth section** | Good | Clean status indicator with icon, message, badge, and action button. Four states well-differentiated. |
| **Save feedback** | Adequate | Success/error banners appear above the save button. Auto-dismiss after 3s/5s. |
| **Loading state** | Good | Skeleton with pulse animation. Prevents flash of empty form. |
| **Error state** | Partial | Load error shown as banner. Save error shown as banner. But no per-field validation errors. |
| **Page title** | Adequate | "Settings" h1 at top. No subtitle or description. |
| **Spacing** | Good | Consistent use of CSS custom properties (`--space-sm`, `--space-lg`, `--space-md`). |

### Design System Compliance

| Token/Class | Expected Usage | Actual Usage | Compliant? |
|---|---|---|---|
| `prism-grid-bg` | Grid background on main container | Used (L249, L271) | Yes |
| `ui-text` | UI font class | Used on labels, hints, buttons | Yes |
| `mono-text` | Monospace font class | Used on auth badge (L311) | Yes |
| `--bg-secondary` | Card background | Used in cardStyle (L209) | Yes |
| `--border-subtle` | Card border | Used in cardStyle (L210) | Yes |
| `--accent-primary` | Primary action color | Used on save button (L553) | Yes |
| `--accent-success/warning/error` | Status colors | Used in auth section (L291-294, L313) | Yes |
| `prism-card` | Card container class | **NOT USED** -- inline styles instead | No |
| `prism-panel` | Panel container class | **NOT USED** | No |
| `--font-ui` / `--font-mono` | Font family tokens | Used via CSS classes | Yes |

### Accessibility Issues

| # | Severity | Line(s) | Finding |
|---|---|---|---|
| A1 | **HIGH** | L282-334 | **Auth section has no heading hierarchy**: The h2 is visually styled but the auth card content (status, expiry, button) has no ARIA structure. Screen readers get a flat list of text and a button with no context. |
| A2 | **HIGH** | L352-402 | **No `htmlFor` on any label**: All `<label>` elements use `style` and `className` but none have `htmlFor` attributes linking them to their input fields. The inputs have no `id` attributes. Screen readers cannot associate labels with inputs. |
| A3 | **MEDIUM** | L546-561 | **Save button has no disabled announcement**: When `saving` is true, the button is disabled but there's no `aria-busy` or `aria-disabled` attribute. Screen readers may not announce the state change. |
| A4 | **MEDIUM** | L262 | **Loading skeleton has no ARIA role**: The "Loading settings..." text should be in a `role="status"` or `aria-live="polite"` region. |
| A5 | **MEDIUM** | L297 | **Status icons are emoji without text alternatives**: `'✓'`, `'⟳'`, `'!'`, `'✕'` are used as status indicators with no `aria-label` or `aria-hidden`. Screen readers will announce the raw Unicode characters. |
| A6 | **LOW** | L369-376 | **Show/Hide toggle buttons lack aria-label**: The "Show"/"Hide" buttons for secret fields don't indicate WHICH field they control. All 4 buttons read identically to screen readers. |
| A7 | **LOW** | L532-537 | **Success/error banners not announced**: The save status banners appear/disappear without `aria-live` regions. Screen readers won't announce "Settings saved" or "Save failed". |

### Interaction Issues

| # | Severity | Line(s) | Finding |
|---|---|---|---|
| I1 | **MEDIUM** | L162-205 | **No keyboard shortcut for save**: The only way to save is clicking the button. `Ctrl+S` is the universal expectation for a settings form. |
| I2 | **LOW** | L354 | **Select element has no focus ring**: `outline: none` in inputStyle (L219) removes the default focus indicator. No custom focus style is provided. Users tabbing through fields get no visual focus feedback. |
| I3 | **LOW** | L546-561 | **Save button has no hover state**: The button uses inline styles with no `:hover` or `:focus` pseudo-class handling. The button appears static until clicked. |

---

## PASS 3: MODERNIZATION

### React Patterns

| # | Severity | Line(s) | Finding |
|---|---|---|---|
| M1 | **MEDIUM** | L36-68 | **16 individual useState calls for form fields**: Each setting is a separate `useState`. This creates 16 state variables, 16 setters, and a complex save function that manually maps each one. A single `useReducer` or form library (react-hook-form) would reduce complexity significantly. |
| M2 | **MEDIUM** | L18-564 | **God component**: 567 lines, no extracted sub-components. The Auth card, Audio section, Vision section, Notion section, Jira section, and Microsoft section should each be their own component. |
| M3 | **LOW** | L207-244 | **Style objects inside component body**: 6 `React.CSSProperties` objects are redeclared on every render. These are constant and should be module-level `const` declarations. They don't depend on props or state. |
| M4 | **LOW** | L200-205 | **save callback dependency array is manually maintained**: The `useCallback` for `save` lists 14 dependencies. If a new field is added and forgotten in this list, it silently uses a stale closure. A form state object pattern would eliminate this. |
| M5 | **INFO** | L20-23 | **mountedRef pattern is deprecated**: React 18+ with strict mode and concurrent features makes `mountedRef` unreliable. The standard pattern is `AbortController` for async operations or React Query's automatic cleanup. |

### TypeScript

| # | Severity | Line(s) | Finding |
|---|---|---|---|
| TS1 | **MEDIUM** | L134 | **`settings.get()` return typed as `Record<string, unknown>`**: The IPC returns a `PrismSettings` object but the preload types it as `Record<string, unknown>`. The view does `s.deepgramApiKey as string` casts everywhere (L137-149). Should import and use the `PrismSettings` type. |
| TS2 | **LOW** | L183 | **`as Record<string, unknown>` cast on save payload**: The settings object could be properly typed as `Partial<PrismSettings>` if the preload API used that type. |
| TS3 | **LOW** | L9-12 | **Local AudioDevice interface**: This should be in shared types or at least exported for reuse. |

### Performance

| # | Severity | Line(s) | Finding |
|---|---|---|---|
| P1 | **LOW** | L132-160 | **Three async operations on mount with no debounce**: `settings.get()`, `enumerateMics()`, and `checkAuth()` all fire simultaneously on mount. The mic enumeration triggers a `getUserMedia` permission prompt. If the user navigates to Settings repeatedly, all three fire each time. |
| P2 | **LOW** | L116-117 | **getUserMedia for permission then immediately stops**: The mic enumeration opens a media stream solely to get permission, then immediately stops all tracks. This is standard practice but triggers a permission bar in Chromium. Could cache the permission grant. |

### CSS

| # | Severity | Line(s) | Finding |
|---|---|---|---|
| C1 | **MEDIUM** | L207-244 | **All styling is inline**: The entire component uses inline `React.CSSProperties` objects. No CSS classes, no CSS modules, no Tailwind. This makes theming, media queries, hover states, focus states, and dark mode impossible. Other views in the codebase use a mix of design-system classes + inline styles -- this view is unusually heavy on inline. |
| C2 | **LOW** | L219 | **`outline: none` kills focus visibility**: Applied to all inputs globally via `inputStyle`. No custom focus ring replacement. Violates WCAG 2.4.7. |
| C3 | **INFO** | L215-219 | **Hardcoded px values mixed with CSS custom properties**: Padding uses `0.5rem 0.75rem` while border-radius uses `var(--radius-sm)`. Inconsistent sizing system. |

### Event Cleanup

| # | Severity | Line(s) | Finding |
|---|---|---|---|
| E1 | **OK** | L21-23 | mountedRef cleanup on unmount -- present |
| E2 | **OK** | L28-33 | Timer refs cleaned up on unmount -- present |
| E3 | **OK** | L133, L159 | Settings load uses `cancelled` flag -- present |
| E4 | **OK** | L81, L88, L98, L106, L118, L120, L184, L198 | All async callbacks check `mountedRef.current` -- thorough |
| E5 | **INFO** | -- | No event listeners registered (no `onStream`, `onChange`, etc.) so no subscription cleanup needed. |

---

## Summary of Critical Items

| Priority | Count | Key Items |
|---|---|---|
| **HIGH** | 2 | T1 (execSync blocks main), A2 (no label-input association) |
| **MEDIUM** | 10 | T2 (vision toggle dead), T3 (8 missing fields), T4 (fragile auth path), T5 (partial save), T6 (no validation), M1 (16 useStates), M2 (god component), C1 (all inline CSS), A1/A3/A5 (auth a11y) |
| **LOW** | 12 | T7-T11, A6-A7, I1-I3, M3-M5, TS1-TS3, P1-P2, C2-C3 |
| **INFO** | 4 | T12-T14, E5 |
