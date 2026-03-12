# AUDIT: MessageLog.tsx

**File**: `src/dashboard/views/MessageLog.tsx`
**Backend**: `src/core/api/routes/messages.ts`
**API Client**: `src/dashboard/lib/api-client.ts`
**SSE Client**: `src/dashboard/lib/sse-client.ts`
**Date**: 2026-03-11

---

## Summary

MessageLog is the dashboard view for browsing the agent bus message history and cross-session communications. It consumes `GET /messages` via the API client, supports agent/type filtering and pagination, and refreshes on SSE `message:new` events. The view renders each message in a clickable row that expands to show the full payload.

---

## Frontend Bugs Fixed

### F1. CRITICAL: Data shape mismatch — `messages` and `total` always `undefined`

**Root cause**: The backend route at `messages.ts:121` does:
```ts
return c.json({ ...ok(allMessages), messages: allMessages, total: allMessages.length });
```
The `ok()` helper (in `sse.ts:118-126`) receives `allMessages` which is an **array**. For arrays, `ok()` returns `{ ok: true, data: [...], timestamp }` (arrays are not spread). So the final JSON is:
```json
{ "ok": true, "data": [...], "timestamp": ..., "messages": [...], "total": N }
```
The API client's `request<T>()` reads `envelope.data` which is the raw merged array. But `MessageListResponse` expects `{ messages: BusMessage[], total: number }`. The frontend tried `data.messages` and `data.total` on the raw array — both `undefined`. Result: the view always shows "No messages found" regardless of how many messages exist in the database.

**Fix**: Added `normalizeMessageResponse(raw)` that handles both shapes — a raw array (what actually arrives) and the expected `{ messages, total }` object (in case the backend is fixed later). The function also coerces cross-session messages into `BusMessage`-compatible shape (see F2).

### F2. CRITICAL: Mixed types in message array — cross-session messages crash rendering

**Root cause**: The backend merges `BusMessage[]` and `CrossSessionMessage[]` into a single array (messages.ts:111-118). These types have completely different field names:
- `BusMessage`: `msgId`, `fromAgent`, `toAgent`, `type`, `priority`, `payload`, `status`, `createdAt`
- `CrossSessionMessage`: `id`, `fromSessionId`, `fromSessionName`, `content`, `type`, `read`, `created`

The frontend rendered every item as `BusMessage`, accessing `msg.fromAgent`, `msg.msgId`, `msg.priority`, `msg.createdAt`, `msg.status`, `msg.payload` — all of which are `undefined` on cross-session messages. This caused: blank rows, `new Date(undefined)` yielding "Invalid Date" in timestamps, `PRIORITY_LABELS[undefined]` returning `undefined` (null crash on `priority.label`), and `undefined` React keys.

**Fix**: The `normalizeMessageResponse` function now detects cross-session messages (items without `msgId`) and adapts them into `BusMessage`-compatible shape, mapping `fromSessionName`/`fromSessionId` to `fromAgent`, `content` to `payload`, `created` to `createdAt`, etc.

### F3. Unstable React keys — `undefined` keys for cross-session messages

**Root cause**: `key={msg.msgId}` where `msg.msgId` is `undefined` for cross-session messages. This causes React key collisions, duplicate rendering, and console warnings.

**Fix**: Changed to `key={msg.msgId ?? `msg-${idx}`}` with index fallback. The key is now computed once as `const id = msg.msgId ?? `msg-${idx}`` and reused for both the `key` prop and `expandedId` comparison.

### F4. State-after-unmount on async fetches

**Root cause**: `fetchMessages` calls `setMessages`, `setTotal`, `setError`, `setLoading` after an `await`. If the component unmounts while the fetch is in flight (user navigates to a different dashboard tab), React would attempt to update state on an unmounted component. The 15-second polling `setInterval` also calls `fetchMessages` which has the same issue — the interval continues firing while the async callback resolves after unmount.

**Fix**: Added `mountedRef` (`useRef(true)`) set to `false` on cleanup. All `setState` calls in `fetchMessages` are gated by `if (!mountedRef.current) return`.

### F5. No loading indicator on filter/page changes — stale data flash

**Root cause**: The `loading` state was only `true` on initial mount. When the user changed a filter or switched pages, `fetchMessages` was called but `loading` remained `false`, so the user saw stale data from the previous query while the new query was in-flight. No visual feedback that data was refreshing.

**Fix**: `fetchMessages` now accepts a `showLoading` parameter. The initial fetch passes `true` (shows "Loading messages..." skeleton), while polling and SSE-triggered refreshes pass `false` (silent background refresh to avoid flicker). Filter/page changes trigger a new `useCallback` which runs the initial fetch path with `showLoading = true`.

### F6. SSE effect fires redundant fetch on mount

**Root cause**: The SSE effect checked `if (sseEvents.length > 0)`, which is immediately true when the component mounts while the parent `App` has already accumulated `message:new` events in its buffer. This triggers a duplicate fetch alongside the initial mount fetch — two concurrent requests for the same data.

**Fix**: Added `sseCountRef` to track the previous SSE event count. The effect now only fires when `sseEvents.length !== sseCountRef.current`, skipping the initial mount when the buffer already has events from before the component was rendered.

### F7. Null crashes on `MessageRow` field access

**Root cause**: Multiple fields accessed without null guards: `msg.fromAgent` used directly in string interpolation and as `AGENT_COLORS` lookup key, `msg.status` rendered directly (would render `undefined` as text), `msg.type` rendered directly, `msg.createdAt` passed to `new Date()` without type check (yields "Invalid Date"), `msg.msgId` displayed in expanded detail.

**Fix**: Added null coalescing on all field accesses:
- `msg.fromAgent ?? 'unknown'`
- `msg.status ?? ''`
- `msg.type ?? '—'`
- `typeof msg.createdAt === 'number' ? new Date(msg.createdAt) : new Date()`
- `msg.msgId ?? '—'` in the expanded detail section
- `msg.type` null-check before `TYPE_COLORS` lookup

### F8. Removed unused `AgentId` import

The `AgentId` type was imported from `@shared/agent-types` but never used in the component. Removed to clean up.

---

## Backend Issues (Documented, Not Fixed)

### B1. CRITICAL: `total` field is always wrong — pagination is broken

**Location**: `messages.ts:121`
```ts
return c.json({ ...ok(allMessages), messages: allMessages, total: allMessages.length });
```

The `total` is set to `allMessages.length` which is the **current page size** (capped by `limit`), not the total count of messages in the database. The frontend uses `total` to compute `totalPages = Math.ceil(total / LIMIT)` — since `total <= LIMIT` always, the view will never show more than 1 page, even if there are thousands of messages in the database.

**Required fix**: Run a separate `SELECT COUNT(*)` query (with the same filter conditions, minus LIMIT/OFFSET) for bus messages. For cross-session messages, either do the same or at minimum sum both counts. Return this as the `total` field.

### B2. HIGH: `JSON.parse(row.payload)` with no try/catch — unhandled crash

**Location**: `messages.ts:27` in `rowToBusMessage()`
```ts
payload: JSON.parse(row.payload),
```

If `row.payload` is `null`, empty string, or malformed JSON, this throws an unhandled exception that crashes the entire route handler (caught only by the outer try/catch in the route, returning a 500 to the client). A single corrupt row would prevent the entire message list from loading.

**Required fix**: Wrap in try/catch, fall back to the raw string or `null`:
```ts
payload: (() => { try { return JSON.parse(row.payload); } catch { return row.payload; } })(),
```

### B3. HIGH: Response envelope inconsistency — `ok()` with array breaks API client contract

**Location**: `messages.ts:121`
```ts
return c.json({ ...ok(allMessages), messages: allMessages, total: allMessages.length });
```

The `ok()` helper is designed for objects — when given an array, it places the array under `.data` but doesn't spread it (can't spread arrays into objects). The route then adds `messages` and `total` at the envelope root, but the API client only reads `envelope.data`. This means the `messages` and `total` fields are inaccessible through the standard API client unwrapping.

**Required fix**: Pass an object to `ok()` instead of the raw array:
```ts
return c.json(ok({ messages: allMessages, total: totalCount }));
```

### B4. MEDIUM: Offset not applied to cross-session messages

**Location**: `messages.ts:101`
```ts
crossSql += ' ORDER BY created_at DESC LIMIT ?';
crossParams.push(limit);
```

The `offset` query parameter is applied to bus messages (line 85: `LIMIT ? OFFSET ?`) but not to cross-session messages. When paginating, cross-session messages from the first page will reappear on every subsequent page.

### B5. MEDIUM: Merged sort uses inconsistent timestamp fields

**Location**: `messages.ts:114-117`
```ts
const aTime = 'createdAt' in a ? (a as any).createdAt : (a as any).created;
```

The sort relies on runtime `in` checks and `as any` casts to distinguish between `BusMessage.createdAt` and `CrossSessionMessage.created`. This is fragile — if either type adds or renames a timestamp field, the sort breaks silently with messages appearing out of order.

### B6. LOW: Cross-session messages in `/messages` endpoint leak `fromSession` alias

**Location**: `messages.ts:105-108`
```ts
const crossMessages = crossRows.map(r => ({
  ...rowToCrossMessage(r),
  fromSession: r.from_session_id,
}));
```

The `fromSession` property is added as a convenience alias but isn't part of the `CrossSessionMessage` type definition. Consumers that type-check against the interface won't know it exists. It also creates an inconsistency — the same endpoint returns objects with different shapes depending on their origin.

### B7. LOW: No `cross_messages` table existence check

If the `cross_messages` table doesn't exist in the database (e.g., migration hasn't run), the raw SQL query at line 104 will throw, crashing the entire endpoint. The bus messages portion would succeed, but the cross-session query failure prevents any response.

---

## SSE Integration Analysis

The SSE reconnection and lifecycle management is handled by the parent `App.tsx` via `createReconnectingSSE()` in `sse-client.ts`. The SSE client implementation is sound:
- Exponential backoff on reconnection (1s to 30s cap)
- `stopped` flag prevents reconnection after explicit stop
- Cleanup on stop properly closes EventSource and clears timers
- Backoff resets on successful event receipt

The `MessageLog` component receives pre-filtered `sseEvents` (only `message:new` type) from the parent and uses them as a refresh trigger, not as a direct data source. This is a correct pattern — SSE notifies, HTTP fetches the authoritative data.

No memory leak concern in MessageLog itself from SSE — the parent caps the event buffer at 500 items.

---

## Pagination Architecture Note

Even after fixing B1 (correct `total`), pagination will remain somewhat broken because the backend merges bus messages and cross-session messages post-query, then slices to `limit`. The offset is only applied to bus messages, so the merged result set doesn't support proper cursor-based or offset-based pagination across both message types. A proper fix would require either:
1. A UNION query combining both tables with shared columns, applying LIMIT/OFFSET to the union
2. Separate pagination controls for each message type
3. Materializing a combined view/table
