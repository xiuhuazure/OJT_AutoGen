/**
 * Final audit and one-click submission package (V4 §6.6). Every check says
 * what is missing and where to fix it. A requirement can be set to "Not
 * Applicable" only with an explicit reason; nothing is skipped silently.
 * A FINAL package is refused while any required item is missing.
 */
import JSZip from 'jszip';
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { APP_VERSION } from '@/services/filesystem/workspace';
import { buildContext, today } from '@/services/app/context';
import { dayInfo } from '@/services/schedule/engine';
import { eachDate } from '@/services/time/dates';
import { formatHours } from '@/services/time/hours';
import { PartAService } from '@/services/parta/parta';
import { WeeklyService } from '@/services/weekly/weekly';
import { loadSources } from './sources';
import { NarrativeReportService } from './narrative';
import { PortfolioService } from './portfolio';
import { DefenseService } from './defense';
import { CompletionService } from './completion';

export type AuditState = 'ok' | 'warning' | 'missing' | 'na';

export interface AuditItem {
  key: string;
  label: string;
  state: AuditState;
  detail: string;
  /** in-app route where the student fixes it */
  fix: string;
  /** may be marked Not Applicable with a reason */
  allowNA: boolean;
  naReason?: string;
}

export interface AuditResult {
  items: AuditItem[];
  ready: boolean;
  missing: number;
  warnings: number;
  at: string;
}

/** Document types collected into the submission package, with their package folder. */
const PACKAGE_DOCS: Array<{ docType: string; folder: string }> = [
  { docType: 'narrative_report', folder: '01_Narrative_Report' },
  { docType: 'dtr_complete', folder: '02_DTR' },
  { docType: 'dtr_monthly', folder: '02_DTR/Monthly' },
  { docType: 'dtr_weekly', folder: '02_DTR/Weekly' },
  { docType: 'weekly_training_journal', folder: '03_Weekly_Training_Journals' },
  { docType: 'weekly_digest', folder: '03_Weekly_Training_Journals/One-Page_Summaries' },
  { docType: 'weekly_accomplishment_report', folder: '04_Weekly_Accomplishment_Reports' },
  { docType: 'workplace_evidence_report', folder: '05_Workplace_Evidence_Reports' },
  { docType: 'evidence_index', folder: '06_Evidence' },
  { docType: 'portfolio', folder: '07_Practicum_Portfolio' },
  { docType: 'defense_presentation', folder: '08_Final_Defense' },
];

export class FinalAuditService {
  private partA: PartAService;
  private weekly: WeeklyService;
  readonly narrative: NarrativeReportService;
  readonly portfolio: PortfolioService;
  readonly defense: DefenseService;
  readonly completion: CompletionService;

  constructor(private repo: Repo, private ws: WorkspaceService, narrative?: NarrativeReportService) {
    this.partA = new PartAService(repo, ws);
    this.weekly = new WeeklyService(repo, ws);
    this.narrative = narrative ?? new NarrativeReportService(repo, ws);
    this.portfolio = new PortfolioService(repo, ws);
    this.defense = new DefenseService(repo, ws);
    this.completion = new CompletionService(repo, ws);
  }

  naReasons(): Record<string, string> {
    return this.repo.getSetting<Record<string, string>>('final_audit_na', {});
  }

  setNotApplicable(key: string, reason: string | null): void {
    const map = this.naReasons();
    if (reason === null) delete map[key];
    else {
      if (!reason.trim()) throw new Error('"Not Applicable" needs a school-specific reason.');
      map[key] = reason.trim();
    }
    this.repo.setSetting('final_audit_na', map);
    this.repo.audit('final_audit_na', 'final_audit', key, { reason });
  }

  run(): AuditResult {
    const items: AuditItem[] = [];
    const add = (i: Omit<AuditItem, 'allowNA'> & { allowNA?: boolean }) => items.push({ allowNA: false, ...i });
    const ctx = buildContext(this.repo);
    const pl = ctx.placement;
    const src = loadSources(this.repo);

    // 1. Part A
    const pa = this.partA.status();
    add({ key: 'part_a', label: 'Part A official documents uploaded and verified', fix: '/part-a', state: pa.cleared ? (pa.viaOverride ? 'warning' : 'ok') : 'missing', detail: pa.cleared ? (pa.viaOverride ? `Cleared by recorded override; ${pa.pending.length} item(s) still pending.` : `${pa.verified} of ${pa.total} verified or not applicable.`) : `${pa.pending.length} item(s) not verified: ${pa.pending.map((p) => p.name).join(', ')}.` });

    // 2. Dates
    const dateIssues: string[] = [];
    if (!pl?.start_date) dateIssues.push('OJT start date is not set');
    if (pl?.expected_end_date && pl.start_date && pl.expected_end_date < pl.start_date) dateIssues.push('end date is before the start date');
    if (src.firstDay && pl?.start_date && src.firstDay < pl.start_date) dateIssues.push('a confirmed day is before the start date');
    if (src.lastDay && pl?.expected_end_date && src.lastDay > pl.expected_end_date) dateIssues.push('a confirmed day is after the expected end date');
    add({ key: 'dates', label: 'OJT start/end dates consistent', fix: '/settings?tab=placement', state: dateIssues.length ? 'missing' : 'ok', detail: dateIssues.length ? `${dateIssues.join('; ')}.` : `${src.firstDay ?? '—'} to ${src.lastDay ?? '—'}.` });

    // 3. Hours
    const enough = src.approvedHours >= src.requiredHours;
    add({ key: 'hours', label: 'Required hours match the approved DTR total', fix: '/calendar', state: enough ? 'ok' : 'missing', detail: `${formatHours(src.approvedHours)} of ${formatHours(src.requiredHours)} approved hours${enough ? '' : ` (${formatHours(src.requiredHours - src.approvedHours)} remaining)`}.` });

    // 4. Reporting periods accounted for
    const t = today(this.repo);
    const open: string[] = [];
    if (pl?.start_date) for (const d of eachDate(pl.start_date, t < (pl.expected_end_date ?? t) ? t : pl.expected_end_date ?? t)) if (dayInfo(ctx, d).overdue) open.push(d);
    add({ key: 'periods', label: 'All reporting periods accounted for', fix: '/journal/daily', state: open.length ? 'missing' : 'ok', detail: open.length ? `${open.length} past workday(s) without confirmed attendance and journal: ${open.slice(0, 5).join(', ')}${open.length > 5 ? '…' : ''}.` : 'Every past workday is confirmed or recorded as non-working.' });

    // 5–9. Weekly documents and reviews
    const weeks = src.weeks.map((w) => w.week);
    const status = new Map(weeks.map((w) => [w, this.weekly.documentStatus(w)]));
    const docCheck = (key: string, label: string, k: 'dtr' | 'journal' | 'accomplishment') => {
      const missing = weeks.filter((w) => !status.get(w)![k].exported);
      const stale = weeks.filter((w) => status.get(w)![k].stale);
      add({ key, label, fix: '/reports', state: !weeks.length || missing.length ? 'missing' : stale.length ? 'warning' : 'ok', detail: !weeks.length ? 'No confirmed weeks yet.' : missing.length ? `Not generated for Week ${missing.join(', ')}.` : stale.length ? `Out of date for Week ${stale.join(', ')} (records changed after export).` : `All ${weeks.length} week(s) generated.` });
    };
    docCheck('journals', 'Weekly Training Journals generated', 'journal');
    const finalReport = this.repo.documentVersions().some((v) => v.doc_type === 'weekly_accomplishment_report' && v.scope_key === 'complete');
    add({ key: 'accomplishments', label: 'Complete-period Accomplishment Report generated', fix: '/reports?tab=accomplishment', state: finalReport ? 'ok' : 'missing', detail: finalReport ? 'One complete-period report generated.' : 'Compile once after all weekly journals are ready.' });
    const periods = new Map(this.repo.weeklyPeriods().map((p) => [p.week_number, p]));
    const notReviewed = weeks.filter((w) => !periods.get(w)?.student_reviewed_at);
    add({ key: 'student_review', label: 'Student review recorded', fix: '/reports', state: notReviewed.length ? 'missing' : 'ok', detail: notReviewed.length ? `Week ${notReviewed.join(', ')} not reviewed.` : 'All weeks reviewed.' });
    const unsigned = weeks.filter((w) => !periods.get(w)?.supervisor_signed_at);
    add({ key: 'supervisor', label: 'Supervisor review/signatures tracked', fix: '/reports?tab=review', allowNA: true, state: unsigned.length ? 'missing' : 'ok', detail: unsigned.length ? `No supervisor sign-off recorded for Week ${unsigned.join(', ')}.` : 'All weeks signed.' });

    // 10. Evidence organized
    const task = this.repo.evidence({ scope: 'task' });
    const unlinked = task.filter((e) => !e.related_date);
    add({ key: 'evidence', label: 'Workplace/task evidence organized', fix: '/evidence', allowNA: true, state: !task.length ? 'missing' : unlinked.length ? 'warning' : 'ok', detail: !task.length ? 'No task evidence recorded.' : unlinked.length ? `${unlinked.length} item(s) have no related date.` : `${task.length} task evidence item(s); ${this.repo.workplaceEvents().length} workplace event(s).` });

    // 11. Company evaluation and completion
    for (const kind of ['company_evaluation', 'certificate_of_completion'] as const) {
      const d = this.completion.get(kind);
      add({
        key: kind, label: kind === 'company_evaluation' ? 'Company Evaluation uploaded' : 'Certificate of Completion uploaded', fix: '/final?tab=completion', allowNA: true,
        state: d.status === 'complete_signed' ? 'ok' : d.file_id ? 'warning' : 'missing',
        detail: d.status === 'complete_signed' ? `Received ${d.received_date ?? ''}, signed.` : d.file_id ? 'Uploaded; confirm it is complete and signed.' : d.status === 'requested' ? `Requested ${d.requested_at ?? ''}; not yet received.` : 'Not yet requested or uploaded.',
      });
    }

    // 12–13. Narrative report and appendices
    const nc = this.narrative.completeness();
    const exported = this.repo.documentVersions({ docType: 'narrative_report' }).length > 0;
    add({ key: 'narrative', label: 'Narrative report chapters complete', fix: '/final?tab=narrative', state: nc.missing.length ? 'missing' : !exported ? 'warning' : 'ok', detail: nc.missing.length ? `${nc.done} of ${nc.total} sections approved. Next: ${nc.missing.slice(0, 3).map((m) => `${m.title} (${m.reason})`).join('; ')}.` : exported ? 'All sections approved and exported.' : 'All sections approved; export the report.' });
    const emptyApps = this.narrative.appendixIndex().filter((a) => !a.items.length);
    add({ key: 'appendices', label: 'Appendices present', fix: '/final?tab=narrative', allowNA: true, state: emptyApps.length ? 'warning' : 'ok', detail: emptyApps.length ? `Empty: ${emptyApps.map((a) => `${a.letter} (${a.title})`).join(', ')}.` : 'All appendices have documents.' });

    // 14. Portfolio + 16. confidentiality
    const sel = this.portfolio.selection();
    const pReviewed = this.portfolio.privacyReviewCurrent();
    add({ key: 'portfolio', label: 'Portfolio selected and reviewed', fix: '/final?tab=portfolio', allowNA: true, state: !sel.evidence.length && !sel.events.length ? 'missing' : !this.repo.documentVersions({ docType: 'portfolio' }).length ? 'warning' : 'ok', detail: `${sel.evidence.length} evidence item(s) and ${sel.events.length} workplace event(s) selected.` });
    const blockers = this.portfolio.review().filter((i) => i.severity === 'blocker');
    add({ key: 'confidentiality', label: 'Confidential data review completed', fix: '/final?tab=portfolio', state: blockers.length ? 'missing' : pReviewed ? 'ok' : 'missing', detail: blockers.length ? `${blockers.length} blocking privacy item(s).` : pReviewed ? 'Privacy review confirmed for the current selection.' : 'Confirm the privacy/confidentiality review.' });

    // 15. Defense
    const slides = this.defense.slides();
    const dIssues = this.defense.check();
    add({ key: 'defense', label: 'Defense presentation generated and reviewed', fix: '/defense', allowNA: true, state: !slides.length ? 'missing' : dIssues.length || !this.repo.documentVersions({ docType: 'defense_presentation' }).length ? 'warning' : 'ok', detail: !slides.length ? 'Slide outline not generated.' : dIssues.length ? `${dIssues.length} slide issue(s), e.g. ${dIssues[0].title}: ${dIssues[0].message}` : 'Reviewed and exported.' });

    // 17. Backup
    const last = this.repo.db.get<{ at: string; verified: number }>(`SELECT at, verified FROM backup_history WHERE kind='database' ORDER BY at DESC LIMIT 1`);
    const lastChange = this.repo.db.scalar<string>('SELECT MAX(at) FROM audit_logs') ?? '';
    add({ key: 'backup', label: 'Latest backup verified', fix: '/files?tab=backups', state: !last ? 'missing' : !last.verified ? 'missing' : last.at < lastChange.slice(0, 10) ? 'warning' : 'ok', detail: !last ? 'No backup yet.' : last.verified ? `Last verified backup ${last.at.slice(0, 16).replace('T', ' ')}.` : 'Last backup failed verification.' });

    const na = this.naReasons();
    for (const i of items) if (i.allowNA && na[i.key] && i.state !== 'ok') Object.assign(i, { state: 'na' as const, naReason: na[i.key] });
    const missing = items.filter((i) => i.state === 'missing').length;
    return { items, ready: missing === 0, missing, warnings: items.filter((i) => i.state === 'warning').length, at: nowIso() };
  }

  packages() {
    return this.repo.db.all<{ id: string; version: number; kind: string; file_id: string; created_at: string }>('SELECT id, version, kind, file_id, created_at FROM final_packages ORDER BY created_at DESC');
  }

  /**
   * Build the submission ZIP. 'draft' is always allowed (clearly labelled);
   * 'final' requires a passing audit.
   */
  async buildPackage(kind: 'draft' | 'final'): Promise<{ relPath: string; files: number; audit: AuditResult }> {
    const audit = this.run();
    if (kind === 'final' && !audit.ready) throw new Error(`The final package needs every required item: ${audit.items.filter((i) => i.state === 'missing').map((i) => i.label).join('; ')}.`);
    const zip = new JSZip();
    const manifest: Array<{ path: string; source: string; sha256: string; size: number }> = [];
    const addFile = async (zipPath: string, rel: string) => {
      const f = this.repo.fileByPath(rel);
      const bytes = await this.ws.readFile(rel).catch(() => null);
      if (!bytes) return;
      zip.file(zipPath, bytes);
      manifest.push({ path: zipPath, source: rel, sha256: f?.sha256 ?? '', size: bytes.byteLength });
    };
    // latest version of every generated document (all formats of that version)
    for (const { docType, folder } of PACKAGE_DOCS) {
      const byScope = new Map<string, number>();
      const versions = this.repo.documentVersions({ docType });
      for (const v of versions) byScope.set(v.scope_key, Math.max(byScope.get(v.scope_key) ?? 0, v.version));
      for (const v of versions) {
        if (v.version !== byScope.get(v.scope_key)) continue;
        const f = this.repo.file(v.file_id);
        if (f) await addFile(`${folder}/${f.rel_path.split('/').pop()}`, f.rel_path);
      }
    }
    // original uploaded documents (never recreated)
    for (const r of this.partA.list()) for (const d of r.documents.filter((x: { is_current: number | boolean }) => !!x.is_current)) await addFile(`09_Official_Documents/Part_A/${r.folder}/${d.rel_path.split('/').pop()}`, d.rel_path);
    for (const c of this.completion.list()) if (c.rel_path) await addFile(`09_Official_Documents/${c.doc_kind === 'company_evaluation' ? 'Company_Evaluation' : 'Certificate_of_Completion'}/${c.rel_path.split('/').pop()}`, c.rel_path);
    for (const p of this.repo.weeklyPeriods()) if (p.signed_file_id) {
      const f = this.repo.file(p.signed_file_id);
      if (f) await addFile(`09_Official_Documents/Signed_Weekly_Documents/${f.rel_path.split('/').pop()}`, f.rel_path);
    }
    // selected, non-confidential evidence
    for (const e of this.portfolio.selection().evidence)
      if (e.rel_path && e.confidentiality !== 'confidential' && e.people_permission !== 'not_confirmed') await addFile(`10_Selected_Evidence/${e.scope}/${e.rel_path.split('/').pop()}`, e.rel_path);

    const folder = kind === 'final' ? '12_Final_Submission_Packages/Final' : '12_Final_Submission_Packages/Drafts';
    const stem = kind === 'final' ? 'OJT_Final_Submission_Package' : 'OJT_DRAFT_Submission_Package';
    const version = await this.ws.nextVersionFor(folder, stem);
    const profile = this.repo.profile();
    const header = {
      package: kind === 'final' ? 'FINAL' : 'DRAFT — not for submission',
      version, created_at: nowIso(), app_version: APP_VERSION,
      student: profile?.full_name ?? '', company: this.repo.placement()?.company_name ?? '',
      demo_data: !!this.repo.getSetting('demo_mode', false),
    };
    zip.file('Export_Manifest.json', JSON.stringify({ ...header, files: manifest }, null, 2));
    zip.file('Final_Audit.json', JSON.stringify(audit, null, 2));
    zip.file('README.txt', [
      `OJT AutoGen submission package (${header.package}), version ${version}`,
      `Created ${header.created_at}${header.demo_data ? '\nDEMO DATA — this package contains sample data, not real student records.' : ''}`,
      '', 'Folders:', ...[...new Set(manifest.map((m) => m.path.split('/')[0]))].map((f) => `  ${f}/`),
      '', 'Export_Manifest.json lists every file with its source path and SHA-256 checksum.',
      'Final_Audit.json is the audit snapshot taken when this package was built.',
    ].join('\n'));
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const rel = `${folder}/${this.ws.versionedName(stem, version, 'zip')}`;
    const f = await this.ws.writeFile(rel, bytes, 'generated');
    this.repo.db.run('INSERT INTO final_packages (id, version, kind, file_id, manifest, audit_snapshot, created_at) VALUES (?,?,?,?,?,?,?)', [uuid(), version, kind, f.id, JSON.stringify(manifest), JSON.stringify(audit), nowIso()]);
    this.repo.audit('final_package_built', 'final_package', rel, { kind, files: manifest.length });
    return { relPath: rel, files: manifest.length, audit };
  }
}
