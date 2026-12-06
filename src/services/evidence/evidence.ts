/**
 * Task evidence and workplace evidence. Originals are stored once in the
 * workspace (checksummed, never renamed by display-title edits). Workplace
 * events are narrated records; images alone are never a report.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { weekFolder } from '@/services/filesystem/workspace';
import { isImageExt, extname, validateUpload } from '@/services/filesystem/paths';
import { formatLong, formatMonthYear, formatRange, formatShort, type ISODate } from '@/services/time/dates';
import { weekOf } from '@/services/weekly/weekData';
import { infoTable, type AcademicDocument, type Block } from '@/services/documents/model';
import { DocumentExporter, type ExportResult } from '@/services/documents/exporter';
import { splitParagraphs } from '@/services/narrative/text';
import { unsupportedTerms } from '@/services/narrative/quality';
import type { EvidenceItem, WorkplaceEvent } from '@/types/domain';

export const REDACTION_REMINDER =
  'Before uploading, redact passwords, customer data, personal information, internal URLs, private source code, and any other restricted company content.';

export const WORKPLACE_CATEGORIES = ['Office Visit', 'Workplace Participation', 'Team Activity', 'Training/Seminar', 'Workstation/Environment', 'Meeting/Orientation'];

export interface EvidenceInput {
  title?: string;
  caption?: string;
  narration?: string;
  related_date?: ISODate | null;
  captured_date?: ISODate | null;
  category?: string;
  confidentiality?: EvidenceItem['confidentiality'];
  scope?: EvidenceItem['scope'];
  activityIds?: string[];
}

export class EvidenceService {
  readonly exporter: DocumentExporter;
  constructor(private repo: Repo, private ws: WorkspaceService) {
    this.exporter = new DocumentExporter(repo, ws);
  }

  private folderFor(scope: EvidenceItem['scope'], date: ISODate | null | undefined): string {
    const wk = date ? weekOf(this.repo, date) : null;
    if (scope === 'workplace') return `07_Workplace_Evidence/${date ? date.slice(0, 7) : 'Undated'}`;
    if (scope === 'certificate') return '09_Practicum_Portfolio/Certificates';
    return `06_Task_Evidence/${wk ? weekFolder(wk) : 'Unassigned'}${date ? `/${date}` : ''}`;
  }

  async add(name: string, bytes: Uint8Array, input: EvidenceInput): Promise<{ item: EvidenceItem; duplicateOf: string | null }> {
    const v = validateUpload(name, bytes.byteLength);
    if (!v.ok) throw new Error(v.reason);
    const scope = input.scope ?? 'task';
    const date = input.related_date ?? null;
    const { file, duplicateOf } = await this.ws.storeOriginal(this.folderFor(scope, date), name, bytes);
    const id = uuid();
    const now = nowIso();
    this.repo.db.tx(() => {
      this.repo.db.run(
        `INSERT INTO evidence_files (id, file_id, scope, title, caption, narration, captured_date, related_date, week_number, category, confidentiality, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, file.id, scope, input.title?.trim() || name.replace(/\.[^.]+$/, ''), input.caption ?? '', input.narration ?? '', input.captured_date ?? null, date, date ? weekOf(this.repo, date) : null,
          input.category ?? (isImageExt(extname(name)) ? 'screenshot' : 'document'), input.confidentiality ?? 'internal', now, now],
      );
      for (const a of input.activityIds ?? []) this.repo.linkEvidence(a, id, true);
      this.repo.audit('evidence_added', 'evidence', id, { file: file.rel_path, scope });
    });
    return { item: this.repo.evidenceItem(id)!, duplicateOf: duplicateOf?.rel_path ?? null };
  }

  update(id: string, patch: Partial<EvidenceItem>): EvidenceItem {
    if (patch.include_in_journal) {
      const cur = { ...this.repo.evidenceItem(id)!, ...patch };
      if (!cur.caption.trim()) throw new Error('Add a factual figure caption before including this image in the journal.');
      if (!/^image\//.test(cur.mime ?? '')) throw new Error('Only images can be embedded as journal figures.');
    }
    if (patch.portfolio_approved) {
      const cur = { ...this.repo.evidenceItem(id)!, ...patch };
      if (cur.confidentiality === 'confidential') throw new Error('Confidential evidence cannot be approved for the portfolio.');
      if (cur.people_permission === 'not_confirmed') throw new Error('Confirm permission for people shown before using this in the portfolio.');
    }
    if (patch.related_date !== undefined) patch.week_number = patch.related_date ? weekOf(this.repo, patch.related_date) : null;
    this.repo.updateEvidence(id, patch);
    return this.repo.evidenceItem(id)!;
  }

  /** Narration must be confirmed by the student; flags terms not found in the day's records. */
  narrationCheck(id: string): string[] {
    const e = this.repo.evidenceItem(id);
    if (!e || !e.narration) return [];
    const log = e.related_date ? this.repo.dailyLog(e.related_date) : null;
    const source = [log?.original_note ?? '', log?.approved_narrative ?? '', e.title, e.caption].join('\n');
    return unsupportedTerms(e.narration, source);
  }

  // ------------------------------------------------------------ workplace events
  saveEvent(input: Partial<WorkplaceEvent> & { title: string; event_date: ISODate; category: string }): WorkplaceEvent {
    const now = nowIso();
    const existing = input.id ? this.repo.workplaceEvent(input.id) : null;
    const e = { ...(existing ?? {}), cadence: 'monthly', department: '', context: '', narrative: '', student_role: 'participated', observations: '', outcome: '', people_note: '', related_dates: '', confidentiality: 'internal', portfolio_include: false, review_status: 'draft', end_date: null, ...input } as WorkplaceEvent;
    const params = {
      title: e.title.trim(), event_date: e.event_date, end_date: e.end_date, cadence: e.cadence, category: e.category, department: e.department, context: e.context, narrative: e.narrative,
      student_role: e.student_role, observations: e.observations, outcome: e.outcome, people_note: e.people_note, related_dates: e.related_dates, confidentiality: e.confidentiality,
      portfolio_include: e.portfolio_include, review_status: e.review_status, now,
    };
    if (existing) {
      this.repo.db.run(
        `UPDATE workplace_events SET title=:title, event_date=:event_date, end_date=:end_date, cadence=:cadence, category=:category, department=:department, context=:context, narrative=:narrative,
         student_role=:student_role, observations=:observations, outcome=:outcome, people_note=:people_note, related_dates=:related_dates, confidentiality=:confidentiality,
         portfolio_include=:portfolio_include, review_status=:review_status, updated_at=:now WHERE id=:id`,
        { ...params, id: existing.id },
      );
      this.repo.audit('workplace_event_updated', 'workplace_event', existing.id);
      return this.repo.workplaceEvent(existing.id)!;
    }
    const id = uuid();
    this.repo.db.run(
      `INSERT INTO workplace_events (id, title, event_date, end_date, cadence, category, department, context, narrative, student_role, observations, outcome, people_note, related_dates, confidentiality, portfolio_include, review_status, created_at, updated_at)
       VALUES (:id,:title,:event_date,:end_date,:cadence,:category,:department,:context,:narrative,:student_role,:observations,:outcome,:people_note,:related_dates,:confidentiality,:portfolio_include,:review_status,:now,:now)`,
      { ...params, id },
    );
    this.repo.audit('workplace_event_created', 'workplace_event', id);
    return this.repo.workplaceEvent(id)!;
  }

  confirmEvent(id: string): void {
    const e = this.repo.workplaceEvent(id);
    if (!e) throw new Error('Event not found.');
    if (!e.narrative.trim()) throw new Error('A workplace event needs a narrative description of what happened before it can be confirmed.');
    this.repo.db.run(`UPDATE workplace_events SET review_status='confirmed', updated_at=? WHERE id=?`, [nowIso(), id]);
    this.repo.audit('workplace_event_confirmed', 'workplace_event', id);
  }

  archiveEvent(id: string): void {
    this.repo.db.run('UPDATE workplace_events SET archived_at = ? WHERE id = ?', [nowIso(), id]);
    this.repo.audit('workplace_event_archived', 'workplace_event', id);
  }

  async addEventImage(eventId: string, name: string, bytes: Uint8Array, caption: string, note = ''): Promise<void> {
    const ev = this.repo.workplaceEvent(eventId);
    if (!ev) throw new Error('Event not found.');
    const { item } = await this.add(name, bytes, { scope: 'workplace', related_date: ev.event_date, title: caption || name, caption, confidentiality: ev.confidentiality, category: 'photo' });
    const order = (this.repo.db.scalar<number>('SELECT MAX(figure_order) FROM workplace_event_images WHERE event_id = ?', [eventId]) ?? 0) + 1;
    this.repo.db.run('INSERT INTO workplace_event_images (id, event_id, evidence_id, caption, image_note, figure_order, include_in_report) VALUES (?,?,?,?,?,?,1)', [uuid(), eventId, item.id, caption, note, order]);
  }

  updateEventImage(imageId: string, patch: { caption?: string; image_note?: string; include_in_report?: boolean; figure_order?: number }): void {
    const cur = this.repo.db.get<any>('SELECT * FROM workplace_event_images WHERE id = ?', [imageId]);
    if (!cur) return;
    this.repo.db.run('UPDATE workplace_event_images SET caption=?, image_note=?, include_in_report=?, figure_order=? WHERE id=?', [
      patch.caption ?? cur.caption, patch.image_note ?? cur.image_note, (patch.include_in_report ?? !!cur.include_in_report) ? 1 : 0, patch.figure_order ?? cur.figure_order, imageId,
    ]);
    if (patch.caption != null) this.repo.db.run('UPDATE evidence_files SET caption = ? WHERE id = ?', [patch.caption, cur.evidence_id]);
  }

  /** Cadence due-state for reminders and the weekly checklist. */
  workplaceDue(today: ISODate): { due: boolean; periodKey: string; dueDate: ISODate | null; label: string; incomplete: number } {
    const cad = this.repo.evidenceCadence();
    const events = this.repo.workplaceEvents();
    const incomplete = events.filter((e) => e.review_status !== 'confirmed' || !e.narrative.trim()).length;
    if (cad.cadence === 'monthly') {
      const key = today.slice(0, 7);
      const has = events.some((e) => e.event_date.startsWith(key) && e.review_status === 'confirmed');
      return { due: !has, periodKey: key, dueDate: today, label: `workplace evidence for ${formatMonthYear(today)}`, incomplete };
    }
    if (cad.cadence === 'weekly') {
      const wk = weekOf(this.repo, today);
      const key = `W${wk}`;
      const has = events.some((e) => weekOf(this.repo, e.event_date) === wk && e.review_status === 'confirmed');
      return { due: !!wk && !has, periodKey: key, dueDate: today, label: `workplace evidence for Week ${wk}`, incomplete };
    }
    const last = events.map((e) => e.event_date).sort().pop();
    const every = Math.max(1, cad.customEveryDays);
    const due = !last || (Date.parse(today) - Date.parse(last)) / 86400000 >= every;
    return { due, periodKey: `custom:${last ?? 'none'}`, dueDate: today, label: 'workplace evidence', incomplete };
  }

  // ------------------------------------------------------------ reports
  async exportWorkplaceReport(start: ISODate, end: ISODate, label: string): Promise<ExportResult> {
    const profile = this.repo.profile();
    const placement = this.repo.placement();
    if (!profile || !placement) throw new Error('Complete the student profile and placement first.');
    const fmt = this.repo.documentFormat();
    const events = this.repo.workplaceEvents(start, end).filter((e) => e.review_status === 'confirmed' && e.narrative.trim());
    if (!events.length) throw new Error('No confirmed workplace events with a narrative in this period.');
    const blocks: Block[] = [
      { t: 'title', text: 'WORKPLACE PARTICIPATION AND EVIDENCE REPORT', subtitle: `ON-THE-JOB TRAINING/PRACTICUM · ${label.toUpperCase()}` },
      infoTable([
        ['Name of Student', profile.full_name],
        ['Degree Program', profile.degree_program],
        ['Educational Institution', profile.institution],
        ['Host Training Establishment', placement.company_name],
        ['Training Supervisor', placement.supervisor_name],
        ['Reporting Period', formatRange(start, end)],
        ['Documented Visits/Events', String(events.length)],
      ]),
      { t: 'heading', level: 1, text: 'I. PERIOD OVERVIEW' },
      {
        t: 'para',
        indent: true,
        content: `This report documents ${events.length} workplace ${events.length === 1 ? 'visit or event' : 'visits and events'} recorded from ${formatRange(start, end)}, covering ${[...new Set(events.map((e) => e.category.toLowerCase()))].join(', ')}. Each entry below gives my own account of what took place, followed by the photographs I selected as supporting evidence.`,
      },
      { t: 'heading', level: 1, text: 'II. DOCUMENTED VISITS AND EVENTS' },
    ];
    const index: Array<[string, string, string, string, string, string]> = [];
    let fig = 0;
    events.forEach((e, i) => {
      blocks.push({ t: 'heading', level: 2, text: `${i + 1}. ${e.title} – ${formatLong(e.event_date)}${e.end_date && e.end_date !== e.event_date ? ` to ${formatLong(e.end_date)}` : ''}` });
      blocks.push({ t: 'para', content: [{ text: 'Category: ', bold: true }, { text: e.category }, { text: '   Role: ', bold: true }, { text: e.student_role[0].toUpperCase() + e.student_role.slice(1) }, ...(e.department ? [{ text: '   Area: ', bold: true }, { text: e.department }] : [])], align: 'left' });
      if (e.context) blocks.push({ t: 'para', content: e.context, indent: true });
      splitParagraphs(e.narrative).forEach((p) => blocks.push({ t: 'para', content: p, indent: true }));
      if (e.observations) blocks.push({ t: 'field', label: 'Activities and Observations', paragraphs: splitParagraphs(e.observations) });
      if (e.outcome) blocks.push({ t: 'field', label: 'Outcome and Learning', paragraphs: splitParagraphs(e.outcome) });
      for (const img of this.repo.workplaceImages(e.id).filter((x) => x.include_in_report)) {
        if (img.evidence.confidentiality === 'confidential' || img.evidence.people_permission === 'not_confirmed') continue;
        fig++;
        blocks.push({ t: 'figure', number: fig, bytes: new Uint8Array(), mime: img.evidence.mime ?? 'image/png', widthIn: 4.5, caption: img.caption || img.evidence.caption, narration: img.image_note, source: img.evidence.id });
        index.push([String(fig), formatShort(e.event_date), e.title, img.caption || img.evidence.caption, img.evidence.original_name ?? '', img.evidence.id.slice(0, 8)]);
      }
    });
    // load figure bytes
    for (const b of blocks) if (b.t === 'figure' && b.source) b.bytes = await this.ws.readFile(this.repo.evidenceItem(b.source)!.rel_path!).catch(() => new Uint8Array());
    const learned = events.map((e) => e.outcome).filter(Boolean);
    if (learned.length) {
      blocks.push({ t: 'heading', level: 1, text: 'III. PERIOD REFLECTION' });
      blocks.push({ t: 'para', indent: true, content: learned.join(' ') });
    }
    if (index.length) {
      blocks.push({ t: 'heading', level: 1, text: learned.length ? 'IV. EVIDENCE INDEX' : 'III. EVIDENCE INDEX' });
      blocks.push({
        t: 'table',
        header: true,
        columns: [
          { header: 'Fig.', width: 6, align: 'center' },
          { header: 'Date', width: 12 },
          { header: 'Event', width: 24 },
          { header: 'Caption', width: 30 },
          { header: 'File Name', width: 18 },
          { header: 'Evidence ID', width: 10 },
        ],
        rows: index,
      });
    }
    blocks.push({
      t: 'signatures',
      blocks: [
        { heading: 'Prepared by:', name: profile.full_name, role: 'Student Trainee' },
        { heading: 'Reviewed by:', name: placement.supervisor_name, role: placement.supervisor_designation || 'Training Supervisor', extra: [placement.company_name] },
      ],
    });
    const doc: AcademicDocument = {
      footerTitle: `Workplace Participation and Evidence Report – ${label}`,
      headerLines: fmt.institutionHeader.split('\n').filter(Boolean),
      format: fmt,
      blocks: blocks.filter((b) => b.t !== 'figure' || b.bytes.length),
      meta: { title: `Workplace Participation and Evidence Report – ${label}`, author: profile.full_name },
    };
    const res = await this.exporter.export({
      docType: 'workplace_evidence_report', scopeKey: `period:${start}:${end}`, folder: `07_Workplace_Evidence/${start.slice(0, 7)}`,
      stem: `Workplace_Evidence_Report_${start}_to_${end}`, doc, sourceIds: { workplace_events: events.map((e) => e.id) },
    });
    // recoverable structured snapshot of captions and narration
    await this.ws.writeText(`07_Workplace_Evidence/${start.slice(0, 7)}/Workplace_Events_${start}_to_${end}_v${String(res.version).padStart(3, '0')}.json`,
      JSON.stringify(events.map((e) => ({ ...e, images: this.repo.workplaceImages(e.id).map((i) => ({ caption: i.caption, note: i.image_note, file: i.evidence.rel_path, evidence_id: i.evidence_id })) })), null, 2), 'snapshot');
    return res;
  }

  /** Evidence Index companion (all task evidence included in journals). */
  async exportEvidenceIndex(): Promise<ExportResult> {
    const profile = this.repo.profile();
    const fmt = this.repo.documentFormat();
    const items = this.repo.evidence().filter((e) => e.scope === 'task');
    const rows = items.map((e, i) => [String(i + 1), e.related_date ? formatShort(e.related_date) : '—', e.title, this.activityTitlesFor(e.id) || '—', e.original_name ?? '', e.id.slice(0, 8)]);
    const doc: AcademicDocument = {
      footerTitle: 'Evidence Index',
      headerLines: fmt.institutionHeader.split('\n').filter(Boolean),
      format: fmt,
      blocks: [
        { t: 'title', text: 'EVIDENCE INDEX', subtitle: profile?.full_name ?? '' },
        { t: 'table', header: true, columns: [{ header: 'No.', width: 6 }, { header: 'Date', width: 12 }, { header: 'Title', width: 26 }, { header: 'Related Activity', width: 26 }, { header: 'File Name', width: 20 }, { header: 'Evidence ID', width: 10 }], rows: rows.length ? rows : [[{ content: 'No evidence recorded yet.', colSpan: 6 }]] },
      ],
      meta: { title: 'Evidence Index' },
    };
    return this.exporter.export({ docType: 'evidence_index', scopeKey: 'all', folder: '06_Task_Evidence', stem: 'Evidence_Index', doc });
  }

  activityTitlesFor(evidenceId: string): string {
    return this.repo.db
      .all<{ title: string }>('SELECT a.title FROM activity_evidence_links l JOIN daily_activities a ON a.id = l.activity_id WHERE l.evidence_id = ?', [evidenceId])
      .map((r) => r.title)
      .join('; ');
  }
}
