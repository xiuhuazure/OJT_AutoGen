/**
 * DOCX renderer: semantic model → editable Word document with real tables,
 * heading hierarchy, repeated table headers, numbered figures, signature
 * lines and a "Page X of Y" footer.
 */
import {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun, LevelFormat, LineRuleType, Packer, PageNumber, TableOfContents,
  PageOrientation, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType,
  type IParagraphOptions, type ParagraphChild,
} from 'docx';
import { cellContent, PAPER_SIZES_PT, type AcademicDocument, type Block, type Cell, type Inline } from '../model';
import { fitImage, imageSize } from './image';

const TWIP_PER_PT = 20;
const TWIP_PER_IN = 1440;

function hex(c: string): string {
  return c.replace('#', '').toUpperCase();
}

export async function renderDocx(doc: AcademicDocument): Promise<Uint8Array> {
  const f = doc.format;
  const font = f.bodyFont;
  const size = f.bodySize * 2; // half-points
  const accent = hex(f.accent || '#26365C');
  const [pw, ph] = PAPER_SIZES_PT[f.paper];
  const pageW = (doc.landscape ? ph : pw) * TWIP_PER_PT;
  const pageH = (doc.landscape ? pw : ph) * TWIP_PER_PT;
  const margin = Math.round(f.marginInches * TWIP_PER_IN);
  const contentTwips = pageW - margin * 2;
  const contentPt = contentTwips / TWIP_PER_PT;
  const line = Math.round(240 * f.lineSpacing);
  const spacing = { line, lineRule: LineRuleType.AUTO, after: 120 };

  const runs = (i: Inline, base: { bold?: boolean; italics?: boolean; size?: number; color?: string } = {}): ParagraphChild[] =>
    typeof i === 'string'
      ? [new TextRun({ text: i, font, size: base.size ?? size, bold: base.bold, italics: base.italics, color: base.color })]
      : i.map((r) => new TextRun({ text: r.text, font, size: r.size ? r.size * 2 : base.size ?? size, bold: r.bold ?? base.bold, italics: r.italic ?? base.italics, underline: r.underline ? {} : undefined }));

  const thin = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
  const borders = { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin };
  const align = (a?: string) =>
    a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : a === 'justify' ? AlignmentType.JUSTIFIED : AlignmentType.LEFT;

  const children: Array<Paragraph | Table | TableOfContents> = [];
  const hasToc = doc.blocks.some((b) => b.t === 'toc');
  const para = (o: IParagraphOptions) => children.push(new Paragraph(o));

  for (const b of doc.blocks) renderBlock(b);

  function renderBlock(b: Block): void {
    switch (b.t) {
      case 'title':
        para({ alignment: AlignmentType.CENTER, spacing: { after: b.subtitle ? 40 : 200 }, children: runs(b.text, { bold: true, size: size + 8, color: accent }) });
        if (b.subtitle) para({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: runs(b.subtitle, { bold: true }) });
        break;
      case 'heading':
        para({
          // only headings meant for the table of contents use Word heading styles 1-2
          heading: hasToc && !b.toc ? undefined : b.level === 1 ? HeadingLevel.HEADING_1 : b.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
          keepNext: true,
          keepLines: true,
          pageBreakBefore: b.pageBreakBefore,
          spacing: { before: b.level === 1 ? 240 : 180, after: 100 },
          children: runs(b.text, { bold: true, size: b.level === 1 ? size + 2 : size, color: b.level === 3 ? undefined : accent }),
        });
        break;
      case 'para':
        para({
          keepLines: true,
          alignment: align(b.align ?? (f.justify ? 'justify' : 'left')),
          indent: b.indent && f.firstLineIndent ? { firstLine: 720 } : undefined,
          spacing: { ...spacing, after: b.spaceAfter != null ? b.spaceAfter * TWIP_PER_PT : 120 },
          children: runs(b.content, { size: b.size ? b.size * 2 : size, italics: b.italic }),
        });
        break;
      case 'field': {
        para({ keepNext: true, spacing: { before: 120, after: 40 }, children: runs(b.label, { bold: true }) });
        const ps = b.paragraphs.filter((p) => p.trim());
        if (!ps.length) ps.push(b.emptyText ?? 'N/A');
        ps.forEach((p, i) =>
          para({ alignment: align(f.justify ? 'justify' : 'left'), keepNext: i === 0 && ps.length > 1 ? false : undefined, spacing: { ...spacing, line: Math.round(240 * f.journalLineSpacing) }, children: runs(p) }),
        );
        break;
      }
      case 'list':
        b.items.forEach((it) =>
          para({
            numbering: { reference: b.ordered ? 'ordered' : 'bullets', level: 0, instance: b.ordered ? children.length : undefined },
            spacing: { ...spacing, after: 60 },
            alignment: AlignmentType.LEFT,
            children: runs(it),
          }),
        );
        break;
      case 'table': {
        const total = b.columns.reduce((s, c) => s + c.width, 0);
        const widths = b.columns.map((c) => Math.floor((c.width / total) * contentTwips));
        const fs = (b.size ?? (b.keyValue ? f.bodySize : Math.max(9, f.bodySize - 2))) * 2;
        const mkCell = (c: Cell, col: number, isHeader: boolean) => {
          const obj = typeof c === 'string' || Array.isArray(c) ? null : c;
          return new TableCell({
            width: { size: widths[col], type: WidthType.DXA },
            columnSpan: obj?.colSpan,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            shading: isHeader || obj?.shade ? { type: ShadingType.CLEAR, color: 'auto', fill: isHeader ? 'E8ECF4' : 'F4F5F7' } : undefined,
            children: inlineParas(cellContent(c), { bold: isHeader || obj?.bold, size: fs }, isHeader ? 'center' : obj?.align ?? b.columns[col]?.align),
          });
        };
        const rows: TableRow[] = [];
        if (b.header !== false) {
          rows.push(new TableRow({ tableHeader: true, cantSplit: true, children: b.columns.map((c, i) => mkCell(c.header, i, true)) }));
        }
        for (const r of b.rows) rows.push(new TableRow({ cantSplit: true, children: r.map((c, i) => mkCell(c, i, false)) }));
        children.push(new Table({ rows, borders, layout: TableLayoutType.FIXED, width: { size: contentTwips, type: WidthType.DXA }, columnWidths: widths }));
        para({ spacing: { after: 120 }, children: [] });
        break;
      }
      case 'figure': {
        const info = imageSize(b.bytes);
        const maxW = Math.min(b.widthIn * 72, contentPt);
        const dim = fitImage(b.bytes, maxW, 220);
        if (info) {
          para({
            alignment: AlignmentType.CENTER,
            keepNext: true,
            spacing: { before: 120, after: 60 },
            children: [new ImageRun({ type: info.type, data: b.bytes, transformation: { width: Math.round(dim.width * (96 / 72)), height: Math.round(dim.height * (96 / 72)) } })],
          });
        }
        para({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          spacing: { after: 80 },
          children: [new TextRun({ text: `Figure ${b.number}. `, bold: true, font, size: size - 2 }), new TextRun({ text: b.caption, italics: true, font, size: size - 2 })],
        });
        if (b.narration) para({ alignment: align(f.justify ? 'justify' : 'left'), spacing, children: runs(b.narration) });
        break;
      }
      case 'signatures': {
        const n = b.blocks.length;
        const w = Math.floor(contentTwips / n);
        const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
        const cells = b.blocks.map(
          (s) =>
            new TableCell({
              width: { size: w, type: WidthType.DXA },
              borders: { top: none, bottom: none, left: none, right: none },
              margins: { right: 300 },
              children: [
                new Paragraph({ keepNext: true, spacing: { after: 480 }, children: runs(s.heading, { bold: true }) }),
                new Paragraph({ keepNext: true, border: { top: { style: BorderStyle.SINGLE, size: 6, color: '000000', space: 2 } }, children: runs(s.name, { bold: true }) }),
                new Paragraph({ keepNext: true, children: runs(s.role) }),
                ...(s.extra ?? []).map((e) => new Paragraph({ keepNext: true, children: runs(e) })),
                new Paragraph({ spacing: { before: 200 }, children: runs('Date: ______________________') }),
              ],
            }),
        );
        para({ keepNext: true, spacing: { before: 240 }, children: [] });
        children.push(
          new Table({
            rows: [new TableRow({ cantSplit: true, children: cells })],
            borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
            width: { size: contentTwips, type: WidthType.DXA },
            columnWidths: b.blocks.map(() => w),
          }),
        );
        break;
      }
      case 'toc':
        para({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: runs(b.title, { bold: true, size: size + 2, color: accent }) });
        children.push(new TableOfContents(b.title, { hyperlink: true, headingStyleRange: '1-2' }));
        break;
      case 'pagebreak':
        para({ pageBreakBefore: true, children: [] });
        break;
      case 'spacer':
        para({ spacing: { after: (b.pt ?? 12) * TWIP_PER_PT }, children: [] });
        break;
    }
  }

  function inlineParas(i: Inline, base: { bold?: boolean; size?: number }, a?: string): Paragraph[] {
    const text = typeof i === 'string' ? i : null;
    if (text != null && text.includes('\n')) {
      return text.split('\n').map((l) => new Paragraph({ alignment: align(a), children: runs(l, base) }));
    }
    return [new Paragraph({ alignment: align(a), children: runs(i, base) })];
  }

  let headerChildren: Array<Paragraph | Table> = doc.headerLines.length
    ? [
        new Paragraph({
          alignment: AlignmentType.LEFT,
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: accent, space: 4 } },
          children: [
            ...(doc.logo && imageSize(doc.logo.bytes)
              ? [new ImageRun({ type: imageSize(doc.logo.bytes)!.type, data: doc.logo.bytes, transformation: { ...scaleLogo(doc.logo.bytes) } }), new TextRun({ text: '  ' })]
              : []),
            ...doc.headerLines.flatMap((l, i) => [
              ...(i ? [new TextRun({ break: 1 })] : []),
              new TextRun({ text: l, font, size: i === 0 ? 20 : 16, bold: i === 0, color: i === 0 ? accent : '555555' }),
            ]),
          ],
        }),
      ]
    : [];

  if (doc.headerLogos?.length) {
    const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    const logoRuns = (side: 'left' | 'right') => doc.headerLogos!.filter((l) => l.side === side && imageSize(l.bytes)).map((l) => {
      const d = fitImage(l.bytes, side === 'left' ? 50 : 42, 46);
      return new ImageRun({ type: imageSize(l.bytes)!.type, data: l.bytes, transformation: { width: Math.round(d.width * 96 / 72), height: Math.round(d.height * 96 / 72) } });
    });
    const widths = [1200, contentTwips - 3360, 2160];
    headerChildren = [new Table({
      width: { size: contentTwips, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED,
      borders: { top: none, bottom: thin, left: none, right: none, insideHorizontal: none, insideVertical: none },
      rows: [new TableRow({ children: [
        new TableCell({ width: { size: widths[0], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ children: logoRuns('left') })] }),
        new TableCell({ width: { size: widths[1], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, children: doc.headerLines.map((l, i) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 30 }, children: runs(l, { bold: i === 0, size: i === 0 ? 18 : 16 }) })) }),
        new TableCell({ width: { size: widths[2], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: logoRuns('right') })] }),
      ] })],
    })];
  }

  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'AAAAAA', space: 4 } },
        children: [
          new TextRun({ text: `${doc.footerTitle}   |   Page `, font, size: 18, color: '444444' }),
          new TextRun({ children: [PageNumber.CURRENT], font, size: 18, color: '444444' }),
          new TextRun({ text: ' of ', font, size: 18, color: '444444' }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], font, size: 18, color: '444444' }),
        ],
      }),
    ],
  });

  const d = new Document({
    title: doc.meta.title,
    // Word fills in the table of contents (with page numbers) when the file is opened
    features: hasToc ? { updateFields: true } : undefined,
    subject: doc.meta.subject,
    creator: doc.meta.author ?? 'OJT AutoGen',
    styles: {
      default: { document: { run: { font, size }, paragraph: { spacing } } },
    },
    numbering: {
      config: [
        { reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
        { reference: 'ordered', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: pageW, height: pageH, orientation: doc.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
            margin: { top: doc.headerLogos?.length ? Math.max(margin, 1920) : margin, bottom: margin, left: margin, right: margin, header: 400, footer: 500 },
          },
        },
        headers: { default: new Header({ children: headerChildren }) },
        footers: { default: footer },
        children,
      },
    ],
  });
  // Packer.toBlob works in browsers and Node 18+; avoids the Node-only Buffer API.
  const blob = await Packer.toBlob(d);
  return new Uint8Array(await blob.arrayBuffer());
}

function scaleLogo(bytes: Uint8Array): { width: number; height: number } {
  const d = fitImage(bytes, 48, 48);
  return { width: Math.round(d.width), height: Math.round(d.height) };
}
