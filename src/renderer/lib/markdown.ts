/**
 * Shared markdown-to-HTML renderer for all Prism chat surfaces.
 * Supports headings, lists, inline formatting, horizontal rules,
 * and fenced code blocks with language labels.
 *
 * v2: Uses design-system CSS variables and classes.
 */

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineFormat(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '<code class="mono-text" style="background:var(--bg-tertiary);padding:0.125rem 0.25rem;border-radius:var(--radius-sm);font-size:0.75rem;">$1</code>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong style="color:var(--text-primary);font-weight:600;">$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/__(.+?)__/g, '<strong style="color:var(--text-primary);font-weight:600;">$1</strong>');
}

export function renderMarkdown(text: string): string {
  const lines = text.split('\n');
  const htmlLines: string[] = [];
  let inList = false;
  let listType: 'ul' | 'ol' | null = null;
  let inCodeBlock = false;
  let codeBlockLang = '';
  let codeBlockLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];

    // Fenced code block toggle
    const fenceMatch = raw.match(/^```(\w*)/);
    if (fenceMatch) {
      if (inCodeBlock) {
        const code = escapeHtml(codeBlockLines.join('\n'));
        const langLabel = codeBlockLang
          ? `<span style="position:absolute;top:0.375rem;right:0.5rem;font-size:0.5625rem;font-family:var(--font-mono);color:var(--text-tertiary);user-select:none;">${escapeHtml(codeBlockLang)}</span>`
          : '';
        htmlLines.push(
          `<div style="position:relative;margin:0.5rem 0;">${langLabel}<pre style="background:var(--bg-tertiary);border-radius:var(--radius-md);padding:0.75rem;overflow-x:auto;"><code style="font-size:0.75rem;font-family:var(--font-mono);line-height:1.6;white-space:pre;">${code}</code></pre></div>`,
        );
        inCodeBlock = false;
        codeBlockLines = [];
        codeBlockLang = '';
      } else {
        if (inList) {
          htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');
          inList = false;
          listType = null;
        }
        inCodeBlock = true;
        codeBlockLang = fenceMatch[1] || '';
      }
      continue;
    }
    if (inCodeBlock) {
      codeBlockLines.push(raw);
      continue;
    }

    let line = escapeHtml(raw);
    const isBullet = /^\s*[-*]\s+/.test(line);
    const isNumbered = /^\s*\d+[.)]\s+/.test(line);

    if (inList && !isBullet && !isNumbered) {
      htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');
      inList = false;
      listType = null;
    }

    if (/^###\s+(.+)/.test(line)) {
      const match = line.match(/^###\s+(.+)/);
      htmlLines.push(`<h4 style="font-size:0.75rem;font-weight:600;color:var(--text-primary);margin-top:0.75rem;margin-bottom:0.25rem;">${inlineFormat(match![1])}</h4>`);
      continue;
    }
    if (/^##?\s+(.+)/.test(line)) {
      const match = line.match(/^##?\s+(.+)/);
      htmlLines.push(`<h3 style="font-size:0.875rem;font-weight:600;color:var(--text-primary);margin-top:0.75rem;margin-bottom:0.375rem;">${inlineFormat(match![1])}</h3>`);
      continue;
    }
    if (isBullet) {
      const content = line.replace(/^\s*[-*]\s+/, '');
      if (!inList || listType !== 'ul') {
        if (inList) htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');
        htmlLines.push('<ul style="list-style:disc;padding-left:1rem;display:flex;flex-direction:column;gap:0.125rem;font-size:0.8125rem;color:var(--text-secondary);">');
        inList = true;
        listType = 'ul';
      }
      htmlLines.push(`<li>${inlineFormat(content)}</li>`);
      continue;
    }
    if (isNumbered) {
      const content = line.replace(/^\s*\d+[.)]\s+/, '');
      if (!inList || listType !== 'ol') {
        if (inList) htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');
        htmlLines.push('<ol style="list-style:decimal;padding-left:1rem;display:flex;flex-direction:column;gap:0.125rem;font-size:0.8125rem;color:var(--text-secondary);">');
        inList = true;
        listType = 'ol';
      }
      htmlLines.push(`<li>${inlineFormat(content)}</li>`);
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      htmlLines.push('<hr style="border:none;border-top:1px solid var(--border-subtle);margin:0.5rem 0;" />');
      continue;
    }
    if (line.trim() === '') {
      htmlLines.push('<div style="height:0.5rem;"></div>');
      continue;
    }
    htmlLines.push(`<p style="font-size:0.8125rem;color:var(--text-secondary);line-height:1.6;">${inlineFormat(line)}</p>`);
  }

  // Close any open structures
  if (inCodeBlock) {
    const code = escapeHtml(codeBlockLines.join('\n'));
    htmlLines.push(
      `<div style="position:relative;margin:0.5rem 0;"><pre style="background:var(--bg-tertiary);border-radius:var(--radius-md);padding:0.75rem;overflow-x:auto;"><code style="font-size:0.75rem;font-family:var(--font-mono);line-height:1.6;white-space:pre;">${code}</code></pre></div>`,
    );
  }
  if (inList) htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');

  return htmlLines.join('');
}
