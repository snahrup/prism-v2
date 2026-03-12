# AUDIT: ChatInput.tsx

**File**: `src/renderer/components/ChatInput.tsx`
**Auditor**: Claude Opus 4 (automated)
**Date**: 2026-03-11
**Lines (pre-fix)**: 345
**Lines (post-fix)**: 397

---

## Summary

`ChatInput` is the rich input component used across all Prism chat surfaces (main window, widget). It handles auto-resizing textarea, clipboard image paste, file upload via `<input type="file">`, drag-and-drop, an attachment strip with thumbnails, and submit. The component builds a `ChatPayload` object (text + optional images/files) and passes it to the parent via `onSubmit`.

The component had a critical stale closure bug that allowed exceeding attachment limits, a memory leak from un-revoked object URLs on unmount, missing FileReader error handling, no text length validation, and missing accessibility attributes. All frontend bugs were fixed in-place. Backend issues are documented below but not fixed.

---

## Frontend Bugs Found & Fixed

### FIX-01: Stale closure in readFileAsAttachment bypasses attachment limits (CRITICAL)

**Problem**: `readFileAsAttachment` (line 92-128 original) was in a `useCallback` with `[attachments]` in its dependency array. It read `attachments` state directly to count current images/files for limit enforcement:

```ts
const currentImages = attachments.filter(a => a.type === 'image').length;
```

However, the actual state append used the functional updater `setAttachments(prev => [...prev, ...])`. This created a dangerous mismatch: the limit check used a stale snapshot of `attachments` while the updater correctly used the latest state. When rapidly adding files (e.g., drag-dropping 10 images at once), the limit check would pass for all of them because `attachments` was still empty/stale at the time each check ran, but the functional updater would happily append all 10.

Additionally, every time `attachments` changed, the entire callback was recreated, which cascaded through `handlePaste`, `handleDrop`, and `handleFileSelect` (all of which depend on `readFileAsAttachment`), causing unnecessary re-renders.

**Fix**:
1. Added `attachmentsRef` that mirrors `attachments` state (`attachmentsRef.current = attachments` on every render).
2. Changed `readFileAsAttachment` to read from `attachmentsRef.current` instead of closed-over `attachments`.
3. Removed `attachments` from the dependency array (now `[]`), eliminating the cascade of callback recreations.
4. Added a secondary limit check *inside* the `setAttachments` functional updater to catch the true race condition (two FileReader callbacks resolving in the same tick). If the updater detects the limit is already reached, it returns `prev` unchanged and revokes the orphaned object URL.

### FIX-02: Object URL memory leak on unmount (HIGH)

**Problem**: If the component unmounts while attachments with `previewUrl` values exist (e.g., user navigates away from the chat view, or the widget window closes), the `URL.createObjectURL()` blobs are never revoked. The `handleSubmit` path correctly revokes them, and `removeAttachment` correctly revokes on individual removal, but the unmount path was completely missing.

Over a long session where users attach images, preview them, then navigate away without sending, this leaks blob memory.

**Fix**: Added `mountedRef` and an unmount cleanup `useEffect` that iterates `attachmentsRef.current` and revokes all outstanding `previewUrl` values.

### FIX-03: State updates after unmount in FileReader callbacks (HIGH)

**Problem**: Both `FileReader.onload` callbacks (for images and text files) call `setAttachments()` unconditionally. The image path is particularly bad because `resizeImageIfNeeded` is an async operation -- the component can unmount between the `FileReader.onload` firing and the `resizeImageIfNeeded` promise resolving. This triggers React warnings about state updates on unmounted components.

**Fix**: Added `mountedRef` checks at the top of both `reader.onload` callbacks. For the image path, added a second check after the `await resizeImageIfNeeded()` call since that's an async boundary where unmount can happen.

### FIX-04: Missing FileReader error handlers (MEDIUM)

**Problem**: Both FileReader instances (image reader on line 104, text reader on line 118) set only `onload` handlers. If a file read fails (corrupted file, permission denied, file removed between selection and read), the `onerror` event fires but is unhandled. The user sees no feedback and the attachment silently fails to appear.

**Fix**: Added `reader.onerror` handlers to both readers that log a warning with the filename. (Full user-facing error feedback would require a toast/notification system, which is a feature gap documented in the backend issues section.)

### FIX-05: No text input length validation (MEDIUM)

**Problem**: The textarea had no `maxLength` attribute and no length check in `handleSubmit`. A user could paste a 500KB text block and submit it, sending a massive payload through IPC to the Claude API. While `CHAT_LIMITS.MAX_TOTAL_PAYLOAD_BYTES` exists in `types.ts`, it was never enforced anywhere in the chain.

**Fix**:
1. Added `MAX_TEXT_LENGTH = 32_000` constant.
2. Added `maxLength={MAX_TEXT_LENGTH}` HTML attribute on the textarea.
3. Added length check in the `onChange` handler to reject input exceeding the limit.
4. Added `trimmed.length > MAX_TEXT_LENGTH` guard in `handleSubmit` as a defense-in-depth check.

### FIX-06: Missing ARIA labels on interactive elements (MEDIUM)

**Problem**: The attach button, textarea, and send button had `title` attributes but no `aria-label`. Screen readers cannot properly identify these controls.

**Fix**: Added `aria-label` to all three interactive elements:
- Attach button: "Attach file or image"
- Textarea: "Chat message input"
- Send button: "Send message"

---

## Backend Issues (DOCUMENTED ONLY -- NOT FIXED)

### BACKEND-01: User message images/files not persisted to SQLite (HIGH)

**Location**: `src/main/ipc-bridge.ts`, lines 110-117

The `chat:stream` handler persists the user message with only `content`, `role`, `timestamp`, and `source`. The `payload.images` and `payload.files` arrays from the `ChatPayload` are passed to `agents.chat.streamChat()` but **not included in the persisted user message**:

```ts
const userMsg = {
  id: `msg-...`,
  role: 'user' as const,
  content: payload.text,
  timestamp: Date.now(),
  source: 'chat',
  // images and files are MISSING here
};
persistAndBroadcast(userMsg);
```

This means:
1. Chat history reload (`chat:getHistory`) shows user messages without their attachments.
2. Cross-window sync via `chat:message-added` broadcasts messages without attachments.
3. The `ChatMessageBubble` component checks for `message.images` and `message.files` to render attachment thumbnails, but they'll always be `undefined` for reloaded messages.

**Recommendation**: Include `images: payload.images, files: payload.files` in the persisted `userMsg` object. The `sessionStore.saveChatHistory` would also need to handle the BLOB/TEXT storage of base64 image data (which may require schema changes).

### BACKEND-02: No MAX_TOTAL_PAYLOAD_BYTES enforcement anywhere (MEDIUM)

**Location**: `src/shared/types.ts` line 109, `src/main/ipc-bridge.ts`, `src/core/agents/chat-agent.ts`

`CHAT_LIMITS.MAX_TOTAL_PAYLOAD_BYTES` (20MB) is defined but never checked. A user could attach 5 images at 5MB each (25MB total) which exceeds the limit. Neither the frontend, the IPC bridge, nor the chat agent validates total payload size.

**Recommendation**: Add a total payload size check in the `chat:stream` handler before calling `agents.chat.streamChat()`. Alternatively, enforce it in `ChatInput.tsx` on the frontend (computing total base64 size + file content size before submit).

### BACKEND-03: `persistAndBroadcast` type mismatch with ChatMessage (LOW)

**Location**: `src/main/ipc-bridge.ts`, lines 85-95

The `persistAndBroadcast` function accepts a loosely typed object and casts to `any` when calling `sessionStore.saveChatHistory`. The `role` field is typed as `string` but `ChatMessage.role` expects `ChatMessageRole` (`'user' | 'assistant' | 'system'`). The `images` and `files` fields are typed as `unknown[]` while `ChatMessage` expects `ChatImageAttachment[]` and `ChatFileAttachment[]`.

This isn't a runtime bug today, but means TypeScript provides no safety guarantees on the shape of persisted messages.

### BACKEND-04: Data shape mismatch between ChatPayload and ChatImageAttachment (MEDIUM)

**Location**: `src/shared/types.ts`, lines 69-85 vs 98-102

`ChatPayload.images` items have `{ base64, mediaType, filename }` (3 fields).
`ChatImageAttachment` (used in `ChatMessage.images`) has `{ id, base64, mediaType, filename, width?, height?, sizeBytes }` (7 fields).

When the user message is eventually persisted with images, the IPC bridge would need to hydrate the missing fields (`id`, `sizeBytes`, optionally `width`/`height`). Currently this transformation doesn't happen anywhere.

Similarly, `ChatPayload.files` items have `{ filename, content, language? }` while `ChatFileAttachment` has `{ id, filename, content, language?, sizeBytes }`. The `id` and `sizeBytes` fields need to be added during hydration.

### BACKEND-05: `chat:send` (non-streaming) handler doesn't persist messages (LOW)

**Location**: `src/main/ipc-bridge.ts`, lines 97-105

The `chat:send` handler (non-streaming path) calls `agents.chat.handleMessage()` but does not persist the user or assistant message. Only the `chat:stream` handler does persistence. If any code path uses `window.prism.chat.send()` instead of `window.prism.chat.stream()`, those messages are lost from history.

### BACKEND-06: Silent file rejection provides no user feedback (LOW)

**Location**: Frontend `readFileAsAttachment` + no backend notification system

When a file exceeds `MAX_IMAGE_BYTES` (5MB) or `MAX_FILE_BYTES` (100KB), or when the per-type limit is reached, the file is silently dropped with an early `return`. The user gets no toast, no error message, no visual feedback. They simply see nothing happen after selecting a file.

**Recommendation**: Either emit a visual warning in the component (e.g., a briefly shown message strip) or use the `window.prism.notify.show()` API to display an OS toast explaining why the file was rejected.

---

## XSS Analysis

**Filenames in attachment strip**: React's JSX rendering auto-escapes text content, so `{att.filename}` in the `<span>` element is safe. A filename like `<script>alert(1)</script>.png` would be rendered as literal text, not executed.

**Filenames in `alt` attributes**: `alt={att.filename}` on `<img>` elements is also safe -- React escapes attribute values.

**Markdown rendering in ChatMessageBubble**: The downstream `ChatMessageBubble` component uses `dangerouslySetInnerHTML={{ __html: renderedHtml }}`, but the `renderMarkdown` function in `src/renderer/lib/markdown.ts` applies `escapeHtml()` to all non-code-block lines before inline formatting. Code blocks are also escaped. The inline formatting regexes (`**bold**`, `*italic*`, etc.) operate on already-escaped text and produce safe HTML tags. The markdown renderer is **not vulnerable** to XSS via user input.

**Object URL injection**: `att.previewUrl` is always created via `URL.createObjectURL(file)`, which produces a `blob:` URL. This is safe for `<img src>` usage.

---

## Architecture Notes

- `ChatInput` is a pure presentation component -- it builds a `ChatPayload` and delegates to the parent's `onSubmit`. It has no IPC awareness.
- The `useChat` hook (consumer of `ChatInput`'s output) handles IPC via `window.prism.chat.stream()`.
- The preload layer (`src/preload/index.ts`) correctly exposes `chat.stream` and `chat.send` with matching type signatures.
- The `ChatPayload` type is shared across frontend, preload, and backend -- no serialization mismatches at the type level (though the implementation gap in BACKEND-01 means the full payload isn't actually persisted).
