# AUDIT: SettingsView.tsx

**File**: `src/renderer/views/SettingsView.tsx` (429 lines post-fix)
**Auditor**: Claude Agent
**Date**: 2026-03-11
**Status**: FIXED (frontend) / DOCUMENTED (backend)

---

## Summary

SettingsView is a configuration form for API keys, integration credentials, and feature toggles (Deepgram, ElevenLabs, Notion, Jira, Vision, Outlook). It reads settings via `window.prism.settings.get()` (IPC -> `configStore.getAll()`) and writes via `window.prism.settings.set()` (IPC -> `configStore.set()`). The IPC plumbing is correctly wired: preload exposes `settings.get/set`, ipc-bridge has `settings:get/set` handlers, and `global.d.ts` declares the types.

**Critical finding**: The view had multiple memory leak vectors (leaked timers and state-after-unmount), a hardcoded credential default, and no loading state causing form flash. The backend config route (`config.ts`) has a data shape mismatch -- it serves `{ config: {...} }` wrapped in `ok()`, but the IPC bridge bypasses this entirely and calls `configStore.getAll()` directly, so the HTTP route shape mismatch only affects the standalone dashboard, not the Electron renderer.

---

## Frontend Bugs Found & Fixed

### CRITICAL

| # | Bug | Fix | Line(s) |
|---|-----|-----|---------|
| 1 | **Memory leak: `setTimeout` timers not cleaned on unmount** -- `save()` creates `setTimeout` calls (lines 111, 115 in original) that fire after the component unmounts. Since `onSaved()` can trigger navigation away from SettingsView (via `boot.handleSettingsSaved` in App.tsx), the timers would attempt `setSaveStatus('idle')` on an unmounted component. | Added `saveTimerRef` and `errorTimerRef` (useRef) to track timer IDs. Added cleanup effect that clears both on unmount. Timer callbacks now guard with `mountedRef.current` check. | 29-34 |
| 2 | **State updates after unmount in `save()`** -- All `setState` calls after `await window.prism.settings.set(...)` fire without checking if the component is still mounted. The `onSaved()` callback triggers `boot.handleSettingsSaved()` which may navigate away, unmounting SettingsView mid-execution. The subsequent `setSaveStatus`, `setSaving(false)` in `finally` would then warn/crash. | Added `mountedRef` (useRef) with cleanup effect. All post-await setState calls in `save()` now guard with `if (!mountedRef.current) return`. | 22-25, 117, 122-124, 128, 131 |
| 3 | **Hardcoded Notion Page ID default** -- `notionPageId` was initialized to `'922e3213037841e38a1434be1ded9c44'` (line 28 in original). This means a fresh user would see a pre-filled page ID they don't own, and saving settings would write someone else's page ID into their config. The ID appeared in both the `useState` default AND the placeholder. | Changed `useState` default to empty string `''`. Kept the value only in the `placeholder` attribute so users see the expected format without having a foreign ID pre-filled. | 45 |

### HIGH

| # | Bug | Fix | Line(s) |
|---|-----|-----|---------|
| 4 | **State updates after unmount in settings load effect** -- The `useEffect` that calls `settings.get()` performs 13 `setState` calls in the `.then()` callback. If the user navigates away before the IPC call resolves, all those state updates fire on an unmounted component. | Added `cancelled` flag set in the effect cleanup. Both `.then()` and `.catch()` callbacks now early-return if `cancelled` is true. | 64-90 |
| 5 | **State updates after unmount in `enumerateMics()`** -- `enumerateMics` performs two async operations (`getUserMedia` + `enumerateDevices`) and then calls `setMicDevices`. If the component unmounts during either await, the final setState fires on dead component. | Added `mountedRef.current` guard after each await in `enumerateMics`. Wrapped function in `useCallback`. | 93-106 |
| 6 | **Anti-flash: no loading state** -- The `loaded` state variable was declared and set but never used in the render path. Users would see empty/default form fields flash briefly before the real settings loaded from IPC. This is especially jarring for password fields that go from empty to masked. | Added early return with "Loading settings..." skeleton when `!loaded`. The skeleton shows the Settings header and a pulsing loading indicator, preventing any form field flash. | 155-170 |

### MEDIUM

| # | Bug | Fix | Line(s) |
|---|-----|-----|---------|
| 7 | **Dead state: `jiraConnStatus` declared but never populated** -- `jiraConnStatus` state (line 35 in original) was rendered conditionally but never set by any code path. There is no Jira connection test mechanism. The conditional render block was dead code that could never appear. | Removed `jiraConnStatus` state declaration and its associated render block. If Jira connection testing is added later, this should be re-implemented with an actual test button and IPC handler. | (removed) |
| 8 | **`save` function captured stale closures** -- `save` was declared as a plain `async function` expression, capturing all state values via closure at declaration time. If React batched renders, the function could reference stale state values. | Wrapped `save` in `useCallback` with explicit dependency array listing all state variables it reads. | 108-133 |
| 9 | **`enumerateMics` declared as hoisted function, not memoized** -- `enumerateMics` was a plain `async function` declaration inside the component body. While functionally fine for a single call, it violated React best practices for functions referenced in effects. | Wrapped in `useCallback` with empty dependency array (it only depends on `mountedRef` which is stable). | 93-106 |

### LOW

| # | Issue | Status |
|---|-------|--------|
| 10 | **Unused import opportunity**: `useRef` and `useCallback` were not imported in the original. | FIXED -- added to import statement. |
| 11 | **`deepgramKey` and `notionKey` send empty string when blank** -- Unlike Jira/Outlook fields which use `|| undefined` to omit blank values, `deepgramApiKey` and `notionApiKey` always send (even as `''`). This writes empty strings to the config store rather than omitting them. | NOT FIXED -- intentional design choice. These are the "core" keys that the boot sequence checks. An explicit empty string signals "not configured" vs. undefined which means "never touched". The `useBoot` hook checks for falsy values either way. |
| 12 | **No input validation** -- No URL format validation on `jiraBaseUrl`, no email format validation on `jiraEmail` (only HTML `type="email"` which is advisory). | NOT FIXED -- low priority. HTML5 validation provides baseline UX. Server-side validation is the real guard. |

---

## Backend Issues (DOCUMENTED ONLY -- NOT FIXED)

### HIGH: Data Shape Mismatch Between HTTP Config Route and IPC Bridge

The HTTP `GET /config` route in `src/core/api/routes/config.ts` returns config as a flat key-value map wrapped in the `ok()` envelope:
```json
{ "ok": true, "data": { "config": { "deepgramApiKey": "...", "jiraBaseUrl": "..." } } }
```

The IPC bridge (`src/main/ipc-bridge.ts` lines 215-217) returns `configStore.getAll()` directly -- a `PrismSettings` object with no wrapping. This means:

1. **The Electron renderer** (SettingsView) gets `PrismSettings` directly -- **works correctly**.
2. **The standalone dashboard** (if it ever adds a settings page that hits `GET /config`) would get `{ ok: true, data: { config: {...} } }` -- a different shape requiring unwrapping via `.data.config`.

This is a latent inconsistency. The dashboard's `api-client.ts` would need to handle the nested shape if a dashboard settings page is ever added.

### HIGH: HTTP Config Route Accepts Individual Key-Value Pairs, Not Bulk Settings

The `PUT /config` route accepts `{ key: string; value: unknown }` -- a single key-value pair per request. The IPC `settings:set` handler accepts `Partial<PrismSettings>` -- a full partial object merged in one call.

If the dashboard needs to save settings, it would need to make N separate HTTP PUT requests (one per key) instead of a single bulk save. This is inefficient and creates a window where settings are partially updated.

**Recommendation**: Add a `PUT /config/bulk` route that accepts `Record<string, unknown>` and writes all keys in a single transaction.

### MEDIUM: Config Route Has No Authentication or Authorization

The `GET /config` and `PUT /config` routes in `config.ts` have no auth middleware. Since the API runs on `localhost:3788`, anyone with local network access could read API keys (Deepgram, Jira, ElevenLabs) or write arbitrary config values.

**Sensitive fields exposed via GET /config**:
- `deepgramApiKey`
- `jiraApiToken`
- `elevenLabsApiKey`
- `notionApiKey`

These are stored as plaintext in SQLite and returned in full via the HTTP endpoint.

### MEDIUM: Config Store Dual-Write Without Transaction

In `config.ts` lines 74-82, the PUT handler writes to SQLite first, then updates the in-memory `configStore` if available. If the SQLite write succeeds but the in-memory update throws, the two stores become desynchronized. There is no transaction wrapper or rollback mechanism.

### LOW: `PrismSettings.defaultMode` Not Surfaced in UI

The `PrismSettings` type (in `src/shared/types.ts`) declares `defaultMode: AssistantMode` as a required field. SettingsView does not load, display, or save this setting. The mode selector exists in ListeningView but is session-scoped, not persisted as a default.

### LOW: Missing Settings Fields

Several `PrismSettings` fields are not exposed in the UI:
- `visionIgnoredWindows` -- array of window titles to exclude from vision capture
- `jiraProjects` -- multi-project support string
- `actionEngineEnabled`, `actionAutoExecuteThreshold`, `actionMaxConcurrentAgents`, `actionDefaultModel` -- action engine configuration
- `graphragBaseUrl`, `graphragExportIntervalMs`, `graphragWarmingEnabled` -- GraphRAG configuration

These would need additional UI sections if these features are enabled.

---

## Comparison with Desired End-State (SettingsPage.tsx)

The desired end-state mockup (`audits/desired-endstate/client/src/pages/SettingsPage.tsx`) shows a fundamentally different settings UX:

| Feature | Mockup | SettingsView | Gap |
|---------|--------|-------------|-----|
| Appearance (dark/light theme toggle) | Yes -- Switch component with Moon/Sun icons | No | Missing -- no theme control |
| Agent Behavior toggles (6 settings) | Yes -- Proactive insights, meeting assist, focus drift, etc. | No | Missing -- no agent behavior configuration at all |
| Safety & Permissions (7 settings) | Yes -- Approval requirements, autonomous read, audit logging | No | Missing -- no safety/permission controls |
| Notification preferences (8 settings) | Yes -- Granular notification toggles with enable/disable | No | Missing -- no notification configuration |
| Integration status cards (8 integrations) | Yes -- Connected/disconnected badges, item counts, OAuth flow hints | No | SettingsView has raw credential fields instead of integration cards |
| Animated transitions (Framer Motion) | Yes -- StaggerList, StaggerItem, FadeIn, motion.div | No | No animations at all |
| UI component library (shadcn/ui) | Yes -- Card, Switch, Label, Badge from component library | No | All inline styles, no component library |
| Real data persistence | No -- all `defaultChecked` with toast-only feedback | Yes | SettingsView actually persists to SQLite via IPC |
| API key management | No -- mockup has no credential fields | Yes | SettingsView handles the actual credential workflow |

**Assessment**: The mockup is a high-level behavior/integration dashboard. The current SettingsView is a credential management form. They serve complementary purposes -- the mockup's behavior toggles and safety controls are needed in addition to the existing credential fields, not as a replacement. The mockup uses `defaultChecked` with toast-only feedback (no persistence), which means it is purely cosmetic. The current SettingsView, while visually simpler, is functionally superior because it actually reads/writes persisted settings.

**Recommended convergence path**:
1. Keep the current credential management sections (Audio, Notion, Jira, Outlook, Vision)
2. Add Agent Behavior, Safety & Permissions, and Notifications sections from the mockup
3. Wire the new toggles to actual `PrismSettings` fields and the proactive rules engine
4. Replace inline styles with the Claude Cowork design system components if/when a component library is established
5. Add integration status cards that show connection health alongside credential fields

---

## Files Modified

- `src/renderer/views/SettingsView.tsx` -- 9 bugs fixed

## Files Reviewed (No Changes)

- `src/core/api/routes/config.ts`
- `src/preload/index.ts`
- `src/global.d.ts`
- `src/shared/types.ts`
- `src/main/ipc-bridge.ts`
- `src/renderer/App.tsx`
- `src/renderer/components/ViewRouter.tsx`
- `audits/desired-endstate/client/src/pages/SettingsPage.tsx`
