import { cellContent, inlineText, type AcademicDocument } from '../model';
import { escapeHtml, richHtml } from '../richText';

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
  const escape = escapeHtml;
  const inline = (content: import('../model').Inline) => typeof content === 'string' ? escape(content) : content.map((r) => `<span style="${r.bold ? 'font-weight:bold;' : ''}${r.italic ? 'font-style:italic;' : ''}${r.size ? `font-size:${r.size}pt;` : ''}">${escape(r.text)}</span>`).join('');
  const img = (bytes: Uint8Array, mime: string, alt: string) => `<img src="data:${escape(mime)};base64,${btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))}" alt="${escape(alt)}">`;
  const content = doc.blocks.map((b) => {
    switch (b.t) {
      case 'title': return `<h1>${escape(b.text)}</h1>${b.subtitle ? `<p>${escape(b.subtitle)}</p>` : ''}`;
      case 'heading': return `<h${b.level + 1}>${escape(b.text)}</h${b.level + 1}>`;
      case 'para': return `<p>${inline(b.content)}</p>`;
      case 'field': return `<section><b>${escape(b.label)}</b>${richHtml(b.paragraphs.join('\n\n') || b.emptyText || '')}</section>`;
      case 'list': return `<${b.ordered ? 'ol' : 'ul'}>${b.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${b.ordered ? 'ol' : 'ul'}>`;
      case 'table': return `<table>${b.header ? `<tr>${b.columns.map((c) => `<th>${escape(c.header)}</th>`).join('')}</tr>` : ''}${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(cellContent(c))}</td>`).join('')}</tr>`).join('')}</table>`;
      case 'figure': return `<figure>${img(b.bytes, b.mime, b.caption)}<figcaption>Figure ${b.number}. ${escape(b.caption)}</figcaption></figure>${b.narration ? `<p>${escape(b.narration)}</p>` : ''}`;
      case 'signatures': return b.blocks.map((s) => `<p>${[s.heading, s.name, s.role, ...(s.extra ?? [])].map(escape).join('<br>')}</p>`).join('');
      default: return '';
    }
  }).join('') + '</td></tr></tbody></table>';
  const logos = (side: 'left' | 'right') => (doc.headerLogos ?? []).filter((l) => l.side === side).map((l) => img(l.bytes, l.mime, l.name)).join('');
  const header = `<style>.print-frame,.print-frame>thead>tr>td,.print-frame>tbody>tr>td{border:0;padding:0}.print-frame>thead>tr>td{font-weight:normal}.print-frame header{margin-bottom:18pt}@media print{@page{size:${doc.format.paper};margin:36pt 54pt 54pt}body{margin:0;padding:0;max-width:none}.print-frame>thead{display:table-header-group}.print-frame header{position:static;margin-bottom:18pt;padding-bottom:6pt}header img{max-height:44pt}h2,h3,h4{break-after:avoid}figure{margin:12pt 0}figure img{max-height:220pt}p{orphans:3;widows:3}}</style><table class="print-frame"><thead><tr><td><header><div>${logos('left')}</div><div>${doc.headerLines.map(escape).join('<br>')}</div><div>${logos('right')}</div></header></td></tr></thead><tbody><tr><td>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(doc.meta.title)}</title><style>body{max-width:800px;margin:40px auto;padding:24px;font:${doc.format.bodySize}pt/1.7 '${escape(doc.format.bodyFont)}',sans-serif;color:#172744}img{max-width:100%;height:auto}figure{text-align:center;break-inside:avoid}figure img{max-height:400px}figcaption{color:#526174}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:6px}header{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid #26365c;padding-bottom:12px;margin-bottom:24px;text-align:center;font-size:10pt}header img{max-height:60px;max-width:70px}p{text-align:justify}</style><body>${header}${content}</body></html>`;
}
