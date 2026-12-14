import type { Run } from './model';

/** Small safe markup vocabulary; arbitrary HTML never enters exports. */
export function richRuns(text: string): Run[] {
  const tokens = text.split(/(\*\*|__|\[size=(?:[8-9]|[1-3][0-9]|40)\]|\[\/size\])/g);
  let bold = false, italic = false;
  let size: number | undefined;
  const runs: Run[] = [];
  for (const token of tokens) {
    if (token === '**') bold = !bold;
    else if (token === '__') italic = !italic;
    else if (token === '[/size]') size = undefined;
    else if (token.startsWith('[size=')) size = Number(token.slice(6, -1));
    else if (token) runs.push({ text: token, bold, italic, size });
  }
  return runs;
}
export const plainRichText = (text: string) => richRuns(text).map((r) => r.text).join('');
export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function richHtml(text: string): string {
  return text.split(/\n\s*\n/).map((p) => `<p>${richRuns(p).map((r) => `<span style="${r.bold ? 'font-weight:bold;' : ''}${r.italic ? 'font-style:italic;' : ''}${r.size ? `font-size:${r.size}pt;` : ''}">${escapeHtml(r.text).replace(/\n/g, '<br>')}</span>`).join('') || '<br>'}</p>`).join('');
}
