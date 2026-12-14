/**
 * Semantic academic document model. Every generated document (journal, DTR,
 * reports, narrative report, portfolio) is built as this model once and then
 * rendered to DOCX and PDF by independent renderers, so both formats contain
 * the same content and structure.
 */
import type { DocumentFormatSettings } from '@/types/domain';

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  size?: number;
}

export type Inline = string | Run[];

export interface TableColumn {
  header: string;
  /** relative width */
  width: number;
  align?: 'left' | 'center' | 'right';
}

export type Cell = Inline | { content: Inline; bold?: boolean; align?: 'left' | 'center' | 'right'; shade?: boolean; colSpan?: number };

export type Block =
  | { t: 'title'; text: string; subtitle?: string }
  /** `toc: true` lists the heading in the table of contents */
  | { t: 'heading'; level: 1 | 2 | 3; text: string; pageBreakBefore?: boolean; toc?: boolean }
  /** automatic table of contents (Word TOC field / PDF with page numbers) built from headings marked `toc` */
  | { t: 'toc'; title: string }
  | { t: 'para'; content: Inline; indent?: boolean; align?: 'justify' | 'left' | 'center' | 'right'; size?: number; italic?: boolean; spaceAfter?: number }
  /** a bold field label followed by paragraph(s) of body text (used by the journal's six daily fields) */
  | { t: 'field'; label: string; paragraphs: string[]; emptyText?: string }
  | { t: 'list'; ordered: boolean; items: Inline[] }
  | { t: 'table'; columns: TableColumn[]; rows: Cell[][]; header?: boolean; size?: number; keyValue?: boolean }
  | { t: 'figure'; number: number; bytes: Uint8Array; mime: string; widthIn: number; caption: string; narration?: string; source?: string }
  | { t: 'signatures'; blocks: Array<{ heading: string; name: string; role: string; extra?: string[] }> }
  | { t: 'pagebreak' }
  | { t: 'spacer'; pt?: number };

export interface AcademicDocument {
  /** shown in the footer with "Page X of Y" */
  footerTitle: string;
  /** text-only institutional header lines (never a fabricated logo) */
  headerLines: string[];
  logo?: { bytes: Uint8Array; mime: string } | null;
  headerLogos?: Array<{ bytes: Uint8Array; mime: string; side: 'left' | 'right'; name: string }>;
  fontFiles?: Partial<Record<'normal' | 'bold' | 'italics' | 'bolditalics', Uint8Array>>;
  format: DocumentFormatSettings;
  landscape?: boolean;
  blocks: Block[];
  meta: { title: string; subject?: string; author?: string };
}

export function inlineText(i: Inline): string {
  return typeof i === 'string' ? i : i.map((r) => r.text).join('');
}

export function cellContent(c: Cell): Inline {
  return typeof c === 'string' || Array.isArray(c) ? c : c.content;
}

/** Key/value student-information table (bordered, bold labels). */
export function infoTable(rows: Array<[string, string]>, headers: [string, string] = ['Particular', 'Details']): Block {
  return {
    t: 'table',
    keyValue: true,
    header: true,
    columns: [
      { header: headers[0], width: 35 },
      { header: headers[1], width: 65 },
    ],
    rows: rows.map(([k, v]) => [{ content: k, bold: true }, v || '—']),
  };
}

export const PAPER_SIZES_PT: Record<DocumentFormatSettings['paper'], [number, number]> = {
  A4: [595.28, 841.89],
  LETTER: [612, 792],
  LEGAL: [612, 1008],
};
