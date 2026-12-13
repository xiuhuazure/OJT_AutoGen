/**
 * Loads one reporting week from the confirmed records. The SAME WeekData feeds
 * the Training Journal, digest, Accomplishment Report and DTR, so all weekly
 * documents agree. A fingerprint of the source records detects when a document
 * generated earlier is out of date (impact detection).
 */
import type { Repo } from '@/services/db/repo';
import { buildContext } from '@/services/app/context';
import { reportingDays, reportingRange, hoursSummary, weekBounds, weekNumberFor, EXCEPTION_LABELS, type ScheduleContext } from '@/services/schedule/engine';
import { roundHours } from '@/services/time/hours';
import type { WeekData, WeekDay } from '@/services/narrative/weekly';
import type { ISODate } from '@/services/time/dates';

export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function weekCount(ctx: ScheduleContext): number {
  const start = ctx.placement?.start_date;
  if (!start) return 0;
  const end = ctx.placement?.expected_end_date ?? [...ctx.attendance.keys()].sort().pop() ?? ctx.today;
  let n = 1;
  while (weekBounds(n + 1, start).start <= end && n < 200) n++;
  return n;
}

export function loadWeek(repo: Repo, week: number, ctx: ScheduleContext = buildContext(repo)): WeekData | null {
  const range = reportingRange(ctx, week);
  if (!range) return null;
  const days: WeekDay[] = reportingDays(ctx, week).map((info) => {
    const a = info.attendance;
    const def = a ? repo.statusDef(a.status) : null;
    const log = info.log;
    const acts = log ? repo.activities(log.id) : [];
    const blocked = info.blocking;
    const isWork = !!def?.countsHours;
    return {
      date: info.date,
      dayNumber: info.dayNumber,
      statusKey: a?.status ?? (blocked ? blocked.exception_type : 'missing'),
      statusLabel: def?.label ?? (blocked ? `${EXCEPTION_LABELS[blocked.exception_type]}: ${blocked.title}` : ''),
      isWork,
      hours: a && isWork && a.record_state === 'confirmed' ? roundHours(a.rendered_minutes) : 0,
      timeIn: a?.time_in ?? null,
      sessions: a?.sessions ?? [],
      timeOut: a?.time_out ?? null,
      breakMinutes: a?.break_minutes ?? 0,
      confirmed: a?.record_state === 'confirmed' && (!def?.requiresJournal || log?.state === 'confirmed' || log?.state === 'included' || log?.state === 'approved'),
      logId: log?.id ?? null,
      attendanceId: a?.id ?? null,
      narrative: log?.approved_narrative ?? '',
      reflection: log?.approved_reflection ?? '',
      activities: acts.map((x) => ({ ...x })),
      nonWorkingReason: !isWork ? (a?.remarks || blocked?.title || '') : '',
    };
  });
  const totalHours = roundHours(days.reduce((s, d) => s + (d.confirmed && d.isWork ? Math.round(d.hours * 60) : 0), 0));
  const cum = hoursSummary(ctx, range.end);
  return {
    week,
    start: range.start,
    end: range.end,
    days,
    totalHours,
    cumulativeHours: cum.approvedHours,
    requiredHours: ctx.placement?.required_hours ?? 0,
  };
}

/** Stable fingerprint of everything a weekly document is generated from. */
export function weekFingerprint(repo: Repo, data: WeekData): string {
  const profile = repo.profile();
  const placement = repo.placement();
  const evidence = repo.evidence({ start: data.start, end: data.end }).filter((e) => e.include_in_journal).map((e) => [e.id, e.caption, e.narration, e.figure_order]);
  return fnv1a(
    JSON.stringify({
      p: profile && [profile.full_name, profile.degree_program, profile.institution],
      pl: placement && [placement.company_name, placement.supervisor_name, placement.supervisor_designation, placement.required_hours],
      d: data.days.map((d) => [d.date, d.statusKey, d.hours, d.timeIn, d.timeOut, d.sessions, d.breakMinutes, d.confirmed, d.narrative, d.reflection, d.activities.map((a) => [a.title, a.tools, a.output, a.problem, a.solution, a.learning, a.status])]),
      c: data.cumulativeHours,
      e: evidence,
    }),
  );
}

export function weekOf(repo: Repo, date: ISODate): number | null {
  return weekNumberFor(date, repo.placement()?.start_date);
}
