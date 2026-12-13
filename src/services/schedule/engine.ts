/**
 * Calendar & schedule engine (pure functions).
 *
 * Source-of-truth rules:
 *  - A schedule exception (block) is a PLANNED exception. It never creates an
 *    attendance record and never adds rendered hours.
 *  - Attendance records are canonical for hours. Daily logs are canonical for
 *    journal content. Checklists and reminders are derived from these.
 */
import {
  addDays, diffDays, eachDate, startOfWeek, weekday, type ISODate,
} from '@/services/time/dates';
import { calculateRenderedHours, calculateSessions } from '@/services/time/hours';
import type {
  AttendanceRecord, AttendanceStatusDef, DailyLog, DayShift, Placement, Schedule, ScheduleException,
} from '@/types/domain';

export const EXCEPTION_LABELS: Record<ScheduleException['exception_type'], string> = {
  public_holiday: 'Public / school holiday',
  company_closure: 'Company holiday / closure',
  approved_leave: 'Approved leave',
  planned_leave: 'Planned leave (not yet approved)',
  rest_day: 'Rest day',
  suspension: 'Work suspension',
  school_activity: 'School activity',
  other: 'Other non-working period',
};

/** Attendance status that corresponds to a block type (used for DTR zero-hour rows). */
export const EXCEPTION_TO_STATUS: Record<ScheduleException['exception_type'], string> = {
  public_holiday: 'holiday',
  company_closure: 'holiday',
  approved_leave: 'approved_leave',
  planned_leave: 'approved_leave',
  rest_day: 'rest_day',
  suspension: 'suspension',
  school_activity: 'other',
  other: 'other',
};

export interface ScheduleContext {
  schedules: Schedule[];
  exceptions: ScheduleException[];
  attendance: Map<ISODate, AttendanceRecord>;
  logs: Map<ISODate, DailyLog>;
  placement: Placement | null;
  statusDefs: AttendanceStatusDef[];
  /** today's date in the configured timezone */
  today: ISODate;
  /** minutes since midnight now (configured timezone) */
  nowMinutes: number;
}

export type DayStatus =
  | 'complete'
  | 'missing_journal'
  | 'incomplete_time'
  | 'draft_only'
  | 'blocked'
  | 'pending_exception'
  | 'future'
  | 'today_pending'
  | 'missing'
  | 'absent'
  | 'non_working_recorded'
  | 'unscheduled'
  | 'outside_period';

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  complete: 'Complete workday',
  missing_journal: 'Attendance recorded, journal missing',
  incomplete_time: 'Incomplete attendance/time data',
  draft_only: 'Draft only — not yet confirmed',
  blocked: 'Non-working day (blocked)',
  pending_exception: 'Pending leave / exception',
  future: 'Scheduled workday',
  today_pending: 'Today — in progress',
  missing: 'Missing record',
  absent: 'Absent',
  non_working_recorded: 'Non-working status recorded',
  unscheduled: 'Unscheduled',
  outside_period: 'Outside OJT period',
};

export interface DayInfo {
  date: ISODate;
  weekNumber: number | null;
  dayNumber: number | null;
  scheduledByPattern: boolean;
  shift: DayShift | null;
  exceptions: ScheduleException[];
  blocking: ScheduleException | null;
  pending: ScheduleException | null;
  expectedWorkday: boolean;
  attendance: AttendanceRecord | null;
  log: DailyLog | null;
  status: DayStatus;
  overdue: boolean;
  /** work recorded on a blocked date (must carry an explicit override reason) */
  workedOnBlocked: boolean;
  conflict: string | null;
}

export function scheduleFor(date: ISODate, schedules: Schedule[]): Schedule | null {
  let found: Schedule | null = null;
  for (const s of schedules) {
    if (s.effective_from <= date && (!s.effective_to || s.effective_to >= date)) {
      if (!found || s.version > found.version) found = s;
    }
  }
  return found;
}

export function shiftFor(date: ISODate, schedules: Schedule[]): DayShift | null {
  const s = scheduleFor(date, schedules);
  if (!s) return null;
  return s.pattern[String(weekday(date))] ?? null;
}

export function shiftMinutes(shift: DayShift | null, allowOvernight = false): number {
  if (!shift) return 0;
  const r = calculateRenderedHours({ timeIn: shift.timeIn, timeOut: shift.timeOut, breakMinutes: shift.breakMinutes, breaks: shift.breaks, allowOvernight });
  return r.valid ? r.minutes : 0;
}

/** Whether an exception applies to a date, honoring weekly/annual recurrence (inclusive end date). */
export function exceptionApplies(e: ScheduleException, date: ISODate): boolean {
  if (e.recurrence === 'weekly') {
    return date >= e.start_date && date <= e.end_date && weekday(date) === weekday(e.start_date);
  }
  if (e.recurrence === 'annual') {
    if (date.slice(0, 4) < e.start_date.slice(0, 4)) return false;
    const md = date.slice(5);
    const a = e.start_date.slice(5);
    const b = e.end_date.slice(5);
    return a <= b ? md >= a && md <= b : md >= a || md <= b;
  }
  return date >= e.start_date && date <= e.end_date;
}

/** Confirmed/approved non-working blocks suppress expected work. Planned/requested leave stays pending. */
export function isBlocking(e: ScheduleException): boolean {
  if (!e.affects_expected_workday) return false;
  if (e.approval_status === 'rejected') return false;
  if (e.exception_type === 'planned_leave') return false;
  if (e.exception_type === 'approved_leave') return e.approval_status === 'approved' || e.approval_status === 'confirmed';
  return e.approval_status === 'confirmed' || e.approval_status === 'approved';
}

export function isPending(e: ScheduleException): boolean {
  if (e.approval_status === 'rejected') return false;
  return e.exception_type === 'planned_leave' || e.approval_status === 'planned' || e.approval_status === 'requested';
}

export function weekNumberFor(date: ISODate, startDate: ISODate | null | undefined, weekStartsOn = 1): number | null {
  if (!startDate || date < startDate) return null;
  return Math.floor(diffDays(startOfWeek(date, weekStartsOn), startOfWeek(startDate, weekStartsOn)) / 7) + 1;
}

export function weekBounds(week: number, startDate: ISODate, weekStartsOn = 1): { start: ISODate; end: ISODate } {
  const s = addDays(startOfWeek(startDate, weekStartsOn), (week - 1) * 7);
  return { start: s, end: addDays(s, 6) };
}

function statusDef(ctx: ScheduleContext, key: string): AttendanceStatusDef | undefined {
  return ctx.statusDefs.find((d) => d.key === key);
}

export function attendanceIsWork(ctx: ScheduleContext, a: AttendanceRecord | null | undefined): boolean {
  if (!a) return false;
  return !!statusDef(ctx, a.status)?.countsHours;
}

function inPeriod(ctx: ScheduleContext, date: ISODate): boolean {
  const start = ctx.placement?.start_date;
  if (!start || date < start) return false;
  const end = ctx.placement?.expected_end_date;
  return !end || date <= end;
}

export function dayInfo(ctx: ScheduleContext, date: ISODate): DayInfo {
  const shift = shiftFor(date, ctx.schedules);
  const exceptions = ctx.exceptions.filter((e) => exceptionApplies(e, date) && e.approval_status !== 'rejected');
  const blocking = exceptions.find(isBlocking) ?? null;
  const pending = blocking ? null : exceptions.find(isPending) ?? null;
  const attendance = ctx.attendance.get(date) ?? null;
  const log = ctx.logs.get(date) ?? null;
  const within = inPeriod(ctx, date);
  const scheduledByPattern = !!shift;
  const expectedWorkday = within && scheduledByPattern && !blocking;
  const weekStartsOn = scheduleFor(date, ctx.schedules)?.week_starts_on ?? 1;
  const weekNumber = weekNumberFor(date, ctx.placement?.start_date, weekStartsOn);

  let dayNumber: number | null = null;
  if (weekNumber != null && (scheduledByPattern || attendance)) {
    const ws = startOfWeek(date, weekStartsOn);
    let n = 0;
    for (const d of eachDate(ws, date)) {
      if (!inPeriod(ctx, d)) continue;
      const a = ctx.attendance.get(d);
      const sched = !!shiftFor(d, ctx.schedules);
      const blk = ctx.exceptions.some((e) => exceptionApplies(e, d) && isBlocking(e));
      if ((sched && !blk) || attendanceIsWork(ctx, a)) n++;
    }
    dayNumber = n > 0 ? n : null;
  }

  const isWork = attendanceIsWork(ctx, attendance);
  const workedOnBlocked = !!blocking && isWork;
  let conflict: string | null = null;
  if (workedOnBlocked && !attendance?.blocked_override_reason) {
    conflict = 'Work was recorded on a blocked date without an override note.';
  }

  const needsJournal = (a: AttendanceRecord | null) => !!a && !!statusDef(ctx, a.status)?.requiresJournal;
  const timesValid = (a: AttendanceRecord) => {
    const def = statusDef(ctx, a.status);
    if (!def?.requiresTimes) return true;
    return (a.sessions?.length ? calculateSessions(a.sessions, a.break_minutes ?? 0, ctx.schedules[ctx.schedules.length - 1]?.allow_overnight ?? false) : calculateRenderedHours({ timeIn: a.time_in, timeOut: a.time_out, breakMinutes: a.break_minutes, breaks: a.breaks })).valid;
  };

  let status: DayStatus;
  const isPast = date < ctx.today;
  const isToday = date === ctx.today;

  if (!within && !attendance) status = 'outside_period';
  else if (attendance && !isWork) {
    status = attendance.status === 'absent' ? 'absent' : 'non_working_recorded';
    if (attendance.record_state !== 'confirmed') status = 'incomplete_time';
  } else if (attendance && isWork) {
    if (attendance.record_state !== 'confirmed' || !timesValid(attendance)) status = 'incomplete_time';
    else if (needsJournal(attendance) && (!log || !['confirmed', 'included', 'approved'].includes(log.state))) {
      status = log && (log.original_note.trim() || log.narrative_draft.trim()) ? 'draft_only' : 'missing_journal';
    } else status = 'complete';
  } else if (log && (log.original_note.trim() || log.narrative_draft.trim())) {
    status = 'draft_only';
  } else if (blocking) status = 'blocked';
  else if (pending && scheduledByPattern) status = 'pending_exception';
  else if (!expectedWorkday) status = 'unscheduled';
  else if (isToday) status = 'today_pending';
  else if (isPast) status = 'missing';
  else status = 'future';

  // Overdue only for expected (or actually worked) days that have passed.
  const relevant = expectedWorkday || isWork;
  const pastDue = isPast || (isToday && shift != null && ctx.nowMinutes > (parseInt(shift.timeOut.slice(0, 2), 10) * 60 + parseInt(shift.timeOut.slice(3), 10)) + 120);
  const overdue = relevant && pastDue && ['missing', 'missing_journal', 'incomplete_time', 'draft_only'].includes(status);

  return {
    date, weekNumber, dayNumber, scheduledByPattern, shift, exceptions, blocking, pending, expectedWorkday,
    attendance, log, status, overdue, workedOnBlocked, conflict,
  };
}

export function daysInRange(ctx: ScheduleContext, start: ISODate, end: ISODate): DayInfo[] {
  return eachDate(start, end).map((d) => dayInfo(ctx, d));
}

/** Dates belonging to a reporting week: scheduled days (including blocked ones) plus any recorded attendance. */
export function reportingDays(ctx: ScheduleContext, week: number): DayInfo[] {
  const start = ctx.placement?.start_date;
  if (!start) return [];
  const sched = scheduleFor(start, ctx.schedules);
  const { start: ws, end: we } = weekBounds(week, start, sched?.week_starts_on ?? 1);
  return daysInRange(ctx, ws, we).filter((d) => d.status !== 'outside_period' && (d.scheduledByPattern || d.attendance));
}

export function reportingRange(ctx: ScheduleContext, week: number): { start: ISODate; end: ISODate } | null {
  const days = reportingDays(ctx, week);
  if (days.length === 0) return null;
  return { start: days[0].date, end: days[days.length - 1].date };
}

export interface HoursSummary {
  approvedMinutes: number;
  provisionalMinutes: number;
  requiredHours: number;
  approvedHours: number;
  provisionalHours: number;
  remainingHours: number;
  percent: number;
}

export function hoursSummary(ctx: ScheduleContext, upTo?: ISODate): HoursSummary {
  let approved = 0;
  let provisional = 0;
  for (const a of ctx.attendance.values()) {
    if (upTo && a.date > upTo) continue;
    if (!attendanceIsWork(ctx, a)) continue;
    if (a.record_state === 'confirmed') approved += a.rendered_minutes;
    else if (a.record_state === 'draft') provisional += a.rendered_minutes;
  }
  const required = ctx.placement?.required_hours ?? 0;
  const approvedHours = Math.round((approved / 60) * 100) / 100;
  return {
    approvedMinutes: approved,
    provisionalMinutes: provisional,
    requiredHours: required,
    approvedHours,
    provisionalHours: Math.round((provisional / 60) * 100) / 100,
    remainingHours: Math.max(0, Math.round((required - approvedHours) * 100) / 100),
    percent: required > 0 ? Math.min(100, Math.round((approvedHours / required) * 100)) : 0,
  };
}

/**
 * Estimated completion date based on approved hours and the future schedule
 * minus blocked dates. Clearly an ESTIMATE, never an official completion date.
 */
export function projectCompletion(ctx: ScheduleContext): { date: ISODate | null; remainingWorkdays: number } {
  const summary = hoursSummary(ctx);
  let remaining = summary.remainingHours * 60;
  if (remaining <= 0) return { date: ctx.today, remainingWorkdays: 0 };
  let d = ctx.today;
  const todayInfo = dayInfo(ctx, d);
  if (todayInfo.attendance?.record_state === 'confirmed') d = addDays(d, 1);
  for (let i = 0, n = 0; i < 365 * 3; i++, d = addDays(d, 1)) {
    if (ctx.placement?.start_date && d < ctx.placement.start_date) continue;
    const shift = shiftFor(d, ctx.schedules);
    if (!shift) continue;
    if (ctx.exceptions.some((e) => exceptionApplies(e, d) && (isBlocking(e) || isPending(e)))) continue;
    if (ctx.attendance.get(d)?.record_state === 'confirmed') continue;
    const mins = shiftMinutes(shift);
    if (mins <= 0) continue;
    n++;
    remaining -= mins;
    if (remaining <= 0) return { date: d, remainingWorkdays: n };
  }
  return { date: null, remainingWorkdays: 0 };
}

export function nextScheduledWorkday(ctx: ScheduleContext, after: ISODate): ISODate | null {
  let d = addDays(after, 1);
  for (let i = 0; i < 120; i++, d = addDays(d, 1)) {
    const info = dayInfo(ctx, d);
    if (info.expectedWorkday) return d;
  }
  return null;
}

/** Overlapping exceptions for a range (for conflict display). */
export function overlappingExceptions(ctx: ScheduleContext, start: ISODate, end: ISODate): ScheduleException[] {
  return ctx.exceptions.filter((e) => eachDate(start, end).some((d) => exceptionApplies(e, d)));
}

/**
 * Before blocking a range: list dates that already have confirmed attendance
 * (these must never be silently erased).
 */
export function blockConflicts(ctx: ScheduleContext, start: ISODate, end: ISODate): AttendanceRecord[] {
  return eachDate(start, end)
    .map((d) => ctx.attendance.get(d))
    .filter((a): a is AttendanceRecord => !!a && a.record_state === 'confirmed' && attendanceIsWork(ctx, a));
}
