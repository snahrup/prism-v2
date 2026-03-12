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

/**
 * Render markdown for dark-glass widget context (white text on transparent dark bg).
 * Same parsing logic, different color scheme.
 */
export function renderWidgetMarkdown(text: string): string {
  return renderMarkdownInternal(text, {
    textColor: 'rgba(255,255,255,0.85)',
    headingColor: 'rgba(255,255,255,0.95)',
    codeBackground: 'rgba(0,0,0,0.25)',
    codeBorder: 'rgba(255,255,255,0.08)',
    hrColor: 'rgba(255,255,255,0.1)',
    inlineCodeBg: 'rgba(255,255,255,0.1)',
    boldColor: 'rgba(255,255,255,0.95)',
    langColor: 'rgba(255,255,255,0.35)',
    fontSize: '13px',
    codeFontSize: '11px',
  });
}

export function renderMarkdown(text: string): string {
  return renderMarkdownInternal(text, {
    textColor: 'var(--text-secondary)',
    headingColor: 'var(--text-primary)',
    codeBackground: 'var(--bg-tertiary)',
    codeBorder: 'none',
    hrColor: 'var(--border-subtle)',
    inlineCodeBg: 'var(--bg-tertiary)',
    boldColor: 'var(--text-primary)',
    langColor: 'var(--text-tertiary)',
    fontSize: '0.8125rem',
    codeFontSize: '0.75rem',
  });
}

interface MdTheme {
  textColor: string;
  headingColor: string;
  codeBackground: string;
  codeBorder: string;
  hrColor: string;
  inlineCodeBg: string;
  boldColor: string;
  langColor: string;
  fontSize: string;
  codeFontSize: string;
}

function inlineFormatThemed(text: string, t: MdTheme): string {
  return text
    .replace(/`([^`]+)`/g, `<code style="background:${t.inlineCodeBg};padding:0.125rem 0.25rem;border-radius:3px;font-size:${t.codeFontSize};font-family:var(--font-mono);">$1</code>`)
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, `<strong style="color:${t.boldColor};font-weight:600;">$1</strong>`)
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/__(.+?)__/g, `<strong style="color:${t.boldColor};font-weight:600;">$1</strong>`);
}

function renderMarkdownInternal(text: string, t: MdTheme): string {
  const fmt = (s: string) => inlineFormatThemed(s, t);
  const lines = text.split('\n');
  const htmlLines: string[] = [];
  let inList = false;
  let listType: 'ul' | 'ol' | null = null;
  let inCodeBlock = false;
  let codeBlockLang = '';
  let codeBlockLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];

    const fenceMatch = raw.match(/^```(\w*)/);
    if (fenceMatch) {
      if (inCodeBlock) {
        const code = escapeHtml(codeBlockLines.join('\n'));
        const langLabel = codeBlockLang
          ? `<span style="position:absolute;top:0.375rem;right:0.5rem;font-size:0.5625rem;font-family:var(--font-mono);color:${t.langColor};user-select:none;">${escapeHtml(codeBlockLang)}</span>`
          : '';
        htmlLines.push(
          `<div style="position:relative;margin:0.5rem 0;">${langLabel}<pre style="background:${t.codeBackground};border-radius:6px;padding:0.75rem;overflow-x:auto;"><code style="font-size:${t.codeFontSize};font-family:var(--font-mono);line-height:1.6;white-space:pre;color:${t.textColor};">${code}</code></pre></div>`,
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
    if (inCodeBlock) { codeBlockLines.push(raw); continue; }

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
      htmlLines.push(`<h4 style="font-size:${t.codeFontSize};font-weight:600;color:${t.headingColor};margin-top:0.75rem;margin-bottom:0.25rem;">${fmt(match![1])}</h4>`);
      continue;
    }
    if (/^##?\s+(.+)/.test(line)) {
      const match = line.match(/^##?\s+(.+)/);
      htmlLines.push(`<h3 style="font-size:0.875rem;font-weight:600;color:${t.headingColor};margin-top:0.75rem;margin-bottom:0.375rem;">${fmt(match![1])}</h3>`);
      continue;
    }
    if (isBullet) {
      const content = line.replace(/^\s*[-*]\s+/, '');
      if (!inList || listType !== 'ul') {
        if (inList) htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');
        htmlLines.push(`<ul style="list-style:disc;padding-left:1rem;display:flex;flex-direction:column;gap:0.125rem;font-size:${t.fontSize};color:${t.textColor};">`);
        inList = true; listType = 'ul';
      }
      htmlLines.push(`<li>${fmt(content)}</li>`);
      continue;
    }
    if (isNumbered) {
      const content = line.replace(/^\s*\d+[.)]\s+/, '');
      if (!inList || listType !== 'ol') {
        if (inList) htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');
        htmlLines.push(`<ol style="list-style:decimal;padding-left:1rem;display:flex;flex-direction:column;gap:0.125rem;font-size:${t.fontSize};color:${t.textColor};">`);
        inList = true; listType = 'ol';
      }
      htmlLines.push(`<li>${fmt(content)}</li>`);
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      htmlLines.push(`<hr style="border:none;border-top:1px solid ${t.hrColor};margin:0.5rem 0;" />`);
      continue;
    }
    if (line.trim() === '') {
      htmlLines.push('<div style="height:0.375rem;"></div>');
      continue;
    }
    htmlLines.push(`<p style="font-size:${t.fontSize};color:${t.textColor};line-height:1.6;margin:0;">${fmt(line)}</p>`);
  }

  if (inCodeBlock) {
    const code = escapeHtml(codeBlockLines.join('\n'));
    htmlLines.push(
      `<div style="position:relative;margin:0.5rem 0;"><pre style="background:${t.codeBackground};border-radius:6px;padding:0.75rem;overflow-x:auto;"><code style="font-size:${t.codeFontSize};font-family:var(--font-mono);line-height:1.6;white-space:pre;color:${t.textColor};">${code}</code></pre></div>`,
    );
  }
  if (inList) htmlLines.push(listType === 'ol' ? '</ol>' : '</ul>');

  return htmlLines.join('');
}
