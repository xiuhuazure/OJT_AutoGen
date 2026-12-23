/**
 * Daily record service: the primary daily workflow.
 *
 *   attendance → quick note (autosaved) → structured facts → narrative draft
 *   → student edit → confirm (snapshot written to the workspace) → reopen if needed.
 *
 * Original note, structured facts, generated draft, edited narrative and approved
 * narrative are stored separately; every change keeps a version history.
 * Hours always come from the deterministic calculator — never from AI.
 */
import type { Repo } from '@/services/db/repo';
import { nowIso, uuid } from '@/services/db/sqlite';
import type { WorkspaceService } from '@/services/filesystem/workspace';
import { weekFolder } from '@/services/filesystem/workspace';
import { calculateRenderedHours, calculateSessions, formatHours, roundHours, type BreakSegment, type HourIssue, type WorkSession } from '@/services/time/hours';
import { addDays, type ISODate } from '@/services/time/dates';
import { buildContext } from '@/services/app/context';
import { dayInfo, isBlocking, exceptionApplies, nextScheduledWorkday, shiftFor, type DayInfo } from '@/services/schedule/engine';
import { extractOffline, type ExtractedActivity, type ExtractionResult } from '@/services/narrative/extract';
import { composeDailyNarrative, firstWords, rewriteOffline, type ComposeFacts, type RewriteAction } from '@/services/narrative/compose';
import { checkNarrative, type QualityFlag } from '@/services/narrative/quality';
import { dailyStory, dailyStoryIssues } from '@/services/narrative/dailyStory';
import { toolCategory } from '@/services/narrative/lexicon';
import type { AIService } from '@/services/ai/provider';
import type { ActivityStatus, AttendanceRecord, DailyActivity, DailyLog } from '@/types/domain';

export interface AttendanceInput {
  sessions?: WorkSession[];
  status: string;
  time_in: string | null;
  time_out: string | null;
  breaks?: BreakSegment[];
  break_minutes?: number | null;
  work_arrangement?: string;
  overtime_approved?: boolean;
  remarks?: string;
  supervisor_initials?: string;
  /** required when recording work on a blocked (holiday/closure/leave) date */
  blocked_override_reason?: string;
}

export interface AttendanceSaveResult {
  ok: boolean;
  record: AttendanceRecord | null;
  hours: number;
  issues: HourIssue[];
  needsOverride: string | null;
}

export type ActivityInput = Omit<DailyActivity, 'id' | 'daily_log_id' | 'sort'> & { id?: string };

export interface ProcessResult {
  log: DailyLog;
  activities: DailyActivity[];
  extraction: ExtractionResult;
  quality: QualityFlag[];
  usedAI: boolean;
  aiError: string | null;
}

export interface ConfirmIssue {
  field: string;
  message: string;
}

export class DailyService {
  constructor(private repo: Repo, private ws: WorkspaceService, private ai: AIService | null) {}

  private get db() {
    return this.repo.db;
  }

  info(date: ISODate): DayInfo {
    return dayInfo(buildContext(this.repo), date);
  }

  // ------------------------------------------------------------ attendance
  /** Default attendance for a date from the schedule (prefills the form; nothing is saved). */
  defaultAttendance(date: ISODate): AttendanceInput {
    const shift = shiftFor(date, this.repo.schedules());
    return {
      status: 'present',
      time_in: shift?.timeIn ?? '08:00',
      time_out: shift?.timeOut ?? '17:00',
      breaks: shift?.breaks ?? [],
      break_minutes: shift?.breakMinutes ?? 60,
      work_arrangement: 'office',
      overtime_approved: false,
      remarks: '',
    };
  }

  previewHours(input: AttendanceInput) {
    const def = this.repo.statusDef(input.status);
    if (!def.countsHours) return { minutes: 0, hours: 0, issues: [] as HourIssue[], valid: true };
    const sched = this.repo.schedules();
    if (input.sessions?.length) return calculateSessions(input.sessions, input.break_minutes ?? 0, sched[sched.length - 1]?.allow_overnight ?? false);
    return calculateRenderedHours({
      timeIn: input.time_in,
      timeOut: input.time_out,
      breaks: input.breaks?.length ? input.breaks : undefined,
      breakMinutes: input.break_minutes ?? 0,
      allowOvernight: sched[sched.length - 1]?.allow_overnight ?? false,
    });
  }

  saveAttendance(date: ISODate, input: AttendanceInput): AttendanceSaveResult {
    const def = this.repo.statusDef(input.status);
    const ctx = buildContext(this.repo);
    const blocking = ctx.exceptions.find((e) => exceptionApplies(e, date) && isBlocking(e));
    if (blocking && def.countsHours && !input.blocked_override_reason?.trim()) {
      return {
        ok: false,
        record: null,
        hours: 0,
        issues: [],
        needsOverride: `${date} is marked as "${blocking.title}". Recording work here needs a reason (for example, required to report).`,
      };
    }
    const calc = this.previewHours(input);
    const errors = calc.issues.filter((i) => i.severity === 'error');
    if (def.countsHours && errors.length) return { ok: false, record: null, hours: 0, issues: calc.issues, needsOverride: null };

    const existing = this.repo.attendance(date);
    const now = nowIso();
    const row = {
      status: input.status,
      time_in: def.countsHours ? input.sessions?.[0]?.time_in ?? input.time_in : null,
      time_out: def.countsHours ? input.sessions?.[input.sessions.length - 1]?.time_out ?? input.time_out : null,
      sessions: JSON.stringify(def.countsHours ? input.sessions ?? [] : []),
      break_minutes: def.countsHours ? (input.break_minutes ?? 0) : null,
      breaks: JSON.stringify(def.countsHours ? (input.breaks ?? []) : []),
      work_arrangement: input.work_arrangement ?? 'office',
      overtime_approved: input.overtime_approved ?? false,
      remarks: input.remarks ?? '',
      rendered_minutes: def.countsHours ? calc.minutes : 0,
      blocked_override_reason: blocking ? (input.blocked_override_reason ?? '').trim() : '',
      supervisor_initials: input.supervisor_initials ?? '',
    };
    this.db.tx(() => {
      if (existing) {
        const changed = existing.time_in !== row.time_in || existing.time_out !== row.time_out || existing.status !== row.status || existing.rendered_minutes !== row.rendered_minutes || JSON.stringify(existing.sessions ?? []) !== row.sessions;
        this.db.run(
          `UPDATE attendance_records SET sessions=:sessions, status=:status, time_in=:time_in, time_out=:time_out, break_minutes=:break_minutes, breaks=:breaks, work_arrangement=:work_arrangement,
           overtime_approved=:overtime_approved, remarks=:remarks, rendered_minutes=:rendered_minutes, blocked_override_reason=:blocked_override_reason,
           supervisor_initials=:supervisor_initials, record_state = CASE WHEN :changed THEN 'draft' ELSE record_state END,
           revision = revision + CASE WHEN :changed AND record_state = 'confirmed' THEN 1 ELSE 0 END, updated_at=:now WHERE date=:date`,
          { ...row, changed, now, date },
        );
        this.repo.audit('attendance_updated', 'attendance', existing.id, { date, before: { status: existing.status, in: existing.time_in, out: existing.time_out }, after: { status: row.status, in: row.time_in, out: row.time_out } });
      } else {
        const id = uuid();
        this.db.run(
          `INSERT INTO attendance_records (id, date, status, time_in, time_out, break_minutes, breaks, work_arrangement, overtime_approved, remarks, rendered_minutes, blocked_override_reason, supervisor_initials, created_at, updated_at, sessions)
           VALUES (:id,:date,:status,:time_in,:time_out,:break_minutes,:breaks,:work_arrangement,:overtime_approved,:remarks,:rendered_minutes,:blocked_override_reason,:supervisor_initials,:now,:now,:sessions)`,
          { ...row, id, date, now },
        );
        this.repo.audit('attendance_created', 'attendance', id, { date, status: row.status, blocked_override: !!row.blocked_override_reason });
      }
    });
    return { ok: true, record: this.repo.attendance(date), hours: roundHours(row.rendered_minutes), issues: calc.issues, needsOverride: null };
  }

  // ------------------------------------------------------------ daily log
  ensureLog(date: ISODate): DailyLog {
    const existing = this.repo.dailyLog(date);
    if (existing) return existing;
    const now = nowIso();
    this.db.run(`INSERT INTO daily_logs (id, date, created_at, updated_at) VALUES (?,?,?,?)`, [uuid(), date, now, now]);
    return this.repo.dailyLog(date)!;
  }

  /** Autosave of the original note. Never touches the approved narrative. */
  autosaveNote(date: ISODate, note: string, inputMode = 'quick_text'): DailyLog {
    const log = this.ensureLog(date);
    if (log.original_note === note && log.input_mode === inputMode) return log;
    const now = nowIso();
    this.db.run(`UPDATE daily_logs SET original_note=?, input_mode=?, last_autosave_at=?, updated_at=? WHERE id=?`, [note, inputMode, now, now, log.id]);
    return this.repo.dailyLog(date)!;
  }

  /** Other days of the same week, for opening variety and copy detection. */
  private weekNeighbours(date: ISODate): DailyLog[] {
    const info = this.info(date);
    if (!info.weekNumber) return [];
    const start = addDays(date, -6);
    const end = addDays(date, 6);
    return this.repo
      .dailyLogsRange(start, end)
      .filter((l) => l.date !== date && this.info(l.date).weekNumber === info.weekNumber);
  }

  private narrativeOf(l: DailyLog): string {
    return l.approved_narrative || l.edited_narrative || l.narrative_draft;
  }

  /** Organize the note using local rules only; legacy AI preferences are ignored. */
  async process(date: ISODate, opts: { useAI?: boolean } = {}): Promise<ProcessResult> {
    const log = this.ensureLog(date);
    const activities = log.original_note.trim();
    if (!activities) throw new Error('Write a quick note first.');
    const input = this.repo.getSetting(`daily_writing_input:${date}`, { learnings: '', additionalContext: '' });
    const activityAndContext = [activities, input.additionalContext].filter(Boolean).join('\n\n');
    const neighbours = this.weekNeighbours(date);
    const otherOpenings = neighbours.map((l) => firstWords(this.narrativeOf(l))).filter(Boolean);

    const usedAI = false;
    const aiError: string | null = null;
    const flags: string[] = [];
    const carry = this.ongoingFromPrevious(date)[0];
    const extraction = extractOffline(activityAndContext, carry ? { carryOver: { title: carry.title } } : {});
    const facts: ComposeFacts[] = extraction.activities.map((a) => ({ ...a, tools: a.tools.join(', ') }));
    const c = composeDailyNarrative({
      note: activityAndContext, facts, detail: 'detailed', otherOpenings,
      seed: this.info(date).dayNumber ?? 0, learnings: input.learnings,
    });
    let narrative = c.narrative;
    const reflection = c.reflection;
    flags.push(...c.flags);
    flags.push(...extraction.flags);
    this.repo.setSetting(`reflection_suggested:${date}`, false);
    const story = dailyStory(narrative, reflection);
    narrative = (reflection.trim() ? story.slice(0, -1) : story).join('\n\n');

    const now = nowIso();
    this.db.tx(() => {
      this.replaceActivities(log.id, extraction!.activities.map((a) => toActivityInput(a, carry && a.status === 'ongoing' ? carry.id : null)));
      this.db.run(
        `UPDATE daily_logs SET narrative_draft=?, reflection_draft=?, edited_narrative='', draft_source=?, ai_provider=?, ai_model=?, generated_at=?,
         review_flags=?, follow_up_questions=?, state=?, updated_at=? WHERE id=?`,
        [narrative, reflection, 'offline', '', '', now, JSON.stringify(flags), JSON.stringify(extraction!.questions), 'student_review', now, log.id],
      );
      this.repo.addNarrativeVersion(log.id, 'generated', narrative, reflection, 'offline', '', '');
      this.repo.audit('daily_processed', 'daily_log', log.id, { date, source: 'offline' });
    });
    const updated = this.repo.dailyLog(date)!;
    return {
      log: updated,
      activities: this.repo.activities(log.id),
      extraction,
      quality: this.quality(date),
      usedAI,
      aiError,
    };
  }

  /** Refresh generated drafts in place without replacing activities or removing the student's edits. */
  refreshJournalDrafts(): { updated: number; protected: number } {
    const result = { updated: 0, protected: 0 };
    const now = nowIso();
    this.db.tx(() => {
      for (const log of this.repo.allDailyLogs()) {
        if (!log.original_note.trim() || !log.narrative_draft.trim()) continue;
        const generated = this.repo.narrativeVersions(log.id).find((version) => version.kind === 'generated');
        const protectedDraft = log.state !== 'student_review' || log.edited_narrative || log.approved_narrative ||
          this.repo.attendance(log.date)?.record_state === 'confirmed' ||
          !generated || generated.narrative !== log.narrative_draft || generated.reflection !== log.reflection_draft;
        if (protectedDraft) {
          result.protected++;
          continue;
        }
        const writing = this.repo.getSetting(`daily_writing_input:${log.date}`, { learnings: '', additionalContext: '' });
        const note = [log.original_note, writing.additionalContext].filter(Boolean).join('\n\n');
        const facts: ComposeFacts[] = this.repo.activities(log.id).map((activity) => ({ ...activity }));
        const draft = composeDailyNarrative({
          note, facts, learnings: writing.learnings, detail: 'detailed',
        });
        if (!draft.narrative || (draft.narrative === log.narrative_draft && draft.reflection === log.reflection_draft)) continue;
        if (draft.reflection !== log.reflection_draft && log.reflection_draft && !draft.reflection) continue;
        this.db.run(
          "UPDATE daily_logs SET narrative_draft=?, reflection_draft=?, review_flags=?, generated_at=?, updated_at=?, draft_source='offline', ai_provider='', ai_model='' WHERE id=?",
          [draft.narrative, draft.reflection, JSON.stringify(draft.flags), now, now, log.id],
        );
        this.repo.addNarrativeVersion(log.id, 'generated', draft.narrative, draft.reflection, 'offline');
        this.repo.setSetting(`reflection_suggested:${log.date}`, false);
        this.repo.audit('daily_draft_refreshed', 'daily_log', log.id, { date: log.date });
        result.updated++;
      }
    });
    return result;
  }

  private replaceActivities(logId: string, items: ActivityInput[]): void {
    const now = nowIso();
    const keep = new Set(items.map((i) => i.id).filter(Boolean) as string[]);
    for (const a of this.repo.activities(logId)) {
      if (!keep.has(a.id)) {
        this.db.run('UPDATE daily_activities SET continued_from_id = NULL WHERE continued_from_id = ?', [a.id]);
        this.db.run('DELETE FROM activity_evidence_links WHERE activity_id = ?', [a.id]);
        this.db.run('DELETE FROM activity_technologies WHERE activity_id = ?', [a.id]);
        this.db.run('DELETE FROM daily_activities WHERE id = ?', [a.id]);
      }
    }
    items.forEach((a, sort) => {
      const p = {
        title: a.title, description: a.description, tools: a.tools, output: a.output, problem: a.problem, solution: a.solution,
        learning: a.learning, supervisor_feedback: a.supervisor_feedback, status: a.status, category: a.category,
        continued_from_id: a.continued_from_id, no_problem_confirmed: a.no_problem_confirmed, sort, now,
      };
      if (a.id && keep.has(a.id) && this.db.get('SELECT 1 FROM daily_activities WHERE id = ?', [a.id])) {
        this.db.run(
          `UPDATE daily_activities SET title=:title, description=:description, tools=:tools, output=:output, problem=:problem, solution=:solution, learning=:learning,
           supervisor_feedback=:supervisor_feedback, status=:status, category=:category, continued_from_id=:continued_from_id, no_problem_confirmed=:no_problem_confirmed, sort=:sort, updated_at=:now WHERE id=:id`,
          { ...p, id: a.id },
        );
      } else {
        this.db.run(
          `INSERT INTO daily_activities (id, daily_log_id, sort, title, description, tools, output, problem, solution, learning, supervisor_feedback, status, category, continued_from_id, no_problem_confirmed, created_at, updated_at)
           VALUES (:id,:log,:sort,:title,:description,:tools,:output,:problem,:solution,:learning,:supervisor_feedback,:status,:category,:continued_from_id,:no_problem_confirmed,:now,:now)`,
          { ...p, id: uuid(), log: logId },
        );
      }
    });
  }

  /** Student edits the structured activities. Marks confirmed records for review. */
  saveActivities(date: ISODate, items: ActivityInput[]): DailyActivity[] {
    const log = this.ensureLog(date);
    this.db.tx(() => {
      this.replaceActivities(log.id, items);
      if (log.state === 'confirmed' || log.state === 'included') this.reopenInternal(log, 'Structured facts edited');
      this.db.run('UPDATE daily_logs SET updated_at = ? WHERE id = ?', [nowIso(), log.id]);
    });
    return this.repo.activities(log.id);
  }

  /** Student edits the narrative text. The generated draft is preserved separately. */
  editNarrative(date: ISODate, narrative: string, reflection: string): DailyLog {
    const log = this.ensureLog(date);
    const now = nowIso();
    this.db.tx(() => {
      this.repo.setSetting(`reflection_suggested:${date}`, false);
      this.db.run(`UPDATE daily_logs SET edited_narrative=?, reflection_draft=?, state = CASE WHEN state IN ('draft','ai_draft') THEN 'student_review' ELSE state END, last_autosave_at=?, updated_at=? WHERE id=?`, [
        narrative, reflection, now, now, log.id,
      ]);
      const last = this.repo.narrativeVersions(log.id)[0];
      if (!last || last.narrative !== narrative || last.reflection !== reflection) this.repo.addNarrativeVersion(log.id, 'edited', narrative, reflection, 'student');
      if (log.state === 'confirmed' && narrative !== log.approved_narrative) this.reopenInternal(log, 'Narrative edited after confirmation');
    });
    return this.repo.dailyLog(date)!;
  }

  /** Offline rewrite helpers (never add content). */
  rewrite(date: ISODate, action: RewriteAction): { text: string; note: string } {
    const log = this.ensureLog(date);
    const facts: ComposeFacts[] = this.repo.activities(log.id).map((a) => ({ ...a }));
    const current = log.edited_narrative || log.narrative_draft;
    if (action === 'restore') return { text: log.narrative_draft, note: 'Restored the last generated draft.' };
    const writing = this.repo.getSetting(`daily_writing_input:${date}`, { learnings: '', additionalContext: '' });
    const note = [log.original_note, writing.additionalContext].filter(Boolean).join('\n\n');
    return rewriteOffline(action, current, { note, facts, detail: 'detailed' });
  }

  quality(date: ISODate): QualityFlag[] {
    const log = this.repo.dailyLog(date);
    if (!log) return [];
    const others = this.weekNeighbours(date).map((l) => this.narrativeOf(l)).filter(Boolean);
    const acts = this.repo.activities(log.id);
    const writing = this.repo.getSetting(`daily_writing_input:${date}`, { learnings: '', additionalContext: '' });
    const source = [log.original_note, writing.learnings, writing.additionalContext, ...acts.flatMap((a) => [a.title, a.description, a.tools, a.output, a.problem, a.solution, a.learning, a.supervisor_feedback])].join('\n');
    return checkNarrative(log.edited_narrative || log.narrative_draft, { otherNarratives: others, sourceText: source });
  }

  /** What still blocks confirmation (deterministic rules). */
  confirmIssues(date: ISODate): ConfirmIssue[] {
    const issues: ConfirmIssue[] = [];
    const a = this.repo.attendance(date);
    if (!a) return [{ field: 'attendance', message: 'Record attendance first.' }];
    const def = this.repo.statusDef(a.status);
    if (def.countsHours) {
      const calc = this.previewHours({ ...a, breaks: a.breaks, break_minutes: a.break_minutes });
      for (const i of calc.issues.filter((x) => x.severity === 'error')) issues.push({ field: 'times', message: i.message });
    }
    if (def.requiresJournal) {
      const log = this.repo.dailyLog(date);
      const text = (log?.edited_narrative || log?.narrative_draft || '').trim();
      if (!log?.original_note.trim() && !text) issues.push({ field: 'notes', message: 'Write what you worked on today.' });
      else if (!text) issues.push({ field: 'narrative', message: 'Organize the note to create the journal narrative.' });
      if (text) {
        if (this.repo.getSetting(`reflection_suggested:${date}`, false)) issues.push({ field: 'reflection', message: 'Review the suggested closing reflection and save the narrative to accept or edit it.' });
        for (const message of dailyStoryIssues(text, log?.reflection_draft ?? '')) issues.push({ field: 'narrative', message });
      }
      const photo = this.repo.evidence({ scope: 'task', start: date, end: date }).some((e) => e.include_in_journal && e.caption.trim() && /^image\/(png|jpe?g|gif)$/.test(e.mime ?? '') && e.rel_path);
      // Demo records are sample text, never real submissions. Export still
      // requires a photo for every day, including in demo mode.
      if (!photo && !this.repo.getSetting('demo_mode', false)) issues.push({ field: 'photo', message: 'Attach a captioned task photo or screenshot for this day.' });
    }
    return issues;
  }

  /** Confirm the daily record and write its snapshot into the workspace. */
  async confirm(date: ISODate): Promise<{ ok: boolean; issues: ConfirmIssue[]; snapshotPath?: string }> {
    const issues = this.confirmIssues(date);
    if (issues.length) return { ok: false, issues };
    const a = this.repo.attendance(date)!;
    const def = this.repo.statusDef(a.status);
    const log = def.requiresJournal ? this.ensureLog(date) : this.repo.dailyLog(date);
    const now = nowIso();
    this.db.tx(() => {
      this.db.run(`UPDATE attendance_records SET record_state='confirmed', confirmed_at=?, updated_at=? WHERE date=?`, [now, now, date]);
      if (log) {
        const narrative = (log.edited_narrative || log.narrative_draft).trim();
        this.db.run(`UPDATE daily_logs SET approved_narrative=?, approved_reflection=?, state='confirmed', confirmed_at=?, updated_at=? WHERE id=?`, [
          narrative, log.reflection_draft.trim(), now, now, log.id,
        ]);
        this.repo.addNarrativeVersion(log.id, 'approved', narrative, log.reflection_draft.trim(), 'student');
        for (const act of this.repo.activities(log.id)) {
          this.db.run('DELETE FROM activity_technologies WHERE activity_id = ?', [act.id]);
          for (const t of act.tools.split(',').map((x) => x.trim()).filter(Boolean)) {
            this.db.run('INSERT OR IGNORE INTO activity_technologies (activity_id, name) VALUES (?,?)', [act.id, t]);
            this.db.run('INSERT OR IGNORE INTO tool_profiles (name, category, updated_at) VALUES (?,?,?)', [t, toolCategory(t), now]);
          }
        }
      }
      this.repo.audit('daily_confirmed', 'daily_record', log?.id ?? a.id, { date, status: a.status, minutes: a.rendered_minutes });
    });
    let snapshotPath: string | undefined;
    if (this.ws.root()) snapshotPath = await this.writeSnapshot(date);
    return { ok: true, issues: [], snapshotPath };
  }

  private reopenInternal(log: DailyLog, reason: string): void {
    this.db.run(`UPDATE daily_logs SET state='student_review', revision = revision + 1, updated_at=? WHERE id=?`, [nowIso(), log.id]);
    this.db.run(`UPDATE attendance_records SET record_state='draft', updated_at=? WHERE date=? AND record_state='confirmed'`, [nowIso(), log.date]);
    this.repo.audit('daily_reopened', 'daily_log', log.id, { date: log.date, reason });
  }

  reopen(date: ISODate, reason: string): void {
    const log = this.ensureLog(date);
    this.db.tx(() => this.reopenInternal(log, reason || 'Reopened by student'));
  }

  /** Ongoing activities from the previous recorded workday, offered as "Continue task". */
  ongoingFromPrevious(date: ISODate): DailyActivity[] {
    const prev = this.db.get<{ id: string }>(`SELECT id FROM daily_logs WHERE date < ? ORDER BY date DESC LIMIT 1`, [date]);
    if (!prev) return [];
    return this.repo.activities(prev.id).filter((a) => a.status === 'ongoing' || a.status === 'for_revision');
  }

  /** Writes Daily_Record_vNNN.json + Original_Notes.txt under 02_Daily_Records/YYYY/Week_NN/date. */
  async writeSnapshot(date: ISODate): Promise<string> {
    const info = this.info(date);
    const folder = `02_Daily_Records/${date.slice(0, 4)}/${weekFolder(info.weekNumber ?? 0)}/${date}`;
    const a = this.repo.attendance(date);
    const log = this.repo.dailyLog(date);
    const acts = log ? this.repo.activities(log.id) : [];
    const v = await this.ws.nextVersionFor(folder, 'Daily_Record');
    const snapshot = {
      schema: 'ojt-autogen/daily-record@1',
      date,
      week_number: info.weekNumber,
      day_number: info.dayNumber,
      attendance: a && { status: a.status, sessions: a.sessions ?? [], time_in: a.time_in, time_out: a.time_out, breaks: a.breaks, break_minutes: a.break_minutes, rendered_hours: formatHours(roundHours(a.rendered_minutes), 2), remarks: a.remarks, blocked_override_reason: a.blocked_override_reason },
      original_note: log?.original_note ?? '',
      writing_input: this.repo.getSetting(`daily_writing_input:${date}`, { learnings: '', additionalContext: '' }),
      structured_facts: acts.map(({ daily_log_id: _d, ...rest }) => rest),
      generated_draft: { narrative: log?.narrative_draft ?? '', reflection: log?.reflection_draft ?? '', source: log?.draft_source ?? '' },
      edited_narrative: log?.edited_narrative ?? '',
      approved: { narrative: log?.approved_narrative ?? '', reflection: log?.approved_reflection ?? '', confirmed_at: log?.confirmed_at ?? a?.confirmed_at },
      revision: log?.revision ?? a?.revision ?? 1,
      exported_at: nowIso(),
    };
    const rel = `${folder}/${this.ws.versionedName('Daily_Record', v, 'json')}`;
    await this.ws.writeText(rel, JSON.stringify(snapshot, null, 2), 'snapshot');
    if (log?.original_note) {
      const notesRel = `${folder}/${this.ws.versionedName('Original_Notes', v, 'txt')}`;
      await this.ws.writeText(notesRel, log.original_note, 'snapshot');
    }
    return rel;
  }

  /** Next scheduled workday after a date (used by "Tomorrow" suggestions). */
  nextWorkday(date: ISODate): ISODate | null {
    return nextScheduledWorkday(buildContext(this.repo), date);
  }
}

function toActivityInput(a: ExtractedActivity, continuedFrom: string | null): ActivityInput {
  return {
    title: a.title,
    description: a.description,
    tools: a.tools.join(', '),
    output: a.output,
    problem: a.problem,
    solution: a.solution,
    learning: a.learning,
    supervisor_feedback: a.supervisor_feedback,
    status: a.status as ActivityStatus,
    category: '',
    continued_from_id: continuedFrom,
    no_problem_confirmed: false,
  };
}
