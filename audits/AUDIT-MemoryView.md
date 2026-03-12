# AUDIT: MemoryView.tsx

**File**: `src/renderer/views/MemoryView.tsx`
**Auditor**: Claude Opus 4.6
**Date**: 2026-03-11
**Status**: FIXED (frontend) / DOCUMENTED (backend)

---

## Summary

MemoryView is a read-only inspector for Prism's 15 memory blocks, grouped by persistence scope (persistent vs. session). It fetches blocks via IPC (`window.prism.blocks.getAll`), subscribes to real-time modifications, loads modification history on-demand, and renders collapsible cards with agent ownership, char-count bars, and audit trail.

The primary critical bug was a **data shape mismatch** between what the IPC backend returns and what the view expected, causing `charCount` to be `undefined` on every block. This made all blocks appear empty, stats show `NaN`, and the active-agents legend disappear entirely.

---

## Frontend Bugs Found and Fixed

### FIX-1: Data shape mismatch -- missing `charCount` (CRITICAL)

**Problem**: The IPC handler `blocks:getAll` calls `memoryBlocks.getAllBlocks()` which returns objects shaped as `{ label, description, value, owner, readers, version, updatedAt, updatedBy }`. This shape does **not** include `charCount`. The view cast the response to `MemoryBlockState[]` (which requires `charCount: number`) and then read `b.charCount` for:
- Total char stats (line 143) -- produced `NaN`
- Active agent detection (line 144) -- `undefined > 0` is always false, empty legend
- Block section populated count (line 245) -- all blocks show as unpopulated
- Empty detection in BlockCard (line 304) -- all blocks appear empty

**Fix**: Added a `BackendBlock` interface and `normalizeBlock()` function that derives `charCount` from `value.length` when absent. The fetch useEffect now normalizes every block on arrival. Also guarded all `charCount` reads with `?? 0` fallbacks as defense-in-depth.

### FIX-2: Memory leak -- setTimeout without cleanup (MEDIUM)

**Problem**: The `onChange` subscription in `useEffect` (line 106-107 original) called `setTimeout(() => setFlashLabel(null), 1200)` without storing or clearing the timer handle. If the component unmounted before the timer fired, React would warn about state updates on unmounted components. Additionally, rapid modifications would leave stale timers.

**Fix**: Stored the timer handle in a `let flashTimer` variable. Previous timers are cleared before setting new ones. The cleanup function now clears the timer before calling `dispose()`.

### FIX-3: Stale closure in loadHistory callback (MEDIUM)

**Problem**: `loadHistory` had `historyCache` in its dependency array. Since `historyCache` is an object that changes identity on every update, `loadHistory` was recreated after every history load, which cascaded to `toggleExpand` being recreated too. The stale closure risk meant reading an outdated `historyCache` value.

**Fix**: Removed `historyCache` from the dependency array. Instead, use `setHistoryCache((prev) => ...)` with a functional check that reads the latest state without mutation. The callback is now stable (`[]` deps).

### FIX-4: No cancellation on async mount fetch (MEDIUM)

**Problem**: The `useEffect` that fetches all blocks ran an async IIFE but had no protection against setting state after unmount (e.g., fast navigation away from the view).

**Fix**: Added a `cancelled` flag that is set to `true` in the cleanup return. The async callback checks `if (cancelled) return` before calling `setBlocks`.

### FIX-5: Backend blocks not in DEFAULT_MEMORY_BLOCKS silently dropped (MEDIUM)

**Problem**: Block grouping used `PERSISTENT_LABELS.map(l => blockMap.get(l))` and `SESSION_LABELS.map(l => blockMap.get(l))`, both derived from the hardcoded `DEFAULT_MEMORY_BLOCKS`. If the backend returned a block with a label not in that array (e.g., a new block added at runtime), it would not appear in either group.

**Fix**: Added a catch-all that finds blocks not in `knownLabelsSet` and appends them to `sessionBlocks`.

### FIX-6: Division by zero guard on char count bar (LOW)

**Problem**: The char count bar calculated `(block.charCount / schema.maxChars) * 100`. If `maxChars` were 0 (which the HTTP API block route defaults to for unknown schemas), this would produce `Infinity`.

**Fix**: Added `schema.maxChars > 0` guard to the render condition.

### FIX-7: Unused import `useRef` (LOW)

**Problem**: `useRef` was imported but never used.

**Fix**: Removed from the import statement.

### FIX-8: Added search functionality (ENHANCEMENT)

**Problem**: The desired end-state mockup has a search bar for filtering memory items. The current view had no search.

**Fix**: Added a `searchQuery` state, a search input with a `Search` icon in the header bar, and filtering logic that matches against label, humanized label, value content, and agent name.

### FIX-9: History response normalization (LOW)

**Problem**: `blocks.getHistory` response was cast directly to `MemoryBlockModification[]` without validating it's an array. If the IPC returned a non-array (e.g., an error object), this would crash.

**Fix**: Added `Array.isArray(h) ? h : []` guard when storing history.

---

## Backend Issues (DOCUMENTED ONLY -- NOT FIXED)

### BACKEND-1: `getAllBlocks()` does not return `charCount`

**File**: `src/core/storage/memory-blocks.ts` line 319
**Severity**: Critical (causes frontend data shape mismatch)

The `getAllBlocks()` method returns `{ label, description, value, owner, readers, version, updatedAt, updatedBy }` but does NOT include `charCount`. The frontend `MemoryBlockState` interface requires it. Either:
- Add `charCount: value.length` to the return object in `getAllBlocks()`, or
- Add `charCount: state?.charCount ?? value.length` using the block state from working memory.

### BACKEND-2: HTTP blocks route merges `schema` as nested object; IPC does not

**File**: `src/core/api/routes/blocks.ts` lines 67-81 vs `src/core/storage/memory-blocks.ts` lines 319-335
**Severity**: Medium (inconsistent API surfaces)

The HTTP `GET /blocks` route returns `{ ...state, schema: { ... } }` (nested schema object). The IPC `blocks:getAll` handler returns `{ label, description, value, owner, readers, ... }` (flat fields). Consumers must handle both shapes. Recommend aligning to one convention.

### BACKEND-3: `MemoryBlockManager` does not extend EventEmitter

**File**: `src/core/storage/memory-blocks.ts`
**Severity**: Medium (real-time updates may not work)

The `ipc-bridge.ts` (line 930) checks `if (typeof (memoryBlocks as any).on === 'function')` before subscribing to `'modified'` events. The `MemoryBlockManager` class does not extend EventEmitter and has no `emit('modified', ...)` call in `writeBlock()`. This means the `block:modified` IPC channel never fires, and the frontend's `onChange` subscription will never receive updates.

**Impact**: Real-time flash animations and live block value updates in the UI will not work. Blocks will only show their initial load state until the user navigates away and back.

**Fix needed**: `MemoryBlockManager` should extend `EventEmitter` and emit `'modified'` in `writeBlock()` with a `MemoryBlockModification` payload.

### BACKEND-4: History endpoint wraps response in `ok({...})` envelope

**File**: `src/core/api/routes/blocks.ts` line 114
**Severity**: Low (only affects dashboard HTTP client, not Electron IPC)

The HTTP `GET /blocks/:label/history` route returns `ok({ history, items, modifications })` which wraps the array in `{ ok: true, data: { history: [...] } }`. The IPC path returns the raw array. Dashboard consumers must unwrap `data.history`; Electron consumers get the array directly. Not a bug per se, but a divergence that could confuse shared code.

### BACKEND-5: No error response when `blocks:getAll` IPC fails

**File**: `src/main/ipc-bridge.ts` line 228-229
**Severity**: Low

The IPC handler `blocks:getAll` directly returns `memoryBlocks.getAllBlocks()` with no try/catch. If the DB is corrupt or not initialized, the renderer gets an unhandled rejection. Other IPC handlers like `chat:send` wrap in try/catch and return `{ success: false, error }`.

---

## Desired End-State Comparison

The desired mockup (`client/src/pages/Memory.tsx`) represents a **fundamentally different view** -- a persistent memory store (facts, decisions, preferences, patterns, behavioral insights) with search, type filtering, confidence bars, delete/re-verify actions, and usage counts. This is closer to Prism's `persistentStore` (Tier 3 long-term memory) than the memory blocks system.

The current `MemoryView.tsx` shows the **15 shared memory blocks** (working memory / Tier 1-2). These are complementary but different data sources. The desired end-state's features map as follows:

| Desired Feature | Current Status | Gap |
|---|---|---|
| Search | ADDED (search across blocks) | Partial -- searches block content, not persistent store |
| Type-based filtering | N/A | Memory blocks don't have "types" like fact/decision |
| Delete items | N/A | Blocks can't be deleted (schema-defined) |
| Re-verify action | N/A | No verification concept for blocks |
| Confidence bar | N/A | Blocks don't have confidence scores |
| Add Memory button | N/A | Blocks are agent-written, not user-created |
| Usage count | N/A | Blocks don't track usage |

**Recommendation**: The current MemoryView correctly represents memory blocks. The desired mockup features would be better served by a separate "Knowledge" or "Long-Term Memory" view that queries `persistentStore` via `window.prism` (would need new IPC wiring for `persistentStore.search()`, `persistentStore.delete()`, etc.).

---

## Files Modified

- `src/renderer/views/MemoryView.tsx` -- All frontend fixes applied

## Files Analyzed (not modified)

- `src/core/storage/memory-blocks.ts` -- Backend data source
- `src/core/api/routes/blocks.ts` -- HTTP API route
- `src/core/api/routes/memory.ts` -- Persistent store route (separate system)
- `src/main/ipc-bridge.ts` -- IPC wiring
- `src/preload/index.ts` -- Context bridge
- `src/shared/agent-types.ts` -- Type definitions
- `src/shared/types.ts` -- Core domain types
- `src/shared/api-types.ts` -- API response types
- `src/global.d.ts` -- Window type declarations
- `audits/desired-endstate/client/src/pages/Memory.tsx` -- Desired mockup
