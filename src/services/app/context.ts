import type { Repo } from '@/services/db/repo';
import { nowInTimezone, type ISODate, type ZonedNow } from '@/services/time/dates';
import type { ScheduleContext } from '@/services/schedule/engine';

export const DEFAULT_TIMEZONE = 'Asia/Manila';

/** Timezone of the current schedule (defaults to Asia/Manila). */
export function appTimezone(repo: Repo): string {
  const s = repo.schedules();
  return s[s.length - 1]?.timezone || DEFAULT_TIMEZONE;
}

/**
 * "Now" in the configured timezone. Demo mode and tests may pin the clock via
 * the `clock_override` setting (ISO instant); real mode never sets it.
 */
export function appNow(repo: Repo, real: Date = new Date()): ZonedNow {
  const override = repo.getSetting<string | null>('clock_override', null);
  return nowInTimezone(appTimezone(repo), override ? new Date(override) : real);
}

export function buildContext(repo: Repo, now: ZonedNow = appNow(repo)): ScheduleContext {
  return {
    schedules: repo.schedules(),
    exceptions: repo.exceptions(),
    attendance: new Map(repo.allAttendance().map((a) => [a.date, a])),
    logs: new Map(repo.allDailyLogs().map((l) => [l.date, l])),
    placement: repo.placement(),
    statusDefs: repo.attendanceStatuses(),
    today: now.date,
    nowMinutes: now.minutes,
  };
}

export function today(repo: Repo): ISODate {
  return appNow(repo).date;
}
