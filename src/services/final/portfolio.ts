/**
 * Practicum Portfolio (V4 §6.3). Only evidence the student selected AND
 * approved is compiled. A privacy/confidentiality review must be confirmed for
 * the exact current selection before anything is exported. Confidential items
 * and photos with unconfirmed permission are never included.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { DocumentExporter, type ExportResult } from '@/services/documents/exporter';
import type { AcademicDocument, Block } from '@/services/documents/model';
import { infoTable } from '@/services/documents/model';
import { headerLines, type DocContext } from '@/services/documents/builders/weekly';
import { imageSize } from '@/services/documents/render/image';
import { formatLong, formatRange } from '@/services/time/dates';
import { splitParagraphs } from '@/services/narrative/text';
import { fnv1a } from '@/services/weekly/weekData';
import type { EvidenceItem, WorkplaceEvent } from '@/types/domain';
import { loadSources } from './sources';

export const PORTFOLIO_TREE = [
  '01_Introduction',
  '02_Company_Profile',
  '03_Weekly_Training_Records',
  '04_Technical_Task_Evidence/Screenshots',
  '04_Technical_Task_Evidence/Code_Samples',
  '04_Technical_Task_Evidence/Project_Outputs',
  '04_Technical_Task_Evidence/Documentation',
  '05_Workplace_Evidence',
  '06_Certificates',
  '07_Supporting_Documents',
];

export interface PortfolioIssue {
  id: string;
  title: string;
  severity: 'blocker' | 'warning';
  message: string;
}

function technicalSubfolder(e: EvidenceItem): string {
  const c = e.category.toLowerCase();
  if (/code/.test(c)) return 'Code_Samples';
  if (/output|project|build|demo/.test(c)) return 'Project_Outputs';
  if (/doc/.test(c)) return 'Documentation';
  return 'Screenshots';
}

const safeName = (s: string) => s.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_').slice(0, 80);

export class PortfolioService {
  readonly exporter: DocumentExporter;
  constructor(private repo: Repo, private ws: WorkspaceService) {
    this.exporter = new DocumentExporter(repo, ws);
  }

  /** Evidence the student marked for the portfolio. */
  selection(): { evidence: EvidenceItem[]; events: WorkplaceEvent[] } {
    return {
      evidence: this.repo.evidence().filter((e) => e.portfolio_approved && !e.archived_at),
      events: this.repo.workplaceEvents().filter((e) => e.portfolio_include),
    };
  }

  select(evidenceId: string, include: boolean): void {
    const e = this.repo.evidenceItem(evidenceId);
    if (!e) throw new Error('Evidence not found.');
    if (include && e.confidentiality === 'confidential') throw new Error('Confidential evidence cannot be added to the portfolio.');
    this.repo.updateEvidence(evidenceId, { portfolio_approved: include });
    this.repo.audit('portfolio_selection', 'evidence', evidenceId, { include });
  }

  selectEvent(eventId: string, include: boolean): void {
    const ev = this.repo.workplaceEvent(eventId);
    if (!ev) throw new Error('Event not found.');
    if (include && ev.review_status !== 'confirmed') throw new Error('Confirm the workplace event narrative first.');
    this.repo.db.run('UPDATE workplace_events SET portfolio_include = ?, updated_at = ? WHERE id = ?', [include ? 1 : 0, nowIso(), eventId]);
  }

  /** Privacy, narration, and duplicate review for the current selection. */
  review(): PortfolioIssue[] {
    const { evidence, events } = this.selection();
    const issues: PortfolioIssue[] = [];
    const seen = new Map<string, string>();
    for (const e of evidence) {
      if (e.confidentiality === 'confidential') issues.push({ id: e.id, title: e.title, severity: 'blocker', message: 'Marked confidential: it will not be exported. Remove it from the portfolio.' });
      if (e.people_permission === 'not_confirmed') issues.push({ id: e.id, title: e.title, severity: 'blocker', message: 'Shows people without confirmed permission.' });
      if (!e.caption.trim()) issues.push({ id: e.id, title: e.title, severity: 'warning', message: 'No caption.' });
      if (!e.narration.trim()) issues.push({ id: e.id, title: e.title, severity: 'warning', message: 'No description explaining what the evidence shows.' });
      const sha = this.repo.file(e.file_id)?.sha256;
      if (sha && seen.has(sha)) issues.push({ id: e.id, title: e.title, severity: 'warning', message: `Same file as "${seen.get(sha)}" (duplicate).` });
      else if (sha) seen.set(sha, e.title);
    }
    for (const ev of events) {
      if (!ev.narrative.trim()) issues.push({ id: ev.id, title: ev.title, severity: 'blocker', message: 'Workplace event has no narrative description.' });
      if (ev.confidentiality === 'confidential') issues.push({ id: ev.id, title: ev.title, severity: 'blocker', message: 'Marked confidential.' });
    }
    return issues;
  }

  private selectionHash(): string {
    const { evidence, events } = this.selection();
    return fnv1a(JSON.stringify([evidence.map((e) => [e.id, e.updated_at]), events.map((e) => [e.id, e.updated_at])]));
  }

  confirmPrivacyReview(): void {
    if (this.review().some((i) => i.severity === 'blocker')) throw new Error('Resolve the blocking privacy items first.');
    this.repo.setSetting('portfolio_privacy_review', { at: nowIso(), hash: this.selectionHash() });
    this.repo.audit('portfolio_privacy_reviewed', 'portfolio', '');
  }

  privacyReviewCurrent(): boolean {
    const r = this.repo.getSetting<{ at: string; hash: string } | null>('portfolio_privacy_review', null);
    return !!r && r.hash === this.selectionHash();
  }

  private context(): DocContext {
    const profile = this.repo.profile();
    const placement = this.repo.placement();
    if (!profile || !placement) throw new Error('Complete the student profile and placement first.');
    const s = this.repo.schedules();
    return { profile, placement, schedule: s[s.length - 1] ?? null, format: this.repo.documentFormat() };
  }

  async build(): Promise<AcademicDocument> {
    const c = this.context();
    const { evidence, events } = this.selection();
    const src = loadSources(this.repo);
    const section = (k: string) => this.repo.db.get<{ content: string; status: string }>('SELECT content, status FROM narrative_sections WHERE section_key = ?', [k]);
    const blocks: Block[] = [
      { t: 'spacer', pt: 80 },
      { t: 'title', text: 'PRACTICUM PORTFOLIO', subtitle: c.placement.company_name },
      { t: 'para', content: c.profile.full_name, align: 'center' },
      { t: 'para', content: c.profile.degree_program, align: 'center' },
      { t: 'para', content: c.profile.institution, align: 'center' },
      { t: 'para', content: src.firstDay && src.lastDay ? formatRange(src.firstDay, src.lastDay) : '', align: 'center' },
      { t: 'pagebreak' },
      { t: 'toc', title: 'TABLE OF CONTENTS' },
      { t: 'heading', level: 1, text: '1. INTRODUCTION', pageBreakBefore: true, toc: true },
      infoTable([
        ['Student Trainee', c.profile.full_name],
        ['Host Company', c.placement.company_name],
        ['Position', c.placement.position_title],
        ['Training Supervisor', c.placement.supervisor_name],
        ['Approved Hours', `${src.approvedHours.toFixed(1)} of ${src.requiredHours.toFixed(1)}`],
      ]),
    ];
    const intro = section('1.1');
    blocks.push(...splitParagraphs(intro?.content || 'This portfolio compiles the evidence I selected from my On-the-Job Training. Each item is captioned and described in my own words and is traceable to my confirmed daily records.').map((p) => ({ t: 'para', content: p, indent: true }) as Block));
    const company = section('2.1');
    if (company?.status === 'approved' && company.content.trim()) {
      blocks.push({ t: 'heading', level: 1, text: '2. COMPANY PROFILE', toc: true });
      blocks.push(...splitParagraphs(company.content).map((p) => ({ t: 'para', content: p, indent: true }) as Block));
    }
    // selected weekly highlights (the student's reviewed weekly summaries)
    const weekly = this.repo.db.all<{ week_number: number; content: string; review_state: string }>(`SELECT week_number, content, review_state FROM weekly_reports WHERE doc_type = 'journal' ORDER BY week_number`);
    const highlights = weekly.map((w) => ({ week: w.week_number, summary: (JSON.parse(w.content) as { summary?: string }).summary ?? '' })).filter((w) => w.summary.trim());
    if (highlights.length) {
      blocks.push({ t: 'heading', level: 1, text: '3. WEEKLY TRAINING HIGHLIGHTS', toc: true });
      for (const h of highlights) {
        blocks.push({ t: 'heading', level: 3, text: `Week ${h.week}` });
        blocks.push({ t: 'para', content: h.summary, indent: true });
      }
    }
    let fig = 0;
    const figure = async (e: EvidenceItem, caption: string, narration: string, widthIn = 5.5): Promise<boolean> => {
      if (!/^image\//.test(e.mime ?? '')) return false;
      const bytes = await this.ws.readFile(e.rel_path!).catch(() => null);
      if (!bytes || !imageSize(bytes)) return false;
      fig++;
      blocks.push({ t: 'figure', number: fig, bytes, mime: e.mime!, widthIn, caption, narration, source: `Evidence ID ${e.id.slice(0, 8)}${e.related_date ? `, ${formatLong(e.related_date)}` : ''}` });
      return true;
    };
    const exportable = evidence.filter((e) => e.confidentiality !== 'confidential' && e.people_permission !== 'not_confirmed');
    const tech = exportable.filter((e) => e.scope === 'task');
    if (tech.length) {
      blocks.push({ t: 'heading', level: 1, text: '4. TECHNICAL TASK EVIDENCE', pageBreakBefore: true, toc: true });
      const rows: string[][] = [];
      for (const e of tech) {
        const ref = fig + 1;
        if (await figure(e, e.caption || e.title, e.narration)) continue;
        // non-image evidence is listed and copied into the folder portfolio
        rows.push([e.title, e.related_date ? formatLong(e.related_date) : '—', e.narration || e.caption || '—', e.original_name ?? '']);
        void ref;
      }
      if (rows.length) blocks.push({ t: 'table', header: true, size: 10, columns: [{ header: 'Item', width: 25 }, { header: 'Date', width: 17 }, { header: 'Description', width: 38 }, { header: 'File', width: 20 }], rows });
    }
    const evs = events.filter((e) => e.confidentiality !== 'confidential' && e.narrative.trim());
    if (evs.length) {
      blocks.push({ t: 'heading', level: 1, text: '5. WORKPLACE EVIDENCE', pageBreakBefore: true, toc: true });
      for (const ev of evs) {
        blocks.push({ t: 'heading', level: 2, text: `${ev.title} – ${formatLong(ev.event_date)}`, toc: true });
        blocks.push(...splitParagraphs(ev.narrative).map((p) => ({ t: 'para', content: p, indent: true }) as Block));
        for (const img of this.repo.workplaceImages(ev.id).filter((i) => i.include_in_report)) {
          if (img.evidence.confidentiality === 'confidential' || img.evidence.people_permission === 'not_confirmed') continue;
          await figure(img.evidence, img.caption || img.evidence.caption || ev.title, img.image_note, 4.5);
        }
      }
    }
    const certs = exportable.filter((e) => e.scope === 'certificate');
    if (certs.length) {
      blocks.push({ t: 'heading', level: 1, text: '6. CERTIFICATES', toc: true });
      for (const e of certs) if (!(await figure(e, e.caption || e.title, e.narration, 5))) blocks.push({ t: 'para', content: `${e.title} (${e.original_name ?? 'file'})` });
    }
    return {
      footerTitle: 'Practicum Portfolio',
      headerLines: headerLines(c),
      format: c.format,
      blocks,
      meta: { title: 'Practicum Portfolio', author: c.profile.full_name },
    };
  }

  /** Printable DOCX/PDF + digital folder portfolio. Requires a current privacy review. */
  async export(): Promise<ExportResult & { folder: string; copied: number }> {
    if (!this.privacyReviewCurrent()) throw new Error('Complete the privacy and confidentiality review for the current selection before exporting.');
    const doc = await this.build();
    const res = await this.exporter.export({ docType: 'portfolio', scopeKey: 'final', folder: '09_Practicum_Portfolio/Portfolio_Exports', stem: 'Practicum_Portfolio', doc, sourceIds: { evidence: this.selection().evidence.map((e) => e.id) } });
    const folder = `09_Practicum_Portfolio/Portfolio_Exports/Portfolio_Folder_v${String(res.version).padStart(3, '0')}`;
    let copied = 0;
    const copy = async (fromRel: string, toRel: string) => {
      const bytes = await this.ws.readFile(fromRel).catch(() => null);
      if (!bytes) return;
      await this.ws.writeFile(`${folder}/${toRel}`, bytes, 'generated');
      copied++;
    };
    const { evidence, events } = this.selection();
    for (const e of evidence) {
      if (e.confidentiality === 'confidential' || e.people_permission === 'not_confirmed' || !e.rel_path) continue;
      const name = `${e.related_date ?? 'undated'}_${safeName(e.original_name || e.title)}`;
      if (e.scope === 'task') await copy(e.rel_path, `04_Technical_Task_Evidence/${technicalSubfolder(e)}/${name}`);
      else if (e.scope === 'certificate') await copy(e.rel_path, `06_Certificates/${name}`);
      else if (e.scope === 'workplace') await copy(e.rel_path, `05_Workplace_Evidence/${(e.related_date ?? 'Undated').slice(0, 7)}/${name}`);
    }
    for (const ev of events) {
      for (const img of this.repo.workplaceImages(ev.id).filter((i) => i.include_in_report)) {
        if (img.evidence.confidentiality === 'confidential' || img.evidence.people_permission === 'not_confirmed' || !img.evidence.rel_path) continue;
        await copy(img.evidence.rel_path, `05_Workplace_Evidence/${ev.event_date.slice(0, 7)}/${ev.event_date}_${safeName(img.evidence.original_name || img.caption)}`);
      }
    }
    // latest exported weekly records (PDF) and completion documents
    for (const t of ['weekly_training_journal', 'weekly_accomplishment_report', 'dtr_complete']) {
      const byScope = new Map<string, { rel: string; v: number }>();
      for (const d of this.repo.documentVersions({ docType: t }).filter((x) => x.format === 'pdf')) {
        const f = this.repo.file(d.file_id);
        if (f && (byScope.get(d.scope_key)?.v ?? 0) < d.version) byScope.set(d.scope_key, { rel: f.rel_path, v: d.version });
      }
      for (const { rel } of byScope.values()) await copy(rel, `03_Weekly_Training_Records/${rel.split('/').pop()}`);
    }
    for (const r of this.repo.db.all<{ rel_path: string }>(`SELECT f.rel_path FROM company_evaluations c JOIN stored_files f ON f.id = c.file_id`)) await copy(r.rel_path, `07_Supporting_Documents/${r.rel_path.split('/').pop()}`);
    const pdf = res.files.find((f) => f.format === 'pdf');
    if (pdf) await copy(pdf.relPath, `01_Introduction/${pdf.relPath.split('/').pop()}`);
    const about = this.repo.db.get<{ content: string; status: string }>(`SELECT content, status FROM narrative_sections WHERE section_key = '2.1'`);
    if (about?.status === 'approved' && about.content.trim()) await this.ws.writeText(`${folder}/02_Company_Profile/Company_Overview.txt`, about.content, 'generated');
    await this.ws.writeText(`${folder}/Portfolio_Index.json`, JSON.stringify({ created_at: nowIso(), evidence: evidence.map((e) => ({ id: e.id, title: e.title, caption: e.caption, file: e.rel_path })), events: events.map((e) => ({ id: e.id, title: e.title, date: e.event_date })) }, null, 2), 'generated');
    this.repo.audit('portfolio_exported', 'portfolio', folder, { copied });
    return { ...res, folder, copied };
  }
}

export { PORTFOLIO_TREE as PORTFOLIO_FOLDERS };
