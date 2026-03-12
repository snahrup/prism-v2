# Audit: ChatMessageBubble.tsx

**File**: `src/renderer/components/ChatMessageBubble.tsx` (210 lines post-fix)
**Related**: `src/renderer/lib/markdown.ts`, `src/shared/types.ts`
**Auditor**: Claude Agent
**Date**: 2026-03-11
**Status**: FIXED (5 bugs fixed in-place, 3 observations documented)

---

## Bugs Found & Fixed

### BUG-1: Unhandled Promise Rejection in Clipboard Copy (FIXED)

**Severity**: Medium
**Line**: 64-68 (original 54-57)

`navigator.clipboard.writeText()` returns a Promise that was not caught. In Electron contexts where clipboard permissions may be restricted, or when `message.content` is `undefined`, this throws an unhandled rejection that could surface as a console error or crash error boundary in strict mode.

**Fix**: Wrapped in `.then()/.catch()` chain; added nullish coalescing (`message.content ?? ''`) to guard against undefined content.

### BUG-2: Invalid Date Crash on Missing Timestamp (FIXED)

**Severity**: Medium
**Line**: 197-204 (original 182-184)

`new Date(message.timestamp).toLocaleTimeString()` produces the string `"Invalid Date"` when `message.timestamp` is `undefined`, `null`, or `NaN`. While the `ChatMessage` type declares `timestamp: number` as required, runtime data from SQLite or SSE may omit it.

**Fix**: Added guard `message.timestamp ? ... : ''`. Also changed `<span>` to semantic `<time>` element with `dateTime` attribute for accessibility and machine readability.

### BUG-3: Image Preview Modal Missing Keyboard Dismissal (FIXED)

**Severity**: Medium (Accessibility)
**Line**: 10-47 (original 10-35)

The `ImagePreviewModal` had no Escape key handler, no `role="dialog"`, no `aria-modal`, and no `aria-label`. Users relying on keyboard navigation could not dismiss the modal without clicking. Screen readers could not identify the modal's purpose.

**Fix**: Added `useEffect` with `keydown` listener for Escape. Added `role="dialog"`, `aria-modal="true"`, and `aria-label` to the overlay. Added `aria-label="Close image preview"` to the close button.

### BUG-4: Image Thumbnails Not Keyboard-Accessible (FIXED)

**Severity**: Low (Accessibility)
**Line**: 93-101 (original 82-84)

Image thumbnail `<div>` elements had `onClick` handlers but no `role`, `tabIndex`, or `onKeyDown`, making them invisible to keyboard-only users and screen readers.

**Fix**: Added `role="button"`, `tabIndex={0}`, `aria-label`, and `onKeyDown` handler (Enter/Space) to each image thumbnail wrapper. Added nullish coalescing fallback on `img.filename` for the alt text.

### BUG-5: Dead Props `showEdit` and `onEdit` in Interface (FIXED)

**Severity**: Low (Code Quality)
**Line**: 49-54 (original 37-44)

`showEdit` and `onEdit` were declared in `ChatMessageBubbleProps` but never destructured in the component function and never passed from any call site. Dead interface members create false expectations for consumers.

**Fix**: Removed `showEdit` and `onEdit` from the interface.

---

## Observations (Not Fixed -- Require Design Decision)

### OBS-1: `showRetry` Passed Without `onRetry` at Call Sites

**Severity**: Low (Inert Code)
**Files**: `App.tsx:493`, `ListeningView.tsx:438`

Both call sites set `showRetry={msg.role === 'assistant' && i === chatMessages.length - 1}` but never provide an `onRetry` callback. The component correctly guards with `showRetry && onRetry` so the Retry button never renders. This is harmless but misleading -- either wire up the handler or stop passing `showRetry`.

### OBS-2: Markdown Renderer Uses `dangerouslySetInnerHTML` with Custom Parser

**Severity**: Informational (XSS surface)
**Files**: `ChatMessageBubble.tsx:162`, `markdown.ts`

The custom markdown renderer in `markdown.ts` uses `escapeHtml()` on all line content before building HTML. The escape function covers `& < > "` (4 chars). Single quotes are not escaped, but no generated HTML uses single-quoted attribute values, so this is safe as-is. The `MdTheme` values interpolated into style strings come from hardcoded objects, not user input.

**Risk**: If `MdTheme` is ever extended to accept user-supplied theme values (e.g., custom colors from settings), the style attribute interpolation in `inlineFormatThemed` would become an injection vector. Recommend keeping theme values hardcoded or sanitizing them if user-configurable.

### OBS-3: Token Count Estimate is Rough

**Severity**: Cosmetic
**Line**: 143

`Math.round(message.thinking.length / 4)` uses chars/4 as a token estimate. Actual tokenization varies (BPE averages ~3.5-4 chars/token for English). Not a bug, but the label says "tokens" which may mislead users expecting precise counts. Consider labeling it "~N tokens" or "N chars".

---

## XSS Analysis

| Vector | Status | Detail |
|--------|--------|--------|
| Markdown content via `dangerouslySetInnerHTML` | SAFE | `escapeHtml()` runs on all content before HTML construction |
| Inline code (backticks) | SAFE | Content is pre-escaped; `$1` captures escaped text |
| Image `src` (base64 data URI) | SAFE | Constructed from `data:${mediaType};base64,${base64}` -- no script execution vector in data URIs |
| Image `alt` / `aria-label` | SAFE | Goes into attribute values, pre-escaped by React's JSX attribute handling |
| Theme interpolation in styles | SAFE (conditional) | Hardcoded theme objects only; would be vulnerable if user-supplied |
| `message.thinking` rendered as text children | SAFE | React auto-escapes text children |

---

## HTML Validity

| Concern | Status |
|---------|--------|
| Invalid nesting (`<p>` inside `<div>`, etc.) | OK -- no block elements nested inside `<p>` tags |
| Fragment wrapping (`<>...</>`) | OK -- single root fragment, valid React pattern |
| `<time>` element usage | OK -- semantic, with proper `dateTime` attribute |
| `<button>` inside `<div>` | OK -- valid HTML5 |
| `<div>` with `role="button"` | OK -- ARIA spec compliant with tabIndex and keyboard handler |

---

## Dependencies

| Import | Used | Notes |
|--------|------|-------|
| `React` | Yes | `memo`, `useState`, `useCallback`, `useMemo`, `useEffect` |
| `ChatMessage` (type) | Yes | Core message type from shared/types |
| `renderMarkdown` | Yes | Custom markdown-to-HTML renderer |

No unused imports. No missing imports.
