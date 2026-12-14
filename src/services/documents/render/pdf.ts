/**
 * PDF renderer: semantic model → pdfmake document definition → PDF bytes.
 * Uses the PDF standard fonts (Times / Helvetica) so no font files are bundled;
 * text is normalized to the WinAnsi character set those fonts support.
 */
import { cellContent, PAPER_SIZES_PT, type AcademicDocument, type Block, type Cell, type Inline } from '../model';
import { dataUrl, fitImage, imageSize } from './image';

/** Turns a pdfmake document definition into PDF bytes (browser or Node implementation). */
export type PdfEngine = (docDefinition: Record<string, unknown>) => Promise<Uint8Array>;

let engine: PdfEngine | null = null;
export function setPdfEngine(e: PdfEngine): void {
  engine = e;
}

/** Browser engine (Vite/Tauri webview): pdfmake build + standard font metrics. */
export async function browserPdfEngine(): Promise<PdfEngine> {
  const mod: any = await import('pdfmake/build/pdfmake');
  const pdfMake = mod.default ?? mod;
  const times: any = await import('pdfmake/build/standard-fonts/Times');
  const helv: any = await import('pdfmake/build/standard-fonts/Helvetica');
  pdfMake.addFontContainer(times.default ?? times);
  pdfMake.addFontContainer(helv.default ?? helv);
  return async (dd) => {
    registerDocumentFonts(pdfMake, dd);
    const buf = await pdfMake.createPdf(dd).getBuffer();
    return buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  };
}

export function registerDocumentFonts(pdfMake: any, definition: Record<string, unknown>): void {
  const files = definition.__fontFiles as Record<string, string> | undefined;
  if (!files) return;
  if (pdfMake.addVirtualFileSystem) pdfMake.addVirtualFileSystem(files);
  else for (const [name, bytes] of Object.entries(files)) pdfMake.sharedVirtualfs.writeFileSync(name, bytes, 'base64');
  pdfMake.addFonts({ Tahoma: { normal: 'Tahoma-normal.ttf', bold: 'Tahoma-bold.ttf', italics: 'Tahoma-italics.ttf', bolditalics: 'Tahoma-bolditalics.ttf' } });
}

async function getEngine(): Promise<PdfEngine> {
  if (!engine) engine = await browserPdfEngine();
  return engine;
}

const WINANSI_MAP: Record<string, string> = { '‐': '-', '‑': '-', '−': '-', '→': '->', '←': '<-', '✓': 'v', '✔': 'v', ' ': ' ', ' ': ' ', ' ': ' ' };
const WINANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'.split(''));

/** Normalize text to characters available in the standard PDF fonts. */
export function winAnsi(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFC')) {
    const code = ch.codePointAt(0)!;
    if (code === 10 || (code >= 32 && code <= 126) || (code >= 160 && code <= 255) || WINANSI_EXTRA.has(ch)) out += ch;
    else if (WINANSI_MAP[ch]) out += WINANSI_MAP[ch];
    else {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      out += /^[\x20-\x7e]+$/.test(base) ? base : '?';
    }
  }
  return out;
}

export function buildPdfDefinition(doc: AcademicDocument): Record<string, unknown> {
  const f = doc.format;
  const tahomaReady = ['normal', 'bold', 'italics', 'bolditalics'].every((style) => doc.fontFiles?.[style as keyof typeof doc.fontFiles]?.length);
  const font = f.bodyFont === 'Tahoma' && tahomaReady ? 'Tahoma' : f.bodyFont === 'Times New Roman' ? 'Times' : 'Helvetica';
  const accent = f.accent || '#26365C';
  const [pw, ph] = PAPER_SIZES_PT[f.paper];
  const pageW = doc.landscape ? ph : pw;
  const m = f.marginInches * 72;
  const contentW = pageW - 2 * m;
  const lh = Math.max(1, f.lineSpacing * 0.95);
  const jlh = Math.max(1, f.journalLineSpacing * 0.95);
  const align = (a?: string) => a ?? (f.justify ? 'justify' : 'left');

  const text = (i: Inline): any => (typeof i === 'string' ? winAnsi(i) : i.map((r) => ({ text: winAnsi(r.text), bold: r.bold, italics: r.italic, fontSize: r.size, decoration: r.underline ? 'underline' : undefined })));

  const content: any[] = [];
  for (const b of doc.blocks) content.push(...block(b));

  function block(b: Block): any[] {
    switch (b.t) {
      case 'title':
        return [
          { text: winAnsi(b.text), fontSize: f.bodySize + 4, bold: true, color: accent, alignment: 'center', margin: [0, 0, 0, b.subtitle ? 2 : 12] },
          ...(b.subtitle ? [{ text: winAnsi(b.subtitle), bold: true, alignment: 'center', margin: [0, 0, 0, 14] }] : []),
        ];
      case 'heading':
        return [
          {
            text: winAnsi(b.text),
            bold: true,
            fontSize: b.level === 1 ? f.bodySize + 1 : f.bodySize,
            color: b.level === 3 ? '#000000' : accent,
            margin: [0, b.level === 1 ? 12 : 9, 0, 5],
            headlineLevel: 1,
            pageBreak: b.pageBreakBefore ? 'before' : undefined,
            ...(b.toc ? { tocItem: true, tocMargin: [b.level === 1 ? 0 : 18, 2, 0, 2], tocStyle: { bold: b.level === 1, color: '#111111' } } : {}),
          },
        ];
      case 'para':
        return [
          {
            text: text(b.content),
            alignment: align(b.align),
            fontSize: b.size ?? f.bodySize,
            italics: b.italic,
            lineHeight: lh,
            unbreakable: (typeof b.content === 'string' ? b.content.length : b.content.reduce((sum, r) => sum + r.text.length, 0)) < 1800,
            leadingIndent: b.indent && f.firstLineIndent ? 36 : 0,
            margin: [0, 0, 0, b.spaceAfter ?? 6],
          },
        ];
      case 'field': {
        const ps = b.paragraphs.filter((p) => p.trim());
        if (!ps.length) ps.push(b.emptyText ?? 'N/A');
        return [
          {
            stack: [
              { text: winAnsi(b.label), bold: true, margin: [0, 6, 0, 2] },
              { text: winAnsi(ps[0]), alignment: align(), lineHeight: jlh, margin: [0, 0, 0, 4] },
            ],
            unbreakable: ps[0].length < 900,
          },
          ...ps.slice(1).map((p) => ({ text: winAnsi(p), alignment: align(), lineHeight: jlh, margin: [0, 0, 0, 4] })),
        ];
      }
      case 'list':
        return [{ [b.ordered ? 'ol' : 'ul']: b.items.map((i) => ({ text: text(i), lineHeight: lh, margin: [0, 0, 0, 2] })), margin: [12, 0, 0, 8] }];
      case 'table': {
        const total = b.columns.reduce((s, c) => s + c.width, 0);
        const fs = b.size ?? (b.keyValue ? f.bodySize : Math.max(9, f.bodySize - 2));
        const cell = (c: Cell, col: number, header: boolean): any => {
          const obj = typeof c === 'string' || Array.isArray(c) ? null : c;
          return {
            text: text(cellContent(c)),
            bold: header || obj?.bold,
            fontSize: fs,
            alignment: header ? 'center' : obj?.align ?? b.columns[col]?.align ?? 'left',
            fillColor: header ? '#E8ECF4' : obj?.shade ? '#F4F5F7' : undefined,
            colSpan: obj?.colSpan,
          };
        };
        const body: any[][] = [];
        if (b.header !== false) body.push(b.columns.map((c, i) => cell(c.header, i, true)));
        for (const r of b.rows) {
          const row = r.map((c, i) => cell(c, i, false));
          const span = r.reduce((s: number, c) => s + ((typeof c === 'object' && !Array.isArray(c) && c.colSpan) || 1), 0);
          for (let k = span; k < b.columns.length; k++) row.push({});
          // pdfmake needs placeholder cells after a colSpan
          const out: any[] = [];
          row.forEach((c) => {
            out.push(c);
            for (let k = 1; k < (c.colSpan ?? 1); k++) out.push({});
          });
          body.push(out.slice(0, b.columns.length));
        }
        return [
          {
            table: { headerRows: b.header !== false ? 1 : 0, dontBreakRows: true, widths: b.columns.map((c) => (c.width / total) * contentW - 8.5), body },
            layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => '#000000', vLineColor: () => '#000000', paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 5, paddingRight: () => 5 },
            margin: [0, 2, 0, 10],
          },
        ];
      }
      case 'figure': {
        const ok = imageSize(b.bytes);
        const dim = fitImage(b.bytes, Math.min(b.widthIn * 72, contentW), 220);
        return [
          {
            stack: [
              ...(ok ? [{ image: dataUrl(b.bytes, b.mime === 'image/jpg' ? 'image/jpeg' : b.mime), width: dim.width, height: dim.height, alignment: 'center', margin: [0, 6, 0, 4] }] : []),
              { text: [{ text: `Figure ${b.number}. `, bold: true }, { text: winAnsi(b.caption), italics: true }], fontSize: f.bodySize - 1, alignment: 'center', margin: [0, 0, 0, 4] },
            ],
            unbreakable: true,
          },
          ...(b.narration ? [{ text: winAnsi(b.narration), alignment: align(), lineHeight: lh, margin: [0, 0, 0, 8] }] : []),
        ];
      }
      case 'signatures':
        return [
          {
            columns: b.blocks.map((s) => ({
              width: '*',
              stack: [
                { text: winAnsi(s.heading), bold: true, margin: [0, 0, 0, 30] },
                { canvas: [{ type: 'line', x1: 0, y1: 0, x2: Math.min(200, contentW / b.blocks.length - 20), y2: 0, lineWidth: 0.7 }] },
                { text: winAnsi(s.name), bold: true, margin: [0, 2, 0, 0] },
                { text: winAnsi(s.role) },
                ...(s.extra ?? []).map((e) => ({ text: winAnsi(e) })),
                { text: 'Date: ______________________', margin: [0, 12, 0, 0] },
              ],
            })),
            columnGap: 20,
            unbreakable: true,
            margin: [0, 18, 0, 6],
          },
        ];
      case 'toc':
        return [{ toc: { title: { text: winAnsi(b.title), bold: true, fontSize: f.bodySize + 2, color: accent, alignment: 'center', margin: [0, 0, 0, 14] }, numberStyle: { bold: false } } }];
      case 'pagebreak':
        return [{ text: '', pageBreak: 'after' }];
      case 'spacer':
        return [{ text: '', margin: [0, 0, 0, b.pt ?? 12] }];
    }
  }

  const header = doc.headerLines.length
    ? () => ({
        margin: [m, 24, m, 0],
        stack: [
          {
            columns: [
              ...(doc.logo && imageSize(doc.logo.bytes) ? [{ image: dataUrl(doc.logo.bytes, doc.logo.mime), fit: [36, 36], width: 42 }] : []),
              ...(doc.headerLogos?.filter((l) => l.side === 'left' && imageSize(l.bytes)).map((l) => ({ image: dataUrl(l.bytes, l.mime), fit: [50, 46], width: 58 })) ?? []),
              {
                width: '*',
                stack: doc.headerLines.map((l, i) => ({ text: winAnsi(l), fontSize: i === 0 ? 10 : 8, bold: i === 0, color: i === 0 ? accent : '#555555' })),
                alignment: doc.headerLogos?.length ? 'center' : 'left',
              },
              ...(doc.headerLogos?.length ? [{ width: 100, columns: doc.headerLogos.filter((l) => l.side === 'right' && imageSize(l.bytes)).map((l) => ({ image: dataUrl(l.bytes, l.mime), fit: [42, 46], width: 48, alignment: 'right' })) }] : []),
            ],
          },
          { canvas: [{ type: 'line', x1: 0, y1: 4, x2: contentW, y2: 4, lineWidth: 0.8, lineColor: accent }] },
        ],
      })
    : undefined;

  return {
    pageSize: { width: pw, height: ph },
    pageOrientation: doc.landscape ? 'landscape' : 'portrait',
    pageMargins: [m, Math.max(m, doc.headerLogos?.length ? 96 : doc.headerLines.length ? 72 : m), m, m],
    ...(font === 'Tahoma' ? { __fontFiles: Object.fromEntries(Object.entries(doc.fontFiles!).map(([style, bytes]) => [`Tahoma-${style}.ttf`, dataUrl(bytes!, 'font/ttf').split(',')[1]])) } : {}),
    info: { title: winAnsi(doc.meta.title), subject: winAnsi(doc.meta.subject ?? ''), author: winAnsi(doc.meta.author ?? ''), creator: 'OJT AutoGen' },
    defaultStyle: { font, fontSize: f.bodySize, color: '#111111' },
    header,
    footer: (current: number, count: number) => ({
      margin: [m, 14, m, 0],
      stack: [
        { canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentW, y2: 0, lineWidth: 0.5, lineColor: '#AAAAAA' }] },
        { text: `${winAnsi(doc.footerTitle)}   |   Page ${current} of ${count}`, fontSize: 9, color: '#444444', alignment: 'center', margin: [0, 4, 0, 0] },
      ],
    }),
    // keep headings with the following block (avoid orphaned headings)
    pageBreakBefore: (node: any, q: { getFollowingNodesOnPage: () => any[] }) => node.headlineLevel === 1 && q.getFollowingNodesOnPage().length === 0,
    content,
  };
}

export async function renderPdf(doc: AcademicDocument): Promise<Uint8Array> {
  return (await getEngine())(buildPdfDefinition(doc));
}
