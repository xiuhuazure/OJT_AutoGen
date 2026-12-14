import type { Db } from './sqlite';
import { nowIso, uuid } from './sqlite';
import type {
  AISettings, AttendanceRecord, AttendanceStatusDef, CalendarEvent, DailyActivity, DailyLog, DocumentFormatSettings,
  DocumentVersion, EvidenceCadenceSettings, EvidenceItem, PartARequirement, Placement, QuietHours, Schedule,
  ScheduleException, StoredFile, StudentProfile, WeeklyPeriod, WorkplaceEvent, WorkplaceImage, WorkspaceSettings,
  WritingPreferences,
} from '@/types/domain';
import type { ISODate } from '@/services/time/dates';

const bool = (v: unknown) => v === 1 || v === true;
const json = <T,>(v: unknown, fallback: T): T => {
  if (typeof v !== 'string' || !v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

export const DEFAULT_ATTENDANCE_STATUSES: AttendanceStatusDef[] = [
  { key: 'present', label: 'Present', countsHours: true, requiresTimes: true, requiresJournal: true, nonWorking: false },
  { key: 'half_day', label: 'Half-day', countsHours: true, requiresTimes: true, requiresJournal: true, nonWorking: false },
  { key: 'remote_work', label: 'Remote Work', countsHours: true, requiresTimes: true, requiresJournal: true, nonWorking: false },
  { key: 'training_seminar', label: 'Training / Seminar', countsHours: true, requiresTimes: true, requiresJournal: true, nonWorking: false },
  { key: 'absent', label: 'Absent', countsHours: false, requiresTimes: false, requiresJournal: false, nonWorking: true },
  { key: 'holiday', label: 'Holiday', countsHours: false, requiresTimes: false, requiresJournal: false, nonWorking: true },
  { key: 'approved_leave', label: 'Approved Leave', countsHours: false, requiresTimes: false, requiresJournal: false, nonWorking: true },
  { key: 'rest_day', label: 'Rest Day', countsHours: false, requiresTimes: false, requiresJournal: false, nonWorking: true },
  { key: 'suspension', label: 'Suspension', countsHours: false, requiresTimes: false, requiresJournal: false, nonWorking: true },
  { key: 'other', label: 'Other', countsHours: false, requiresTimes: false, requiresJournal: false, nonWorking: true },
];

export const DEFAULT_DOCUMENT_FORMAT: DocumentFormatSettings = {
  paper: 'A4',
  marginInches: 1,
  bodyFont: 'Tahoma',
  bodySize: 12,
  lineSpacing: 1.5,
  journalLineSpacing: 1.15,
  firstLineIndent: true,
  justify: true,
  institutionHeader: 'PHINMA UPang College Urdaneta\nCollege of Information Technology Education (CITE)',
  logoFileId: null,
  accent: '#26365C',
  journalVariant: 'detailed',
};

export const DEFAULT_AI: AISettings = {
  enabled: false,
  provider: 'none',
  model: '',
  baseUrl: '',
  consentAt: null,
  secretRef: 'ojt-autogen/ai-api-key',
};

export const PART_A_DEFAULTS = [
  { req_key: 'endorsement_letter', name: 'Endorsement Letter', folder: 'Endorsement_Letter' },
  { req_key: 'moa_acceptance', name: 'MOA / Company Acceptance', folder: 'MOA_and_Company_Acceptance' },
  { req_key: 'cv_resume', name: 'CV and Resume', folder: 'CV_and_Resume' },
  { req_key: 'pre_ojt_orientation', name: 'Pre-OJT Orientation Form', folder: 'Pre_OJT_Orientation_Form' },
];

export const DAILY_CHECKLIST_DEFAULTS = [
  { item_key: 'attendance', label: 'Confirm attendance status', required: 1 },
  { item_key: 'times', label: 'Enter actual time in, time out, and break', required: 1 },
  { item_key: 'notes', label: 'Record what happened today', required: 1 },
  { item_key: 'facts', label: 'Review the organized activity details', required: 1 },
  { item_key: 'narrative', label: 'Review the first-person Journal Narrative', required: 1 },
  { item_key: 'confirm', label: 'Confirm and save the daily record', required: 1 },
  { item_key: 'evidence', label: 'Attach task evidence', required: 0 },
];

export const WEEKLY_CHECKLIST_DEFAULTS = [
  { item_key: 'dates_accounted', label: 'All scheduled dates accounted for', required: 1 },
  { item_key: 'logs_confirmed', label: 'Daily logs confirmed for actual workdays', required: 1 },
  { item_key: 'dtr_valid', label: 'DTR calculated and validated', required: 1 },
  { item_key: 'journal_generated', label: 'Weekly Training Journal generated', required: 1 },
  { item_key: 'reflection_reviewed', label: 'Weekly summary and reflection reviewed', required: 1 },
  { item_key: 'digest_generated', label: 'Optional one-page summary', required: 0 },
  { item_key: 'accomplishment_generated', label: 'Final accomplishment report (after all journals)', required: 0 },
  { item_key: 'task_evidence', label: 'Daily task evidence organized', required: 0 },
  { item_key: 'workplace_evidence', label: 'Workplace evidence reviewed for its cadence', required: 0 },
  { item_key: 'files_saved', label: 'Generated files saved to the local workspace', required: 1 },
  { item_key: 'student_review', label: 'Student review recorded', required: 1 },
  { item_key: 'supervisor_signoff', label: 'Supervisor submission and sign-off tracked', required: 0 },
];

export const REMINDER_DEFAULTS = [
  { category: 'daily_log', local_time: '17:30', offset_minutes: 30 },
  { category: 'daily_followup', local_time: '18:30', offset_minutes: 60 },
  { category: 'weekly_closing', local_time: '17:45', offset_minutes: 45 },
  { category: 'workplace_evidence', local_time: '09:00', offset_minutes: 0 },
  { category: 'supervisor_followup', local_time: '09:00', offset_minutes: 0, interval_days: 3 },
  { category: 'final_compilation', local_time: '09:00', offset_minutes: 0, interval_days: 7 },
  { category: 'pending_leave', local_time: '09:00', offset_minutes: 0 },
];

export class Repo {
  constructor(public db: Db) {}

  // ---------------- reference data ----------------
  ensureReferenceData(): void {
    const db = this.db;
    db.tx(() => {
      if (!this.getSetting('journal_visual_style_v2', false)) {
        const format = this.documentFormat();
        this.setSetting('document_format', { ...format, bodyFont: 'Tahoma', institutionHeader: format.institutionHeader.trim() || DEFAULT_DOCUMENT_FORMAT.institutionHeader });
        this.setSetting('journal_visual_style_v2', true);
      }
      const now = nowIso();
      PART_A_DEFAULTS.forEach((r, i) =>
        db.run(
          `INSERT OR IGNORE INTO part_a_requirements (id, req_key, name, folder, sort, updated_at) VALUES (?,?,?,?,?,?)`,
          [uuid(), r.req_key, r.name, r.folder, i, now],
        ),
      );
      DAILY_CHECKLIST_DEFAULTS.forEach((c, i) =>
        db.run(`INSERT OR IGNORE INTO checklist_templates (id, scope, item_key, label, required, sort) VALUES (?,?,?,?,?,?)`, [uuid(), 'daily', c.item_key, c.label, c.required, i]),
      );
      WEEKLY_CHECKLIST_DEFAULTS.forEach((c, i) =>
        db.run(`INSERT OR IGNORE INTO checklist_templates (id, scope, item_key, label, required, sort) VALUES (?,?,?,?,?,?)`, [uuid(), 'weekly', c.item_key, c.label, c.required, i]),
      );
      REMINDER_DEFAULTS.forEach((r) =>
        db.run(
          `INSERT OR IGNORE INTO reminder_settings (category, enabled, desktop, email, local_time, offset_minutes, interval_days, updated_at) VALUES (?,?,?,?,?,?,?,?)`,
          [r.category, 1, 1, 0, r.local_time, r.offset_minutes, (r as { interval_days?: number }).interval_days ?? 3, now],
        ),
      );
      db.run(`INSERT OR IGNORE INTO writing_preferences (id, updated_at) VALUES (1, ?)`, [now]);
      db.run(`INSERT OR IGNORE INTO email_provider_settings (id, updated_at) VALUES (1, ?)`, [now]);
      for (const k of ['company_evaluation', 'certificate_of_completion']) {
        db.run(`INSERT OR IGNORE INTO company_evaluations (id, doc_kind, updated_at) VALUES (?,?,?)`, [uuid(), k, now]);
      }
    });
  }

  // ---------------- settings ----------------
  getSetting<T>(key: string, fallback: T): T {
    const row = this.db.get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [key]);
    if (!row) return fallback;
    const v = json<T>(row.value, fallback);
    return v && typeof v === 'object' && !Array.isArray(v) && fallback && typeof fallback === 'object' ? { ...fallback, ...v } : v;
  }

  setSetting(key: string, value: unknown): void {
    this.db.run(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), nowIso()],
    );
  }

  workspace(): WorkspaceSettings | null {
    return this.getSetting<WorkspaceSettings | null>('workspace', null);
  }
  documentFormat(): DocumentFormatSettings {
    return this.getSetting('document_format', DEFAULT_DOCUMENT_FORMAT);
  }
  aiSettings(): AISettings {
    return this.getSetting('ai', DEFAULT_AI);
  }
  evidenceCadence(): EvidenceCadenceSettings {
    return this.getSetting('evidence_cadence', { cadence: 'monthly', customEveryDays: 14, dailyEvidenceRequired: false } as EvidenceCadenceSettings);
  }
  quietHours(): QuietHours {
    return this.getSetting('quiet_hours', { enabled: true, start: '21:00', end: '07:00' } as QuietHours);
  }
  attendanceStatuses(): AttendanceStatusDef[] {
    return this.getSetting('attendance_statuses', DEFAULT_ATTENDANCE_STATUSES);
  }
  statusDef(key: string): AttendanceStatusDef {
    return this.attendanceStatuses().find((s) => s.key === key) ?? DEFAULT_ATTENDANCE_STATUSES.find((s) => s.key === 'other')!;
  }
  partAOverride(): { enabled: boolean; reason: string; at: string | null } {
    return this.getSetting('part_a_override', { enabled: false, reason: '', at: null });
  }

  // ---------------- audit ----------------
  audit(action: string, entity: string, entityId = '', detail: Record<string, unknown> = {}, actor = 'student'): void {
    this.db.run(`INSERT INTO audit_logs (id, at, actor, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?,?)`, [
      uuid(), nowIso(), actor, action, entity, entityId, JSON.stringify(detail),
    ]);
  }

  auditFor(entity: string, entityId: string) {
    return this.db.all<{ at: string; action: string; actor: string; detail: string }>(
      'SELECT at, action, actor, detail FROM audit_logs WHERE entity = ? AND entity_id = ? ORDER BY at DESC',
      [entity, entityId],
    );
  }

  // ---------------- profile / placement ----------------
  profile(): StudentProfile | null {
    return this.db.get<StudentProfile>('SELECT * FROM student_profiles LIMIT 1') ?? null;
  }

  saveProfile(p: Omit<StudentProfile, 'id'> & { id?: string }): StudentProfile {
    const existing = this.profile();
    const now = nowIso();
    if (existing) {
      this.db.run(
        `UPDATE student_profiles SET full_name=?, degree_program=?, institution=?, department=?, year_section=?, student_email=?, updated_at=? WHERE id=?`,
        [p.full_name.trim(), p.degree_program.trim(), p.institution.trim(), p.department.trim(), p.year_section.trim(), p.student_email.trim(), now, existing.id],
      );
    } else {
      this.db.run(
        `INSERT INTO student_profiles (id, full_name, degree_program, institution, department, year_section, student_email, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        [uuid(), p.full_name.trim(), p.degree_program.trim(), p.institution.trim(), p.department.trim(), p.year_section.trim(), p.student_email.trim(), now, now],
      );
    }
    this.audit('save', 'student_profile');
    return this.profile()!;
  }

  placement(): Placement | null {
    return this.db.get<Placement>('SELECT * FROM ojt_placements LIMIT 1') ?? null;
  }

  savePlacement(p: Omit<Placement, 'id'>): Placement {
    if (!(p.required_hours > 0)) throw new Error('Required hours must be greater than zero.');
    const existing = this.placement();
    const now = nowIso();
    const vals = [
      p.company_name.trim(), p.company_address.trim(), p.assigned_department.trim(), p.position_title.trim(), p.supervisor_name.trim(),
      p.supervisor_designation.trim() || 'Training Supervisor', p.required_hours, p.start_date, p.expected_end_date,
    ];
    if (existing) {
      this.db.run(
        `UPDATE ojt_placements SET company_name=?, company_address=?, assigned_department=?, position_title=?, supervisor_name=?, supervisor_designation=?, required_hours=?, start_date=?, expected_end_date=?, updated_at=? WHERE id=?`,
        [...vals, now, existing.id],
      );
    } else {
      this.db.run(
        `INSERT INTO ojt_placements (company_name, company_address, assigned_department, position_title, supervisor_name, supervisor_designation, required_hours, start_date, expected_end_date, created_at, updated_at, id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [...vals, now, now, uuid()],
      );
    }
    this.audit('save', 'placement');
    return this.placement()!;
  }

  // ---------------- schedules ----------------
  private mapSchedule(r: any): Schedule {
    return { ...r, allow_overnight: bool(r.allow_overnight), pattern: json(r.weekday_pattern, {}) };
  }

  schedules(): Schedule[] {
    return this.db.all('SELECT * FROM ojt_schedules ORDER BY effective_from ASC, version ASC').map((r) => this.mapSchedule(r));
  }

  /**
   * Add a schedule version effective from a date. Earlier versions are closed
   * the day before; confirmed attendance is never rewritten.
   */
  addScheduleVersion(s: Omit<Schedule, 'id' | 'version' | 'effective_to'>): Schedule {
    return this.db.tx(() => {
      const version = (this.db.scalar<number>('SELECT MAX(version) FROM ojt_schedules') ?? 0) + 1;
      // Versions starting on/after the new effective date are superseded entirely.
      this.db.run('DELETE FROM ojt_schedules WHERE effective_from >= ?', [s.effective_from]);
      // Close the version that was in force so it ends the day before.
      const d = new Date(`${s.effective_from}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      const dayBefore = d.toISOString().slice(0, 10);
      this.db.run('UPDATE ojt_schedules SET effective_to = ? WHERE effective_to IS NULL OR effective_to >= ?', [dayBefore, s.effective_from]);
      const id = uuid();
      this.db.run(
        `INSERT INTO ojt_schedules (id, version, effective_from, effective_to, timezone, week_starts_on, allow_overnight, weekday_pattern, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, version, s.effective_from, null, s.timezone, s.week_starts_on, s.allow_overnight ? 1 : 0, JSON.stringify(s.pattern), s.note ?? '', nowIso()],
      );
      this.audit('schedule_version', 'ojt_schedule', id, { effective_from: s.effective_from, version });
      return this.mapSchedule(this.db.get('SELECT * FROM ojt_schedules WHERE id = ?', [id]));
    });
  }

  // ---------------- exceptions & events ----------------
  private mapException(r: any): ScheduleException {
    return { ...r, affects_expected_workday: bool(r.affects_expected_workday) };
  }

  exceptions(includeArchived = false): ScheduleException[] {
    return this.db
      .all(`SELECT * FROM schedule_exceptions ${includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY start_date`)
      .map((r) => this.mapException(r));
  }

  exception(id: string): ScheduleException | null {
    const r = this.db.get('SELECT * FROM schedule_exceptions WHERE id = ?', [id]);
    return r ? this.mapException(r) : null;
  }

  insertException(e: Omit<ScheduleException, 'id' | 'created_at' | 'updated_at'>): ScheduleException {
    if (e.end_date < e.start_date) throw new Error('End date must be on or after the start date.');
    const id = uuid();
    const now = nowIso();
    this.db.run(
      `INSERT INTO schedule_exceptions (id, exception_type, title, start_date, end_date, reason, approval_status, source_type, recurrence, linked_file_id, affects_expected_workday, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, e.exception_type, e.title.trim(), e.start_date, e.end_date, e.reason, e.approval_status, e.source_type, e.recurrence, e.linked_file_id, e.affects_expected_workday ? 1 : 0, now, now],
    );
    this.audit('create', 'schedule_exception', id, { ...e });
    return this.exception(id)!;
  }

  updateException(id: string, patch: Partial<ScheduleException>): void {
    const cur = this.exception(id);
    if (!cur) throw new Error('Exception not found');
    const next = { ...cur, ...patch };
    if (next.end_date < next.start_date) throw new Error('End date must be on or after the start date.');
    this.db.run(
      `UPDATE schedule_exceptions SET exception_type=?, title=?, start_date=?, end_date=?, reason=?, approval_status=?, recurrence=?, linked_file_id=?, affects_expected_workday=?, updated_at=? WHERE id=?`,
      [next.exception_type, next.title, next.start_date, next.end_date, next.reason, next.approval_status, next.recurrence, next.linked_file_id, next.affects_expected_workday ? 1 : 0, nowIso(), id],
    );
    this.audit('update', 'schedule_exception', id, { before: cur, after: next });
  }

  archiveException(id: string): void {
    this.db.run('UPDATE schedule_exceptions SET archived_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
    this.audit('archive', 'schedule_exception', id);
  }

  events(): CalendarEvent[] {
    return this.db.all<any>('SELECT * FROM calendar_events WHERE archived_at IS NULL ORDER BY start_date').map((r) => ({ ...r, all_day: bool(r.all_day) }));
  }

  insertEvent(e: Omit<CalendarEvent, 'id' | 'status'> & { status?: string }): CalendarEvent {
    if (e.end_date < e.start_date) throw new Error('End date must be on or after the start date.');
    const id = uuid();
    const now = nowIso();
    this.db.run(
      `INSERT INTO calendar_events (id, title, event_type, start_date, end_date, start_time, end_time, all_day, description, source_type, source_record_id, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, e.title.trim(), e.event_type, e.start_date, e.end_date, e.start_time, e.end_time, e.all_day ? 1 : 0, e.description, e.source_type, e.source_record_id, e.status ?? 'scheduled', now, now],
    );
    this.audit('create', 'calendar_event', id, { title: e.title, type: e.event_type });
    return this.events().find((x) => x.id === id)!;
  }

  archiveEvent(id: string): void {
    this.db.run('UPDATE calendar_events SET archived_at = ? WHERE id = ?', [nowIso(), id]);
    this.audit('archive', 'calendar_event', id);
  }

  // ---------------- attendance ----------------
  private mapAttendance(r: any): AttendanceRecord {
    return { ...r, overtime_approved: bool(r.overtime_approved), breaks: json(r.breaks, []), sessions: json(r.sessions, []) };
  }

  attendance(date: ISODate): AttendanceRecord | null {
    const r = this.db.get('SELECT * FROM attendance_records WHERE date = ?', [date]);
    return r ? this.mapAttendance(r) : null;
  }

  attendanceRange(start: ISODate, end: ISODate): AttendanceRecord[] {
    return this.db.all('SELECT * FROM attendance_records WHERE date >= ? AND date <= ? ORDER BY date', [start, end]).map((r) => this.mapAttendance(r));
  }

  allAttendance(): AttendanceRecord[] {
    return this.db.all('SELECT * FROM attendance_records ORDER BY date').map((r) => this.mapAttendance(r));
  }

  // ---------------- daily logs ----------------
  private mapLog(r: any): DailyLog {
    return { ...r, review_flags: json(r.review_flags, []), follow_up_questions: json(r.follow_up_questions, []) };
  }

  dailyLog(date: ISODate): DailyLog | null {
    const r = this.db.get('SELECT * FROM daily_logs WHERE date = ?', [date]);
    return r ? this.mapLog(r) : null;
  }

  dailyLogById(id: string): DailyLog | null {
    const r = this.db.get('SELECT * FROM daily_logs WHERE id = ?', [id]);
    return r ? this.mapLog(r) : null;
  }

  dailyLogsRange(start: ISODate, end: ISODate): DailyLog[] {
    return this.db.all('SELECT * FROM daily_logs WHERE date >= ? AND date <= ? ORDER BY date', [start, end]).map((r) => this.mapLog(r));
  }

  allDailyLogs(): DailyLog[] {
    return this.db.all('SELECT * FROM daily_logs ORDER BY date').map((r) => this.mapLog(r));
  }

  activities(dailyLogId: string): DailyActivity[] {
    return this.db
      .all<any>('SELECT * FROM daily_activities WHERE daily_log_id = ? ORDER BY sort', [dailyLogId])
      .map((r) => ({ ...r, no_problem_confirmed: bool(r.no_problem_confirmed) }));
  }

  activitiesRange(start: ISODate, end: ISODate): Array<DailyActivity & { date: ISODate }> {
    return this.db
      .all<any>(
        `SELECT a.*, l.date AS date FROM daily_activities a JOIN daily_logs l ON l.id = a.daily_log_id WHERE l.date >= ? AND l.date <= ? ORDER BY l.date, a.sort`,
        [start, end],
      )
      .map((r) => ({ ...r, no_problem_confirmed: bool(r.no_problem_confirmed) }));
  }

  narrativeVersions(dailyLogId: string) {
    return this.db.all<{ id: string; kind: string; narrative: string; reflection: string; source: string; provider: string; model: string; created_at: string }>(
      'SELECT * FROM daily_narrative_versions WHERE daily_log_id = ? ORDER BY created_at DESC',
      [dailyLogId],
    );
  }

  addNarrativeVersion(dailyLogId: string, kind: string, narrative: string, reflection: string, source = '', provider = '', model = ''): void {
    this.db.run(
      `INSERT INTO daily_narrative_versions (id, daily_log_id, kind, narrative, reflection, source, provider, model, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [uuid(), dailyLogId, kind, narrative, reflection, source, provider, model, nowIso()],
    );
  }

  writingPreferences(): WritingPreferences {
    return this.db.get<WritingPreferences>('SELECT * FROM writing_preferences WHERE id = 1')!;
  }

  saveWritingPreferences(p: WritingPreferences): void {
    this.db.run(`UPDATE writing_preferences SET detail_level=?, tone=?, formality=?, point_of_view=?, tense=?, updated_at=? WHERE id = 1`, [
      p.detail_level, p.tone, p.formality, p.point_of_view, p.tense, nowIso(),
    ]);
  }

  // ---------------- files & evidence ----------------
  insertFile(f: Omit<StoredFile, 'id' | 'created_at' | 'archived_at' | 'status'>): StoredFile {
    const id = uuid();
    this.db.run(
      `INSERT INTO stored_files (id, rel_path, original_name, size, mime, sha256, origin, created_at) VALUES (?,?,?,?,?,?,?,?)`,
      [id, f.rel_path, f.original_name, f.size, f.mime, f.sha256, f.origin, nowIso()],
    );
    return this.file(id)!;
  }

  file(id: string): StoredFile | null {
    return this.db.get<StoredFile>('SELECT * FROM stored_files WHERE id = ?', [id]) ?? null;
  }

  fileByPath(rel: string): StoredFile | null {
    return this.db.get<StoredFile>('SELECT * FROM stored_files WHERE rel_path = ?', [rel]) ?? null;
  }

  allFiles(): StoredFile[] {
    return this.db.all<StoredFile>('SELECT * FROM stored_files ORDER BY created_at DESC');
  }

  filesBySha(sha: string): StoredFile[] {
    return this.db.all<StoredFile>('SELECT * FROM stored_files WHERE sha256 = ? AND archived_at IS NULL', [sha]);
  }

  private mapEvidence(r: any): EvidenceItem {
    return {
      ...r,
      narration_confirmed: bool(r.narration_confirmed),
      portfolio_approved: bool(r.portfolio_approved),
      include_in_journal: bool(r.include_in_journal),
    };
  }

  evidence(filter: { scope?: string; start?: ISODate; end?: ISODate; includeArchived?: boolean } = {}): EvidenceItem[] {
    const where: string[] = [];
    const params: any[] = [];
    if (!filter.includeArchived) where.push('e.archived_at IS NULL');
    if (filter.scope) {
      where.push('e.scope = ?');
      params.push(filter.scope);
    }
    if (filter.start) {
      where.push('e.related_date >= ?');
      params.push(filter.start);
    }
    if (filter.end) {
      where.push('e.related_date <= ?');
      params.push(filter.end);
    }
    return this.db
      .all(
        `SELECT e.*, f.rel_path, f.original_name, f.mime, f.size, f.sha256 FROM evidence_files e JOIN stored_files f ON f.id = e.file_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.related_date, e.figure_order, e.created_at`,
        params,
      )
      .map((r) => this.mapEvidence(r));
  }

  evidenceItem(id: string): EvidenceItem | null {
    const r = this.db.get(`SELECT e.*, f.rel_path, f.original_name, f.mime, f.size, f.sha256 FROM evidence_files e JOIN stored_files f ON f.id = e.file_id WHERE e.id = ?`, [id]);
    return r ? this.mapEvidence(r) : null;
  }

  updateEvidence(id: string, patch: Partial<EvidenceItem>): void {
    const cur = this.evidenceItem(id);
    if (!cur) throw new Error('Evidence not found');
    const n = { ...cur, ...patch };
    this.db.run(
      `UPDATE evidence_files SET title=?, caption=?, narration=?, narration_confirmed=?, captured_date=?, related_date=?, week_number=?, category=?, confidentiality=?, people_permission=?, portfolio_approved=?, include_in_journal=?, figure_order=?, updated_at=? WHERE id=?`,
      [n.title, n.caption, n.narration, n.narration_confirmed ? 1 : 0, n.captured_date, n.related_date, n.week_number, n.category, n.confidentiality, n.people_permission, n.portfolio_approved ? 1 : 0, n.include_in_journal ? 1 : 0, n.figure_order, nowIso(), id],
    );
    this.audit('update', 'evidence', id, { fields: Object.keys(patch) });
  }

  archiveEvidence(id: string): void {
    this.db.run('UPDATE evidence_files SET archived_at = ?, include_in_journal = 0, portfolio_approved = 0 WHERE id = ?', [nowIso(), id]);
    this.audit('archive', 'evidence', id);
  }

  evidenceLinks(activityId: string): string[] {
    return this.db.all<{ evidence_id: string }>('SELECT evidence_id FROM activity_evidence_links WHERE activity_id = ?', [activityId]).map((r) => r.evidence_id);
  }

  linkEvidence(activityId: string, evidenceId: string, linked: boolean): void {
    if (linked) this.db.run('INSERT OR IGNORE INTO activity_evidence_links (activity_id, evidence_id) VALUES (?,?)', [activityId, evidenceId]);
    else this.db.run('DELETE FROM activity_evidence_links WHERE activity_id = ? AND evidence_id = ?', [activityId, evidenceId]);
  }

  // ---------------- workplace ----------------
  workplaceEvents(start?: ISODate, end?: ISODate): WorkplaceEvent[] {
    const rows = start && end
      ? this.db.all<any>('SELECT * FROM workplace_events WHERE archived_at IS NULL AND event_date >= ? AND event_date <= ? ORDER BY event_date', [start, end])
      : this.db.all<any>('SELECT * FROM workplace_events WHERE archived_at IS NULL ORDER BY event_date');
    return rows.map((r) => ({ ...r, portfolio_include: bool(r.portfolio_include) }));
  }

  workplaceEvent(id: string): WorkplaceEvent | null {
    const r = this.db.get<any>('SELECT * FROM workplace_events WHERE id = ?', [id]);
    return r ? { ...r, portfolio_include: bool(r.portfolio_include) } : null;
  }

  workplaceImages(eventId: string): Array<WorkplaceImage & { evidence: EvidenceItem }> {
    return this.db
      .all<any>('SELECT * FROM workplace_event_images WHERE event_id = ? ORDER BY figure_order', [eventId])
      .map((r) => ({ ...r, include_in_report: bool(r.include_in_report), evidence: this.evidenceItem(r.evidence_id)! }))
      .filter((r) => r.evidence && !r.evidence.archived_at);
  }

  // ---------------- Part A ----------------
  partARequirements(): PartARequirement[] {
    return this.db.all<PartARequirement>('SELECT * FROM part_a_requirements ORDER BY sort');
  }

  partADocuments(requirementId: string) {
    return this.db.all<{ id: string; revision: number; is_current: number; uploaded_at: string; file_id: string; rel_path: string; original_name: string; size: number; sha256: string }>(
      `SELECT d.*, f.rel_path, f.original_name, f.size, f.sha256 FROM part_a_documents d JOIN stored_files f ON f.id = d.file_id WHERE d.requirement_id = ? ORDER BY d.revision DESC`,
      [requirementId],
    );
  }

  // ---------------- weeks & documents ----------------
  weeklyPeriod(week: number): WeeklyPeriod | null {
    return this.db.get<WeeklyPeriod>('SELECT * FROM weekly_periods WHERE week_number = ?', [week]) ?? null;
  }

  weeklyPeriods(): WeeklyPeriod[] {
    return this.db.all<WeeklyPeriod>('SELECT * FROM weekly_periods ORDER BY week_number');
  }

  upsertWeeklyPeriod(week: number, start: ISODate, end: ISODate): WeeklyPeriod {
    const now = nowIso();
    this.db.run(
      `INSERT INTO weekly_periods (id, week_number, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(week_number) DO UPDATE SET start_date = excluded.start_date, end_date = excluded.end_date, updated_at = excluded.updated_at`,
      [uuid(), week, start, end, now, now],
    );
    return this.weeklyPeriod(week)!;
  }

  weeklyReport<T>(week: number, docType: string): { content: T; content_source: string; review_state: string; source_fingerprint: string; updated_at: string } | null {
    const r = this.db.get<any>('SELECT * FROM weekly_reports WHERE week_number = ? AND doc_type = ?', [week, docType]);
    return r ? { ...r, content: json<T>(r.content, {} as T) } : null;
  }

  saveWeeklyReport(week: number, docType: string, content: unknown, source: 'generated' | 'edited', fingerprint: string, reviewState?: string): void {
    const now = nowIso();
    this.db.run(
      `INSERT INTO weekly_reports (id, week_number, doc_type, content, content_source, review_state, source_fingerprint, updated_at) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(week_number, doc_type) DO UPDATE SET content = excluded.content, content_source = excluded.content_source, review_state = COALESCE(?, weekly_reports.review_state), source_fingerprint = excluded.source_fingerprint, updated_at = excluded.updated_at`,
      [uuid(), week, docType, JSON.stringify(content), source, reviewState ?? 'draft', fingerprint, now, reviewState ?? null],
    );
  }

  setWeeklyReportState(week: number, docType: string, state: 'draft' | 'reviewed' | 'approved'): void {
    this.db.run('UPDATE weekly_reports SET review_state = ?, updated_at = ? WHERE week_number = ? AND doc_type = ?', [state, nowIso(), week, docType]);
    this.db.run(`INSERT INTO document_approvals (id, scope_key, doc_type, action, actor, at) VALUES (?,?,?,?,?,?)`, [uuid(), `week:${week}`, docType, state, 'student', nowIso()]);
    this.audit(`report_${state}`, 'weekly_report', `${week}:${docType}`);
  }

  documentVersions(filter: { docType?: string; scopeKey?: string } = {}): DocumentVersion[] {
    const where: string[] = [];
    const params: string[] = [];
    if (filter.docType) {
      where.push('d.doc_type = ?');
      params.push(filter.docType);
    }
    if (filter.scopeKey) {
      where.push('d.scope_key = ?');
      params.push(filter.scopeKey);
    }
    return this.db
      .all<any>(
        `SELECT d.*, f.rel_path, f.size, f.sha256 FROM document_versions d JOIN stored_files f ON f.id = d.file_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.generated_at DESC, d.format`,
        params,
      )
      .map((r) => ({ ...r, source_ids: json(r.source_ids, {}) }));
  }

  latestDocument(docType: string, scopeKey: string, format?: string): DocumentVersion | null {
    return this.documentVersions({ docType, scopeKey }).filter((d) => !format || d.format === format).sort((a, b) => b.version - a.version)[0] ?? null;
  }

  setDocumentStatus(id: string, status: string): void {
    this.db.run('UPDATE document_versions SET status = ? WHERE id = ?', [status, id]);
    this.audit(`document_${status}`, 'document_version', id);
  }
}
