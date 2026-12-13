/**
 * Daily & weekly checklist engine. Every state is DERIVED from canonical
 * records (attendance, daily logs, documents, evidence). Manual overrides are
 * only accepted for review/optional items and never change canonical facts.
 */
import type { ISODate } from '@/services/time/dates';
import { formatWithWeekday } from '@/services/time/dates';
import { calculateRenderedHours, calculateSessions } from '@/services/time/hours';
import { dayInfo, EXCEPTION_LABELS, reportingDays, type DayInfo, type ScheduleContext } from '@/services/schedule/engine';

export type ChecklistState = 'not_started' | 'in_progress' | 'needs_review' | 'completed' | 'optional' | 'not_applicable' | 'awaiting_external';

export const CHECKLIST_STATE_LABEL: Record<ChecklistState, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  needs_review: 'Needs review',
  completed: 'Completed',
  optional: 'Optional',
  not_applicable: 'Blocked / Not applicable',
  awaiting_external: 'Awaiting external action',
};

export interface ChecklistTemplate {
  item_key: string;
  label: string;
  required: boolean;
  enabled: boolean;
  school_required: boolean;
}

export interface ChecklistOverride {
  item_key: string;
  override_state: ChecklistState;
  reason: string;
  created_at: string;
}

export interface ChecklistItem {
  key: string;
  label: string;
  state: ChecklistState;
  required: boolean;
  /** rule used to derive the state (shown in details) */
  sourceRule: string;
  sourceRecordId: string | null;
  detail?: string;
  overridden?: { reason: string; at: string };
  /** where the student fixes it */
  action?: { label: string; route: string };
}

/** Items whose state is canonical data and therefore can never be overridden. */
export const NON_OVERRIDABLE = new Set(['attendance', 'times', 'notes', 'confirm', 'dates_accounted', 'logs_confirmed', 'dtr_valid', 'files_saved', 'student_review']);

export interface DailyChecklist {
  date: ISODate;
  dayType: 'workday' | 'non_working' | 'pending_exception' | 'unscheduled' | 'outside_period' | 'worked_on_blocked';
  dayTypeLabel: string;
  info: DayInfo;
  items: ChecklistItem[];
  completed: number;
  total: number;
  nextAction: { label: string; route: string; itemKey: string } | null;
  summary: string;
  evidenceCount: number;
  lastSavedAt: string | null;
}

const done = (s: ChecklistState) => s === 'completed' || s === 'not_applicable';

export function deriveDailyChecklist(
  ctx: ScheduleContext,
  date: ISODate,
  opts: {
    templates: ChecklistTemplate[];
    overrides: ChecklistOverride[];
    evidenceCount: number;
    activityCount: number;
    evidenceRequired: boolean;
  },
): DailyChecklist {
  const info = dayInfo(ctx, date);
  const a = info.attendance;
  const log = info.log;
  const route = `/journal/daily?date=${date}`;
  const logConfirmed = !!log && ['confirmed', 'included', 'approved'].includes(log.state);
  const statusDef = a ? ctx.statusDefs.find((s) => s.key === a.status) : undefined;

  let dayType: DailyChecklist['dayType'] = 'workday';
  if (info.status === 'outside_period') dayType = 'outside_period';
  else if (info.workedOnBlocked) dayType = 'worked_on_blocked';
  else if (info.blocking && !(a && statusDef?.countsHours)) dayType = 'non_working';
  else if (info.pending && !(a && statusDef?.countsHours)) dayType = 'pending_exception';
  else if (!info.expectedWorkday && !(a && statusDef?.countsHours)) dayType = 'unscheduled';

  const lastSavedAt = [a?.updated_at, log?.last_autosave_at, log?.updated_at].filter(Boolean).sort().pop() ?? null;

  if (dayType !== 'workday' && dayType !== 'worked_on_blocked') {
    const blk = info.blocking ?? info.pending;
    let summary = 'No OJT work is expected on this date.';
    let label = 'Unscheduled day';
    if (dayType === 'non_working' && blk) {
      label = EXCEPTION_LABELS[blk.exception_type];
      summary = `${blk.title}${blk.reason ? ` — ${blk.reason}` : ''}. Status: ${blk.approval_status}. Ordinary daily-log reminders are paused; no hours are added.`;
    } else if (dayType === 'pending_exception' && blk) {
      label = 'Pending leave / exception';
      summary = `${blk.title} is ${blk.approval_status} and NOT yet approved. Update it once approved, or record attendance if you report for work.`;
    } else if (dayType === 'outside_period') {
      label = 'Outside OJT period';
      summary = 'This date is outside the configured OJT start/end dates.';
    }
    const items: ChecklistItem[] = [];
    if (blk) {
      items.push({
        key: 'exception_document',
        label: 'Attach approval or notice document (optional)',
        state: blk.linked_file_id ? 'completed' : 'optional',
        required: false,
        sourceRule: 'schedule_exception.linked_file_id',
        sourceRecordId: blk.id,
        action: { label: 'Open calendar', route: `/calendar?date=${date}` },
      });
    }
    if (a && !statusDef?.countsHours) {
      items.push({
        key: 'attendance', label: `Attendance recorded as ${statusDef?.label ?? a.status}`, state: a.record_state === 'confirmed' ? 'completed' : 'needs_review',
        required: false, sourceRule: 'attendance_records.status', sourceRecordId: a.id, action: { label: 'Open daily log', route },
      });
    }
    return {
      date, dayType, dayTypeLabel: label, info, items, completed: items.filter((i) => done(i.state)).length, total: items.length,
      nextAction: dayType === 'pending_exception' ? { label: 'Review pending leave', route: `/calendar?date=${date}`, itemKey: 'exception' } : null,
      summary, evidenceCount: opts.evidenceCount, lastSavedAt,
    };
  }

  const tpl = (key: string) => opts.templates.find((t) => t.item_key === key);
  const items: ChecklistItem[] = [];
  const push = (key: string, state: ChecklistState, rule: string, recordId: string | null, detail?: string) => {
    const t = tpl(key);
    if (t && !t.enabled && !t.school_required) return;
    const required = key === 'evidence' ? opts.evidenceRequired || !!t?.school_required : t ? t.required || t.school_required : true;
    const ov = opts.overrides.find((o) => o.item_key === key);
    const item: ChecklistItem = {
      key, label: t?.label ?? key, state, required, sourceRule: rule, sourceRecordId: recordId, detail,
      action: { label: 'Open daily log', route },
    };
    if (ov && !NON_OVERRIDABLE.has(key) && !done(state)) {
      item.state = ov.override_state;
      item.overridden = { reason: ov.reason, at: ov.created_at };
    }
    items.push(item);
  };

  // 1. attendance
  push('attendance', a ? 'completed' : 'not_started', 'attendance_records.status saved', a?.id ?? null,
    a ? `Status: ${statusDef?.label ?? a.status}${a.record_state === 'draft' ? ' (draft, confirm with the daily record)' : ''}` : undefined);
  // 2. times
  let timesState: ChecklistState = 'not_started';
  if (a) {
    if (!statusDef?.requiresTimes) timesState = 'not_applicable';
    else {
      const r = a.sessions?.length ? calculateSessions(a.sessions, a.break_minutes ?? 0, ctx.schedules[ctx.schedules.length - 1]?.allow_overnight ?? false) : calculateRenderedHours({ timeIn: a.time_in, timeOut: a.time_out, breakMinutes: a.break_minutes, breaks: a.breaks });
      timesState = r.valid ? 'completed' : a.time_in || a.time_out ? 'in_progress' : 'not_started';
    }
  }
  push('times', timesState, 'valid time in/out/break → rendered hours', a?.id ?? null);
  const journalNeeded = !a || !!statusDef?.requiresJournal;
  // 3. notes
  push('notes', !journalNeeded ? 'not_applicable' : log?.original_note.trim() ? 'completed' : 'not_started', 'daily_logs.original_note', log?.id ?? null);
  // 4. facts
  let facts: ChecklistState = 'not_started';
  if (!journalNeeded) facts = 'not_applicable';
  else if (logConfirmed && opts.activityCount > 0) facts = 'completed';
  else if (opts.activityCount > 0) facts = 'needs_review';
  else if (log?.original_note.trim()) facts = 'in_progress';
  push('facts', facts, 'daily_activities for the date', log?.id ?? null);
  // 5. narrative
  let narr: ChecklistState = 'not_started';
  const hasDraft = !!(log?.edited_narrative.trim() || log?.narrative_draft.trim());
  if (!journalNeeded) narr = 'not_applicable';
  else if (logConfirmed && log?.approved_narrative.trim()) narr = 'completed';
  else if (hasDraft) narr = 'needs_review';
  else if (log?.original_note.trim()) narr = 'in_progress';
  push('narrative', narr, 'daily_logs.approved_narrative', log?.id ?? null);
  // 6. confirm
  const confirmState: ChecklistState =
    a?.record_state === 'confirmed' && (!journalNeeded || logConfirmed) ? 'completed' : a || log ? 'in_progress' : 'not_started';
  push('confirm', confirmState, 'attendance confirmed + daily log confirmed', log?.id ?? a?.id ?? null);
  // 7. evidence (optional unless school-required)
  push('evidence', opts.evidenceCount > 0 ? 'completed' : opts.evidenceRequired ? 'not_started' : 'optional', 'evidence_files.related_date', null,
    opts.evidenceCount > 0 ? `${opts.evidenceCount} file(s) attached` : undefined);

  const required = items.filter((i) => i.required);
  const nextItem = required.find((i) => !done(i.state));
  let nextAction: DailyChecklist['nextAction'] = null;
  if (nextItem) {
    const label =
      nextItem.key === 'narrative' || nextItem.key === 'facts'
        ? 'Review Journal'
        : nextItem.key === 'confirm'
          ? 'Confirm Daily Record'
          : a || log
            ? 'Continue Daily Log'
            : "Complete Today's OJT Log";
    nextAction = { label, route, itemKey: nextItem.key };
  }
  const summary = nextItem
    ? `${required.filter((i) => !done(i.state)).length} required item(s) pending.`
    : `All required items are complete for ${formatWithWeekday(date)}.`;
  return {
    date, dayType, dayTypeLabel: dayType === 'worked_on_blocked' ? 'Work recorded on a blocked date' : 'Scheduled workday', info, items,
    completed: required.filter((i) => done(i.state)).length, total: required.length, nextAction, summary,
    evidenceCount: opts.evidenceCount, lastSavedAt,
  };
}

// ---------------------------------------------------------------------------

export interface WeeklyChecklistInput {
  week: number;
  templates: ChecklistTemplate[];
  overrides: ChecklistOverride[];
  dtrIssues: string[];
  reports: Partial<Record<'journal' | 'digest' | 'accomplishment' | 'dtr', { review_state: string } | null>>;
  exported: Partial<Record<'journal' | 'digest' | 'accomplishment' | 'dtr', boolean>>;
  filesVerified: boolean;
  taskEvidenceIncomplete: number;
  workplaceDue: boolean;
  workplaceIncomplete: number;
  period: { student_reviewed_at: string | null; submitted_at: string | null; supervisor_signed_at: string | null } | null;
  evidenceRequired: boolean;
}

export interface WeeklyChecklist {
  week: number;
  days: DayInfo[];
  items: ChecklistItem[];
  completed: number;
  total: number;
  warnings: string[];
}

export function deriveWeeklyChecklist(ctx: ScheduleContext, input: WeeklyChecklistInput): WeeklyChecklist {
  const days = reportingDays(ctx, input.week);
  const route = `/reports?week=${input.week}`;
  const items: ChecklistItem[] = [];
  const warnings: string[] = [];
  const tpl = (k: string) => input.templates.find((t) => t.item_key === k);
  const push = (key: string, state: ChecklistState, rule: string, detail?: string, r = route) => {
    const t = tpl(key);
    if (t && !t.enabled && !t.school_required) return;
    const ov = input.overrides.find((o) => o.item_key === key);
    const item: ChecklistItem = { key, label: t?.label ?? key, state, required: t ? t.required || t.school_required : true, sourceRule: rule, sourceRecordId: null, detail, action: { label: 'Open', route: r } };
    if (ov && !NON_OVERRIDABLE.has(key) && !done(state)) {
      item.state = ov.override_state;
      item.overridden = { reason: ov.reason, at: ov.created_at };
    }
    items.push(item);
  };

  const pastOrToday = days.filter((d) => d.date <= ctx.today);
  const unaccounted = pastOrToday.filter((d) => ['missing', 'today_pending', 'pending_exception'].includes(d.status) || (d.expectedWorkday && !d.attendance && d.status !== 'blocked'));
  const futureDays = days.filter((d) => d.date > ctx.today && d.expectedWorkday);
  push('dates_accounted', unaccounted.length === 0 && futureDays.length === 0 ? 'completed' : pastOrToday.length === 0 ? 'not_started' : 'in_progress',
    'each scheduled date has attendance, a valid block, or a reviewed exception',
    unaccounted.length ? `Unaccounted: ${unaccounted.map((d) => d.date).join(', ')}` : futureDays.length ? `${futureDays.length} scheduled day(s) still ahead` : undefined);
  for (const d of unaccounted) warnings.push(`${d.date}: ${d.status === 'pending_exception' ? 'pending leave not yet approved' : 'no attendance recorded'}`);

  const needLogs = days.filter((d) => d.attendance && ctx.statusDefs.find((s) => s.key === d.attendance!.status)?.requiresJournal);
  const unconfirmed = needLogs.filter((d) => d.status !== 'complete');
  push('logs_confirmed', needLogs.length === 0 ? 'not_started' : unconfirmed.length === 0 ? 'completed' : 'in_progress', 'daily_logs confirmed for working attendance',
    unconfirmed.length ? `Unconfirmed: ${unconfirmed.map((d) => d.date).join(', ')}` : undefined);
  for (const d of unconfirmed) warnings.push(`${d.date}: daily journal not confirmed`);

  push('dtr_valid', input.dtrIssues.length === 0 && needLogs.length > 0 ? 'completed' : input.dtrIssues.length ? 'needs_review' : 'not_started', 'DTR validation',
    input.dtrIssues.length ? input.dtrIssues.join(' ') : undefined);
  warnings.push(...input.dtrIssues);

  const docState = (k: 'journal' | 'digest' | 'accomplishment'): ChecklistState =>
    input.exported[k] ? 'completed' : input.reports[k] ? 'in_progress' : 'not_started';
  push('journal_generated', docState('journal'), 'document_versions(journal)');
  const jr = input.reports.journal;
  push('reflection_reviewed', jr && (jr.review_state === 'reviewed' || jr.review_state === 'approved') ? 'completed' : jr ? 'needs_review' : 'not_started', 'weekly_reports(journal).review_state');
  push('digest_generated', docState('digest'), 'document_versions(digest)');
  push('accomplishment_generated', docState('accomplishment'), 'document_versions(accomplishment)');
  push('task_evidence', input.taskEvidenceIncomplete > 0 ? 'needs_review' : input.evidenceRequired ? 'completed' : 'optional', 'evidence captions/narration for selected figures',
    input.taskEvidenceIncomplete ? `${input.taskEvidenceIncomplete} selected figure(s) missing caption or narration` : undefined, '/evidence');
  push('workplace_evidence', input.workplaceIncomplete > 0 ? 'needs_review' : input.workplaceDue ? 'not_started' : 'optional', 'workplace cadence',
    input.workplaceIncomplete ? `${input.workplaceIncomplete} event(s) need narration` : input.workplaceDue ? 'Workplace evidence is due for the current period.' : undefined, '/evidence?tab=workplace');
  push('files_saved', input.filesVerified && input.exported.journal ? 'completed' : 'not_started', 'journal files exist on disk with matching checksum');
  push('student_review', input.period?.student_reviewed_at ? 'completed' : 'not_started', 'weekly_periods.student_reviewed_at');
  push('supervisor_signoff', input.period?.supervisor_signed_at ? 'completed' : input.period?.submitted_at ? 'awaiting_external' : 'optional', 'weekly_periods.supervisor_signed_at');

  const required = items.filter((i) => i.required);
  return { week: input.week, days, items, completed: required.filter((i) => done(i.state)).length, total: required.length, warnings };
}
