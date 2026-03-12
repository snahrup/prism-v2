# AUDIT: AppConfig.tsx

**File**: `src/dashboard/views/AppConfig.tsx` (415 lines -> 505 lines)
**Audited**: 2026-03-11
**Backend**: `src/core/api/routes/config.ts`
**Server**: `src/core/api/server.ts`
**API Client**: `src/dashboard/lib/api-client.ts`
**Types**: `src/shared/api-types.ts` (ConfigGetResponse)
**Desired end-state**: `audits/desired-endstate/client/src/pages/SettingsPage.tsx`

---

## Summary

AppConfig is a straightforward key-value config editor for the dashboard. Unlike many other audited views, the data shape is correct -- the frontend, API client, backend route, and types all agree on the `{ config: Record<string, unknown> }` shape. The bugs here are operational: memory leaks from uncleared timeouts, setState-after-unmount on all async paths, credential exposure in the UI, no refresh indication, and a bare "Loading config..." text string instead of an anti-flash skeleton loader. No data model rewrite was needed.

The desired end-state (SettingsPage.tsx) is a completely different UI paradigm -- organized settings sections with toggles (Agent Behavior, Safety & Permissions, Notifications, Integrations) instead of raw key-value editing. The current AppConfig serves a different purpose (admin dashboard raw config editor), so the fixes maintain the existing paradigm rather than adopting the end-state's structure.

---

## Data Flow Analysis

The data flow is clean and consistent:

1. **Backend** (`config.ts` GET `/`): Reads all rows from `config` SQLite table, JSON.parse each value (fallback to raw string), returns `c.json(ok({ config }))`.
2. **Envelope helper** (`sse.ts` `ok()`): Spreads object data, producing `{ ok: true, data: { config: {...} }, config: {...}, timestamp }`.
3. **API client** (`api-client.ts` `request<T>()`): Unwraps `envelope.data` as `ConfigGetResponse`, returning `{ config: Record<string, unknown> }`.
4. **Frontend** (`AppConfig.tsx`): Accesses `data.config`, iterates with `Object.entries()`.

Shape matches at every boundary. No mismatch.

---

## Frontend Bugs Found & Fixed

### HIGH: Memory leak -- setTimeout never cleared on unmount
- **Severity**: High
- **Root cause**: Lines 81, 108 (original) called `setTimeout(() => setSaveStatus(null), 3000)` with no cleanup. If the component unmounts within 3 seconds of a save, the timeout fires and calls `setSaveStatus` on an unmounted component.
- **Impact**: React warning "Can't perform a React state update on an unmounted component." Repeated navigations between dashboard views during active editing would accumulate leaked timeouts.
- **Fix**: Added `saveTimerRef` to track the active timeout. Cleanup effect clears it on unmount. The `showSaveStatus` helper replaces inline `setTimeout` calls, clears any previous timeout before scheduling a new one.

### HIGH: No unmount guard on any async path
- **Severity**: High
- **Root cause**: Three async functions (`fetchConfig`, `handleSave`, `handleAdd`) all call setState after awaiting API calls. None check whether the component is still mounted.
- **Impact**: Same React warning as above. More likely to trigger than the timeout issue because network latency can easily exceed navigation speed.
- **Fix**: Added `mountedRef` (initialized `true`, set to `false` in cleanup effect). All three async functions check `mountedRef.current` before every `setState` call after each `await`.

### MEDIUM: Credentials exposed in plain text
- **Severity**: Medium (security)
- **Root cause**: Config keys like `jiraApiToken`, `deepgramApiKey`, `outlookClientId`, `notionApiKey` are displayed as raw text in the UI. Anyone viewing the dashboard (which runs on localhost:3790 with no auth) can see all API keys and tokens.
- **Impact**: Credential leakage to anyone with network access to the machine. The dashboard has no authentication.
- **Fix**: Added `isSensitiveKey()` function that pattern-matches key names against known sensitive patterns (`apikey`, `token`, `secret`, `password`, `credential`, `private`, `key`). Sensitive values are masked in display mode (first 4 chars + asterisks). Values are shown in full only when the user clicks Edit. A "sensitive" badge appears next to the key name.

### MEDIUM: No refresh indication
- **Severity**: Medium (UX)
- **Root cause**: `loading` state only gates the initial load. Clicking "Refresh" re-fetches config but the user sees no visual feedback -- the list stays static, button doesn't change, no spinner.
- **Impact**: User has no way to know if refresh is in progress, complete, or failed. On slow networks, they may click multiple times.
- **Fix**: Added `refreshing` state. Refresh button shows "Refreshing..." and is disabled while the fetch is in flight. `fetchConfig` accepts an `isRefresh` parameter to control which loading state it sets.

### MEDIUM: Anti-flash loading -- bare text instead of skeleton
- **Severity**: Medium (UX / design system compliance)
- **Root cause**: Loading state rendered `<div>Loading config...</div>` -- plain text with no structure. The Claude Cowork design system expects skeleton loaders that match the content layout.
- **Impact**: Visual flash when transitioning from loading text to rendered config cards. Jarring UX, inconsistent with other dashboard views.
- **Fix**: Replaced with 4 skeleton cards (using `prism-card` class) with gray placeholder bars that approximate the shape of real config entries.

### LOW: Error state not dismissible
- **Severity**: Low
- **Root cause**: The error banner has no close/dismiss button. It only clears when a subsequent `fetchConfig` succeeds. Errors from `handleSave` or `handleAdd` overwrite any previous error. There's no way for the user to acknowledge and dismiss the error.
- **Impact**: Error banner persists indefinitely if the user doesn't refresh. Stale error messages can be confusing.
- **Fix**: Added an "x" dismiss button to the error banner. User can manually clear the error.

### LOW: Unused `React` import
- **Severity**: Low
- **Root cause**: Line 1 imported `React` from the default import, which is unnecessary with the modern JSX transform (React 17+ with `"jsx": "react-jsx"` in tsconfig).
- **Impact**: No runtime impact, but adds an unused import that linters would flag.
- **Fix**: Removed the `React` default import, kept only named imports (`useState`, `useEffect`, `useCallback`, `useRef`).

### LOW: Null safety on `data.config` access
- **Severity**: Low (defensive)
- **Root cause**: `Object.entries(data.config)` would crash if the backend returns `{ config: null }` or `{ config: undefined }`. While the current backend always returns an object, future changes or network issues could produce unexpected shapes.
- **Impact**: Unhandled runtime error if config is null/undefined.
- **Fix**: Added null coalescing: `const configObj = data?.config ?? {}`.

### LOW: Header count shows during initial load
- **Severity**: Low
- **Root cause**: The subtitle always showed `{entries.length} configuration entries` even during initial load (when entries is `[]`), displaying "0 configuration entries" before data arrives.
- **Impact**: Misleading -- implies there are no entries when they haven't loaded yet.
- **Fix**: Conditional text: shows "Loading..." during initial load, then the count after data arrives.

---

## Backend Issues (DOCUMENTED ONLY -- not fixed)

### B1: No DELETE endpoint for config entries
- **File**: `src/core/api/routes/config.ts`
- **Issue**: The config routes provide GET (read) and PUT (upsert) but no DELETE endpoint. Once a config key is written, it cannot be removed through the API. The only way to delete a key is direct SQLite manipulation.
- **Impact**: Stale or experimental config keys accumulate over time with no cleanup path. The frontend has no delete button (correctly, since there's no backend endpoint to call).
- **Recommendation**: Add `DELETE /config/:key` endpoint that removes the row from the `config` table and clears it from the in-memory `configStore`.

### B2: No input validation on config keys
- **File**: `src/core/api/routes/config.ts`, lines 62-88
- **Issue**: The PUT endpoint accepts any string as a config key with no validation. Keys like empty strings, strings with SQL injection patterns, or absurdly long keys are all accepted. The only check is `if (!body.key)` which only catches empty/falsy values on the body-level PUT.
- **Impact**: Malformed keys can be written to the database. The parameterized SQLite query prevents SQL injection, but keys like `""` (empty after trim), keys with newlines, or keys > 1000 chars are all valid.
- **Recommendation**: Add key validation: non-empty, trimmed, max length (e.g., 256 chars), alphanumeric + dots/underscores/hyphens pattern.

### B3: No authentication or authorization on config endpoints
- **File**: `src/core/api/server.ts` (global), `src/core/api/routes/config.ts`
- **Issue**: The entire API (including config write endpoints) is exposed on `localhost:3788` with CORS `*` and no authentication. Any process on the machine (or any browser tab) can read and modify config, including sensitive keys like API tokens.
- **Impact**: Any local process can exfiltrate API keys or modify agent behavior by changing config. Combined with the CORS wildcard, a malicious webpage could make cross-origin requests to `localhost:3788` and read all config including credentials.
- **Recommendation**: At minimum, add a bearer token check on write endpoints. Consider restricting CORS to known origins.

### B4: `configStore.set()` has no type safety or validation
- **File**: `src/core/api/routes/config.ts`, lines 80-82
- **Issue**: The PUT handler calls `deps.configStore.set(body.key, body.value)` if the configStore exists, but `configStore` is typed as `any`. There's no validation that the value matches what the configStore expects for that key. The SQLite write and the in-memory write can diverge if the configStore rejects or transforms the value.
- **Impact**: Silent divergence between SQLite state and in-memory state. The next restart will re-read from SQLite, potentially loading a value the configStore doesn't handle well.
- **Recommendation**: Type the configStore properly in `CoreDependencies` and validate values before writing.

### B5: `ok()` envelope helper spreads data at top level (by design, but confusing)
- **File**: `src/core/api/middleware/sse.ts`, lines 118-126
- **Issue**: The `ok()` helper spreads object data properties to the top level of the response, so `ok({ config })` produces `{ ok: true, data: { config: ... }, config: ..., timestamp }`. This means `config` exists at both `response.data.config` and `response.config`. The API client reads from `envelope.data`, so this works, but the dual-path is a footgun for anyone consuming the API directly (e.g., curl, external tools).
- **Impact**: No current bug, but the spread behavior is surprising. If a data object has an `ok`, `data`, or `timestamp` property, it would collide with the envelope fields.
- **Recommendation**: Either always nest inside `data` (remove the spread) or document the behavior. Consider what happens if someone writes a config key named `ok` or `timestamp`.

---

## Gap Analysis vs Desired End-State

The desired end-state (`SettingsPage.tsx`) is a fundamentally different component:

| Aspect | Current AppConfig | Desired SettingsPage |
|--------|------------------|---------------------|
| **Purpose** | Raw key-value config editor | Organized settings with categories |
| **Data source** | `GET /api/config` (flat key-value) | Hardcoded setting definitions with switches |
| **Edit model** | Inline text editing per key | Toggle switches per feature |
| **Categories** | None (flat list) | Appearance, Agent Behavior, Safety, Notifications, Integrations |
| **Components** | Custom inline cards | shadcn/ui Card, Switch, Label, Badge, motion |
| **Persistence** | Real API calls to SQLite | Toast notifications only (no backend persistence) |
| **Auth state** | None | Integration connection status |

The two serve different roles: AppConfig is the admin-level raw config editor (appropriate for the dashboard), while SettingsPage is the user-facing settings panel (appropriate for the renderer/Electron UI). No convergence is needed -- they should remain separate components for separate audiences.

---

## Files Modified

| File | Change |
|------|--------|
| `src/dashboard/views/AppConfig.tsx` | Fixed 8 bugs: unmount guard, timeout leak, credential masking, refresh state, skeleton loader, error dismiss, null safety, unused import |
