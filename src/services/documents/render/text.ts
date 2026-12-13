import { cellContent, inlineText, type AcademicDocument } from '../model';

/** Portable text retains the document's reading order without layout markup. */
export function renderText(doc: AcademicDocument): string {
  return [...doc.headerLines, '', ...doc.blocks.map((b) => {
    switch (b.t) {
      case 'title': return [b.text, b.subtitle].filter(Boolean).join('\n');
      case 'heading': return b.text;
      case 'para': return inlineText(b.content);
      case 'field': return `${b.label}\n${b.paragraphs.join('\n') || b.emptyText || ''}`;
      case 'list': return b.items.map((i, n) => `${b.ordered ? `${n + 1}.` : '•'} ${inlineText(i)}`).join('\n');
      case 'table': return [...(b.header ? [b.columns.map((c) => c.header).join('\t')] : []), ...b.rows.map((r) => r.map((c) => inlineText(cellContent(c))).join('\t'))].join('\n');
      case 'figure': return `Figure ${b.number}. ${b.caption}${b.narration ? `\n${b.narration}` : ''}`;
      case 'signatures': return b.blocks.map((s) => [s.heading, s.name, s.role, ...(s.extra ?? [])].join('\n')).join('\n\n');
      case 'toc': return b.title;
      default: return '';
    }
  })].join('\n\n');
}

/** Standalone readable HTML, including the photographs. */
export function renderHtml(doc: AcademicDocument): string {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pictures = doc.blocks.filter((b) => b.t === 'figure').map((b) => {
    let binary = '';
    for (const byte of b.bytes) binary += String.fromCharCode(byte);
    return `<figure><img src="data:${escape(b.mime)};base64,${btoa(binary)}" alt="${escape(b.caption)}"><figcaption>Figure ${b.number}. ${escape(b.caption)}</figcaption></figure>`;
  }).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(doc.meta.title)}</title><style>body{max-width:800px;margin:40px auto;padding:24px;font:16px/1.7 system-ui;color:#172744}pre{white-space:pre-wrap;font:inherit}img{max-width:100%;height:auto}figcaption{color:#526174}</style><body><pre>${escape(renderText(doc))}</pre>${pictures}</body></html>`;
}
