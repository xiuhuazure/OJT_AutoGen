/**
 * Weekly documents service: drafts (stored separately from student edits),
 * versioned exports, impact detection, sign-off tracking, one-action closing.
 */
import ExcelJS from 'exceljs';
import type { Repo } from '@/services/db/repo';
import { nowIso } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { weekFolder } from '@/services/filesystem/workspace';
import { buildContext } from '@/services/app/context';
import { hoursSummary, reportingDays, weekNumberFor } from '@/services/schedule/engine';
import { renderPdf } from '@/services/documents/render/pdf';
import { endOfMonth, formatMonthYear, formatRange, startOfMonth, type ISODate } from '@/services/time/dates';
import { roundHours, formatHours } from '@/services/time/hours';
import { buildAccomplishmentDraft, buildDigest as buildDigestContent, synthesizeWeek, type AccomplishmentContent, type DigestContent, type JournalReflection, type WeekData } from '@/services/narrative/weekly';
import { loadWeek, weekFingerprint } from './weekData';
import {
  buildAccomplishmentReport, buildDigest, buildDtr, buildWeeklyJournal, dtrRows, DTR_CERTIFICATION,
  type DocContext, type DtrPeriod, type DtrRow, type JournalFigure,
} from '@/services/documents/builders/weekly';
import { DocumentExporter, type ExportResult } from '@/services/documents/exporter';
import type { AttendanceRecord } from '@/types/domain';
import { dailyStoryIssues } from '@/services/narrative/dailyStory';
import { defaultHeaderLogos } from '@/services/documents/branding';
import { renderHtml } from '@/services/documents/render/text';

export type WeeklyDocType = 'journal' | 'digest' | 'dtr' | 'accomplishment';

export const WEEKLY_DOC_LABEL: Record<WeeklyDocType, string> = {
  journal: 'Weekly Training Journal',
  digest: 'One-Page Weekly Summary',
  dtr: 'Weekly DTR',
  accomplishment: 'Accomplishment Draft',
};

const DOC_TYPE_KEY: Record<WeeklyDocType, string> = {
  journal: 'weekly_training_journal',
  digest: 'weekly_digest',
  dtr: 'dtr_weekly',
  accomplishment: 'weekly_accomplishment_report',
};

/** weekly_reports.doc_type values (DB CHECK constraint) for each editable draft. */
const STORE_KEY = { reflection: 'journal', digest: 'digest', accomplishment: 'accomplishment' } as const;

export interface WeeklyDrafts {
  reflection: JournalReflection;
  digest: DigestContent;
  accomplishment: AccomplishmentContent;
  flags: string[];
  wordCount: number;
  sources: Record<'reflection' | 'digest' | 'accomplishment', { source: string; review_state: string; stale: boolean }>;
}

export class WeeklyService {
  readonly exporter: DocumentExporter;
  constructor(private repo: Repo, private ws: WorkspaceService) {
    this.exporter = new DocumentExporter(repo, ws);
  }

  data(week: number): WeekData {
    const d = loadWeek(this.repo, week);
    if (!d) throw new Error(`Week ${week} has no scheduled or recorded days.`);
    this.repo.upsertWeeklyPeriod(week, d.start, d.end);
    return d;
  }

  docContext(): DocContext {
    const profile = this.repo.profile();
    const placement = this.repo.placement();
    if (!profile || !placement) throw new Error('Complete the student profile and placement in Settings first.');
    const sched = this.repo.schedules();
    return { profile, placement, schedule: sched[sched.length - 1] ?? null, format: this.repo.documentFormat() };
  }

  async docContextWithLogo(): Promise<DocContext> {
    const c = this.docContext();
    c.headerLogos = defaultHeaderLogos();
    for (const [key, id] of Object.entries(c.format.headerLogoIds ?? {})) {
      const file = id ? this.repo.file(id) : null;
      if (file) {
        const bytes = await this.ws.readFile(file.rel_path);
        const name = key === 'upang' ? 'UPang Urdaneta' : key === 'phinma' ? 'PHINMA' : 'CITE';
        c.headerLogos = c.headerLogos.filter((logo) => logo.name !== name);
        c.headerLogos.push({ bytes, mime: file.mime, side: key === 'upang' ? 'left' : 'right', name });
      }
    }
    c.headerLogos.sort((a, b) => (a.name === 'PHINMA' ? -1 : b.name === 'PHINMA' ? 1 : 0));
    c.fontFiles = {};
    for (const [style, id] of Object.entries(c.format.tahomaFontIds ?? {})) {
      const file = id ? this.repo.file(id) : null;
      if (file) c.fontFiles[style as keyof typeof c.fontFiles] = await this.ws.readFile(file.rel_path);
    }
    if (c.format.logoFileId) {
      const f = this.repo.file(c.format.logoFileId);
      if (f) c.logo = { bytes: await this.ws.readFile(f.rel_path).catch(() => new Uint8Array()), mime: f.mime };
      if (c.logo && !c.logo.bytes.length) c.logo = null;
    }
    return c;
  }

  /**
   * Generated drafts are stored per week; once the student edits a section the
   * edit is kept and only flagged as stale when source records change.
   */
  drafts(week: number, opts: { regenerate?: Array<'reflection' | 'digest' | 'accomplishment'> } = {}): WeeklyDrafts {
    const data = this.data(week);
    const fp = weekFingerprint(this.repo, data);
    const syn = synthesizeWeek(data);
    const regen = new Set(opts.regenerate ?? []);
    const get = <T>(name: string, generated: T): { value: T; source: string; review_state: string; stale: boolean } => {
      const key = STORE_KEY[name as keyof typeof STORE_KEY];
      const stored = this.repo.weeklyReport<T>(week, key);
      if (stored && !regen.has(name as never) && (stored.content_source === 'edited' || stored.source_fingerprint === fp)) {
        return { value: stored.content, source: stored.content_source, review_state: stored.review_state, stale: stored.source_fingerprint !== fp };
      }
      this.repo.saveWeeklyReport(week, key, generated, 'generated', fp, 'draft');
      return { value: generated, source: 'generated', review_state: 'draft', stale: false };
    };
    const reflection = get('reflection', syn.reflection);
    const objectives = this.repo.weeklyReport<AccomplishmentContent>(week, STORE_KEY.accomplishment)?.content.objectives ?? [];
    const accomplishment = get('accomplishment', buildAccomplishmentDraft(data, objectives));
    const digest = get('digest', buildDigestContent(data, reflection.value));
    return {
      reflection: reflection.value,
      digest: digest.value,
      accomplishment: accomplishment.value,
      flags: syn.flags,
      wordCount: syn.wordCount,
      sources: {
        reflection: { source: reflection.source, review_state: reflection.review_state, stale: reflection.stale },
        digest: { source: digest.source, review_state: digest.review_state, stale: digest.stale },
        accomplishment: { source: accomplishment.source, review_state: accomplishment.review_state, stale: accomplishment.stale },
      },
    };
  }

  saveDraft(week: number, key: 'reflection' | 'digest' | 'accomplishment', content: unknown): void {
    const data = this.data(week);
    this.repo.saveWeeklyReport(week, STORE_KEY[key], content, 'edited', weekFingerprint(this.repo, data), 'draft');
    this.repo.audit('weekly_draft_edited', 'weekly_report', `${week}:${key}`);
  }

  markReviewed(week: number, key: 'reflection' | 'digest' | 'accomplishment'): void {
    this.repo.setWeeklyReportState(week, STORE_KEY[key], 'reviewed');
  }

  /** Evidence images approved for the journal in this week (task scope, narration confirmed). */
  async journalFigures(data: WeekData): Promise<JournalFigure[]> {
    const items = this.repo
      .evidence({ start: data.start, end: data.end })
      .filter((e) => e.include_in_journal && e.related_date && data.days.some((d) => d.date === e.related_date && d.isWork && d.confirmed) && /^image\/(png|jpe?g|gif)$/.test(e.mime ?? '') && e.caption.trim())
      .sort((a, b) => (a.related_date! < b.related_date! ? -1 : a.related_date! > b.related_date! ? 1 : a.figure_order - b.figure_order));
    const out: JournalFigure[] = [];
    for (const e of items) {
      const bytes = await this.ws.readFile(e.rel_path!).catch(() => null);
      if (bytes) out.push({ date: e.related_date!, bytes, mime: e.mime!, caption: e.caption, narration: e.narration_confirmed ? e.narration : '', evidenceId: e.id });
    }
    return out;
  }

  /** Validation before export: unconfirmed days, DTR issues. Missing optional items only warn. */
  issues(week: number): { blocking: string[]; warnings: string[] } {
    const data = this.data(week);
    const blocking: string[] = [];
    const warnings: string[] = [];
    const ctx = buildContext(this.repo);
    for (const info of reportingDays(ctx, week)) {
      if (info.date > ctx.today) continue;
      if (info.expectedWorkday && !info.attendance) blocking.push(`${info.date}: no attendance record.`);
      else if (info.attendance && info.attendance.record_state !== 'confirmed') blocking.push(`${info.date}: daily record is not confirmed.`);
      if (info.workedOnBlocked) warnings.push(`${info.date}: work recorded on a blocked date (${info.attendance?.blocked_override_reason || 'no reason'}).`);
    }
    if (data.days.some((d) => d.date > ctx.today)) warnings.push('This week is not finished yet; future days are shown without records.');
    return { blocking, warnings };
  }

  dtrPeriodForWeek(data: WeekData): DtrPeriod {
    return {
      label: `Week ${data.week}`,
      periodTitle: `Week ${data.week}`,
      start: data.start,
      end: data.end,
      rows: dtrRows(data),
      totalHours: data.totalHours,
      cumulativeHours: data.cumulativeHours,
      requiredHours: data.requiredHours,
    };
  }

  /** Monthly / complete-period DTR from the SAME attendance table (never re-encoded). */
  dtrPeriodForRange(start: ISODate, end: ISODate, label: string, title: string): DtrPeriod {
    const ctx = buildContext(this.repo);
    const rows: DtrRow[] = this.repo.attendanceRange(start, end).map((a) => this.dtrRowFromAttendance(a));
    const total = roundHours(rows.reduce((s, r) => s + (r.provisional ? 0 : Math.round(r.hours * 60)), 0));
    return { label, periodTitle: title, start, end, rows, totalHours: total, cumulativeHours: hoursSummary(ctx, end).approvedHours, requiredHours: ctx.placement?.required_hours ?? 0 };
  }

  private dtrRowFromAttendance(a: AttendanceRecord): DtrRow {
    const def = this.repo.statusDef(a.status);
    const log = this.repo.dailyLog(a.date);
    const acts = log ? this.repo.activities(log.id) : [];
    const wd = new Date(`${a.date}T00:00:00Z`).getUTCDay();
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const isWork = def.countsHours;
    const t12 = (t: string | null) => {
      if (!t) return '—';
      const [h, m] = t.split(':').map(Number);
      return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    };
    return {
      date: a.date,
      day: names[wd],
      timeIn: isWork && a.sessions?.length ? a.sessions.map((s) => t12(s.time_in)).join('\n') : isWork ? t12(a.time_in) : '—',
      timeOut: isWork && a.sessions?.length ? a.sessions.map((s) => t12(s.time_out)).join('\n') : isWork ? t12(a.time_out) : '—',
      breakText: isWork ? (a.break_minutes ? (a.break_minutes % 60 === 0 ? `${a.break_minutes / 60} hr` : `${a.break_minutes} min`) : 'None') : '—',
      hours: isWork ? roundHours(a.rendered_minutes) : 0,
      tasks: isWork ? acts.map((x) => x.title).filter(Boolean).join('; ') || '—' : `${def.label}${a.remarks ? ` – ${a.remarks}` : ''}`,
      initials: a.supervisor_initials,
      provisional: isWork && a.record_state !== 'confirmed',
    };
  }

  async dtrXlsx(c: DocContext, p: DtrPeriod): Promise<Uint8Array> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'OJT AutoGen';
    const ws = wb.addWorksheet('DTR', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = [{ width: 14 }, { width: 12 }, { width: 11 }, { width: 11 }, { width: 9 }, { width: 10 }, { width: 50 }, { width: 14 }];
    const title = ws.addRow(['DAILY TIME RECORD – ON-THE-JOB TRAINING/PRACTICUM']);
    title.font = { bold: true, size: 14 };
    ws.mergeCells(title.number, 1, title.number, 8);
    const meta: Array<[string, string]> = [
      ['Student Name', c.profile.full_name],
      ['Course and School', `${c.profile.degree_program}, ${c.profile.institution}`],
      ['Host Training Establishment', c.placement.company_name],
      ['Inclusive Dates', formatRange(p.start, p.end)],
      ['Week / Period', p.label],
      ['Required Total Hours', formatHours(p.requiredHours)],
    ];
    for (const [k, v] of meta) {
      const r = ws.addRow([k, v]);
      r.getCell(1).font = { bold: true };
      ws.mergeCells(r.number, 2, r.number, 8);
    }
    ws.addRow([]);
    const header = ws.addRow(['Date', 'Day', 'Time In', 'Time Out', 'Break', 'Hours Rendered', 'Tasks / Key Activities', 'Supervisor Initials']);
    header.font = { bold: true };
    header.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8ECF4' } };
    });
    const border = { style: 'thin' as const };
    const firstData = header.number + 1;
    for (const r of p.rows) {
      const row = ws.addRow([r.date, r.day, r.timeIn, r.timeOut, r.breakText, r.provisional ? 0 : r.hours, r.tasks, r.initials]);
      row.getCell(6).numFmt = '0.00';
      row.getCell(7).alignment = { wrapText: true, vertical: 'top' };
    }
    const lastData = ws.lastRow!.number;
    const tot = ws.addRow(['Weekly Total Hours', '', '', '', '', { formula: `SUM(F${firstData}:F${lastData})`, result: p.totalHours }]);
    tot.font = { bold: true };
    const cum = ws.addRow(['Cumulative Hours', '', '', '', '', p.cumulativeHours, `of ${formatHours(p.requiredHours)} required`]);
    cum.font = { bold: true };
    for (let i = header.number; i <= cum.number; i++) for (let j = 1; j <= 8; j++) ws.getCell(i, j).border = { top: border, left: border, bottom: border, right: border };
    ws.addRow([]);
    const cert = ws.addRow([DTR_CERTIFICATION]);
    ws.mergeCells(cert.number, 1, cert.number, 8);
    ws.addRow([]);
    ws.addRow(['Student signature: ____________________', '', '', '', 'Supervisor signature: ____________________']);
    ws.addRow([c.profile.full_name, '', '', '', c.placement.supervisor_name]);
    ws.addRow(['Student Trainee', '', '', '', c.placement.supervisor_designation || 'Training Supervisor']);
    ws.addRow(['Date: ____________', '', '', '', 'Date: ____________']);
    const buf = await wb.xlsx.writeBuffer();
    return new Uint8Array(buf as ArrayBuffer);
  }

  async exportWeek(week: number, which: WeeklyDocType[] = ['journal']): Promise<Record<WeeklyDocType, ExportResult | undefined>> {
    const data = this.data(week);
    const fp = weekFingerprint(this.repo, data);
    const drafts = this.drafts(week);
    const c = await this.docContextWithLogo();
    const range = `${data.start}_to_${data.end}`;
    const scope = `week:${week}`;
    const sourceIds = {
      attendance: data.days.map((d) => d.attendanceId).filter(Boolean) as string[],
      daily_logs: data.days.map((d) => d.logId).filter(Boolean) as string[],
      activities: data.days.flatMap((d) => d.activities.map((a) => a.id)),
    };
    const out: Record<WeeklyDocType, ExportResult | undefined> = { journal: undefined, digest: undefined, dtr: undefined, accomplishment: undefined };
    const wf = weekFolder(week);
    if (which.includes('journal')) {
      for (const day of data.days.filter((d) => d.isWork && d.confirmed)) {
        const issues = dailyStoryIssues(day.narrative, day.reflection);
        if (issues.length) throw new Error(`${day.date}: ${issues[0]} Reopen and revise this daily journal before exporting.`);
      }
      const figs = await this.journalFigures(data);
      if (!figs.length) throw new Error('Add at least one captioned photo selected for the weekly journal in Evidence.');
      const withoutPhotos = data.days.filter((d) => d.isWork && d.confirmed && !figs.some((f) => f.date === d.date));
      if (withoutPhotos.length) throw new Error(`Attach a task photo for each daily journal: ${withoutPhotos.map((d) => d.date).join(', ')}.`);
      out.journal = await this.exporter.export({
        docType: DOC_TYPE_KEY.journal, scopeKey: scope, folder: `04_Weekly_Training_Journals/${wf}`, stem: `${wf}_Weekly_Training_Journal_${range}`,
        doc: buildWeeklyJournal(c, data, drafts.reflection, figs), sourceIds: { ...sourceIds, evidence: figs.map((f) => f.evidenceId) }, fingerprint: fp,
      });
    }
    if (which.includes('digest')) {
      const figs = await this.journalFigures(data);
      out.digest = await this.exporter.export({
        docType: DOC_TYPE_KEY.digest, scopeKey: scope, folder: `04_Weekly_Training_Journals/${wf}`, stem: `${wf}_Weekly_Summary_${range}`,
        doc: buildDigest(c, data, drafts.digest, figs[0] ?? null), sourceIds, fingerprint: fp,
      });
    }
    if (which.includes('dtr')) {
      const p = this.dtrPeriodForWeek(data);
      out.dtr = await this.exporter.export({
        docType: DOC_TYPE_KEY.dtr, scopeKey: scope, folder: '03_DTR/Weekly', stem: `${wf}_DTR_${range}`,
        doc: buildDtr(c, p), extra: [{ ext: 'xlsx', bytes: await this.dtrXlsx(c, p) }], sourceIds, fingerprint: fp,
      });
    }
    if (which.includes('accomplishment')) {
      out.accomplishment = await this.exporter.export({
        docType: DOC_TYPE_KEY.accomplishment, scopeKey: scope, folder: `05_Weekly_Accomplishment_Reports/${wf}`, stem: `${wf}_Weekly_Accomplishment_Report_${range}`,
        doc: buildAccomplishmentReport(c, data, drafts.accomplishment), sourceIds, fingerprint: fp,
      });
    }
    this.db.run(`UPDATE weekly_periods SET workflow_status = CASE WHEN workflow_status IN ('open','in_progress','') THEN 'generated' ELSE workflow_status END, updated_at=? WHERE week_number=?`, [nowIso(), week]);
    return out;
  }

  private get db() {
    return this.repo.db;
  }

  /** Render one weekly document to PDF bytes for on-screen preview (nothing is written). */
  async preview(week: number, which: WeeklyDocType): Promise<Uint8Array> {
    const data = this.data(week);
    const drafts = this.drafts(week);
    const c = await this.docContextWithLogo();
    const figs = which === 'journal' || which === 'digest' ? await this.journalFigures(data) : [];
    const doc =
      which === 'journal' ? buildWeeklyJournal(c, data, drafts.reflection, figs)
      : which === 'digest' ? buildDigest(c, data, drafts.digest, figs[0] ?? null)
      : which === 'dtr' ? buildDtr(c, this.dtrPeriodForWeek(data))
      : buildAccomplishmentReport(c, data, drafts.accomplishment);
    return renderPdf(doc);
  }

  async journalHtml(week: number): Promise<string> {
    const data = this.data(week);
    const c = await this.docContextWithLogo();
    return renderHtml(buildWeeklyJournal(c, data, this.drafts(week).reflection, await this.journalFigures(data)));
  }

  /** Weeks from the OJT start to the latest of today / last record / projected end. */
  weekNumbers(): number[] {
    const ctx = buildContext(this.repo);
    const start = ctx.placement?.start_date;
    if (!start) return [];
    const all = this.repo.allAttendance();
    const last = [ctx.today, all[all.length - 1]?.date ?? start, ctx.placement?.expected_end_date ?? start].sort().pop()!;
    const n = weekNumberFor(last < start ? start : last, start) ?? 1;
    return Array.from({ length: Math.max(1, n) }, (_, i) => i + 1);
  }

  async exportMonthlyDtr(monthDate: ISODate): Promise<ExportResult> {
    const s = startOfMonth(monthDate);
    const e = endOfMonth(monthDate);
    const c = await this.docContextWithLogo();
    const p = this.dtrPeriodForRange(s, e, formatMonthYear(s), formatMonthYear(s));
    return this.exporter.export({
      docType: 'dtr_monthly', scopeKey: `month:${s.slice(0, 7)}`, folder: '03_DTR/Monthly', stem: `DTR_${s.slice(0, 7)}`,
      doc: buildDtr(c, p), extra: [{ ext: 'xlsx', bytes: await this.dtrXlsx(c, p) }],
    });
  }

  async exportCompleteDtr(): Promise<ExportResult> {
    const all = this.repo.allAttendance();
    if (!all.length) throw new Error('No attendance records yet.');
    const c = await this.docContextWithLogo();
    const p = this.dtrPeriodForRange(all[0].date, all[all.length - 1].date, 'Complete Training Period', 'Complete Training Period');
    return this.exporter.export({
      docType: 'dtr_complete', scopeKey: 'complete', folder: '03_DTR/Complete_Period', stem: 'DTR_Complete_Period',
      doc: buildDtr(c, p), extra: [{ ext: 'xlsx', bytes: await this.dtrXlsx(c, p) }],
    });
  }

  /** Student reference copy at each owner-submitted hour milestone. */
  async exportMilestoneDtr(target: 100 | 250 | 500): Promise<ExportResult> {
    const all = this.repo.allAttendance().filter((a) => a.record_state === 'confirmed');
    let minutes = 0;
    const boundary = all.find((a) => { minutes += a.rendered_minutes; return minutes >= target * 60; });
    if (!boundary || !all.length) throw new Error(`${target} confirmed hours have not been reached yet.`);
    const c = await this.docContextWithLogo();
    const p = this.dtrPeriodForRange(all[0].date, boundary.date, `${target} hours — student copy`, `${target} hours — student copy`);
    return this.exporter.export({
      docType: 'dtr_complete', scopeKey: `milestone:${target}`, folder: `03_DTR/${target}_Hours`, stem: `DTR_${target}_Hours_Student_Copy`,
      doc: buildDtr(c, p), extra: [{ ext: 'xlsx', bytes: await this.dtrXlsx(c, p) }],
    });
  }

  /** One report compiled from all completed weekly journal source records. */
  async exportFinalAccomplishment(): Promise<ExportResult> {
    const weeks = this.weekNumbers().filter((w) => {
      const data = this.data(w);
      return data.days.some((d) => d.isWork && d.confirmed);
    });
    if (!weeks.length) throw new Error('No confirmed training weeks yet.');
    const unfinished = weeks.filter((w) => !this.documentStatus(w).journal.exported || this.documentStatus(w).journal.stale);
    if (unfinished.length) throw new Error(`Export current weekly journals first: Week ${unfinished.join(', ')}.`);
    const c = await this.docContextWithLogo();
    const first = this.data(weeks[0]);
    const doc = buildAccomplishmentReport(c, first, this.drafts(weeks[0]).accomplishment);
    doc.blocks = [
      { t: 'title', text: 'ACCOMPLISHMENT REPORT', subtitle: 'COMPLETE OJT / PRACTICUM PERIOD' },
      { t: 'para', content: `${c.profile.full_name} · ${c.placement.company_name} · ${formatRange(first.start, this.data(weeks[weeks.length - 1]).end)}` },
      ...weeks.flatMap((w) => {
        const data = this.data(w);
        const section = buildAccomplishmentReport(c, data, this.drafts(w).accomplishment);
        return [{ t: 'heading' as const, level: 1 as const, text: `Week ${w} · ${formatRange(data.start, data.end)}` }, ...section.blocks.slice(3, -1)];
      }),
      doc.blocks[doc.blocks.length - 1],
    ];
    doc.footerTitle = 'Accomplishment Report — Complete Period';
    doc.meta.title = doc.footerTitle;
    return this.exporter.export({ docType: 'weekly_accomplishment_report', scopeKey: 'complete', folder: '05_Weekly_Accomplishment_Reports', stem: 'Complete_Accomplishment_Report', doc });
  }

  /** Latest export per weekly doc type with stale detection. */
  documentStatus(week: number): Record<WeeklyDocType, { exported: boolean; stale: boolean; version: number | null; files: Array<{ format: string; rel_path: string; status: string; id: string }> }> {
    const data = this.data(week);
    const fp = weekFingerprint(this.repo, data);
    const res = {} as ReturnType<WeeklyService['documentStatus']>;
    for (const k of Object.keys(DOC_TYPE_KEY) as WeeklyDocType[]) {
      const latest = this.exporter.latest(DOC_TYPE_KEY[k], `week:${week}`, fp);
      res[k] = {
        exported: latest.length > 0,
        stale: latest.some((l) => l.stale),
        version: latest[0]?.version ?? null,
        files: latest.map((l) => ({ format: l.format, rel_path: l.rel_path!, status: l.status, id: l.id })),
      };
    }
    return res;
  }

  /** Weeks whose exported documents no longer match their source records. */
  impactedWeeks(): number[] {
    const weeks = new Set<number>();
    for (const v of this.repo.documentVersions()) {
      const m = /^week:(\d+)$/.exec(v.scope_key);
      if (m) weeks.add(+m[1]);
    }
    return [...weeks].filter((w) => {
      const st = this.documentStatus(w);
      return Object.values(st).some((s) => s.stale);
    });
  }

  // ------------------------------------------------------------ sign-off
  setSignoff(week: number, field: 'student_reviewed_at' | 'student_signed_at' | 'submitted_at' | 'supervisor_reviewed_at' | 'supervisor_signed_at', value: boolean): void {
    this.data(week);
    this.db.run(`UPDATE weekly_periods SET ${field} = ?, updated_at = ? WHERE week_number = ?`, [value ? nowIso() : null, nowIso(), week]);
    const p = this.repo.weeklyPeriod(week)!;
    const status = p.supervisor_signed_at ? 'signed' : p.submitted_at ? 'ready_for_supervisor' : p.student_reviewed_at ? 'student_review' : 'generated';
    this.db.run('UPDATE weekly_periods SET workflow_status = ? WHERE week_number = ?', [status, week]);
    this.repo.audit(`week_${field}`, 'weekly_period', String(week), { value });
  }

  async attachSigned(week: number, name: string, bytes: Uint8Array): Promise<void> {
    const { file } = await this.ws.storeOriginal(`04_Weekly_Training_Journals/${weekFolder(week)}`, `Signed_${name}`, bytes);
    this.db.run('UPDATE weekly_periods SET signed_file_id = ?, updated_at = ? WHERE week_number = ?', [file.id, nowIso(), week]);
    this.repo.audit('week_signed_file', 'weekly_period', String(week), { file: file.rel_path });
  }

  /**
   * One-action weekly closing: verify every day, refresh drafts, export all
   * weekly documents, and mark the week as reviewed by the student. Supervisor
   * sign-off remains a separate, manual state.
   */
  async closeWeek(week: number): Promise<{ ok: boolean; blocking: string[]; warnings: string[]; exported?: Record<WeeklyDocType, ExportResult | undefined> }> {
    const { blocking, warnings } = this.issues(week);
    if (blocking.length) return { ok: false, blocking, warnings };
    const d = this.drafts(week);
    warnings.push(...d.flags);
    const figures = await this.journalFigures(this.data(week));
    if (!figures.length) return { ok: false, blocking: ['Add at least one captioned photo selected for the weekly journal in Evidence.'], warnings };
    const exported = await this.exportWeek(week, ['journal']);
    this.setSignoff(week, 'student_reviewed_at', true);
    return { ok: true, blocking, warnings, exported };
  }
}

