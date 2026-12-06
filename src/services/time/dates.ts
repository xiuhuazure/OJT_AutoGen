/**
 * Date-only helpers. All OJT dates are stored as ISO `YYYY-MM-DD` strings and
 * manipulated with UTC arithmetic so that timezone and daylight-saving changes
 * on the host machine can never shift a date-only value by a day.
 */

export type ISODate = string; // YYYY-MM-DD

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== 'string') return false;
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function assertISODate(value: unknown, label = 'date'): ISODate {
  if (!isISODate(value)) throw new Error(`Invalid ${label}: expected YYYY-MM-DD, received "${String(value)}"`);
  return value;
}

function toUTC(date: ISODate): Date {
  const m = ISO_RE.exec(date);
  if (!m) throw new Error(`Invalid date "${date}"`);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
}

function fromUTC(d: Date): ISODate {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function addDays(date: ISODate, days: number): ISODate {
  const d = toUTC(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUTC(d);
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(a).getTime() - toUTC(b).getTime()) / 86400000);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date: ISODate): number {
  return toUTC(date).getUTCDay();
}

export function weekdayName(date: ISODate): string {
  return WEEKDAY_NAMES[weekday(date)];
}

export function compareDates(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a <= b ? a : b;
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a >= b ? a : b;
}

/** Inclusive range of dates. */
export function eachDate(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  if (end < start) return out;
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function startOfWeek(date: ISODate, weekStartsOn = 1): ISODate {
  const wd = weekday(date);
  const delta = (wd - weekStartsOn + 7) % 7;
  return addDays(date, -delta);
}

export function startOfMonth(date: ISODate): ISODate {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: ISODate): ISODate {
  const d = toUTC(startOfMonth(date));
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return fromUTC(d);
}

export function addMonths(date: ISODate, months: number): ISODate {
  const d = toUTC(startOfMonth(date));
  d.setUTCMonth(d.getUTCMonth() + months);
  return fromUTC(d);
}

export function monthKey(date: ISODate): string {
  return date.slice(0, 7);
}

/** "December 14, 2026" */
export function formatLong(date: ISODate): string {
  const d = toUTC(date);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** "Monday, December 14, 2026" */
export function formatWithWeekday(date: ISODate): string {
  return `${weekdayName(date)}, ${formatLong(date)}`;
}

/** "Dec 14" */
export function formatShort(date: ISODate): string {
  const d = toUTC(date);
  return `${MONTH_NAMES[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}`;
}

export function formatMonthYear(date: ISODate): string {
  const d = toUTC(date);
  return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "December 14–18, 2026", "December 28, 2026 – January 1, 2027" */
export function formatRange(start: ISODate, end: ISODate): string {
  if (start === end) return formatLong(start);
  const a = toUTC(start);
  const b = toUTC(end);
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return `${formatLong(start)} – ${formatLong(end)}`;
  if (a.getUTCMonth() !== b.getUTCMonth()) {
    return `${MONTH_NAMES[a.getUTCMonth()]} ${a.getUTCDate()} – ${MONTH_NAMES[b.getUTCMonth()]} ${b.getUTCDate()}, ${b.getUTCFullYear()}`;
  }
  return `${MONTH_NAMES[a.getUTCMonth()]} ${a.getUTCDate()}–${b.getUTCDate()}, ${a.getUTCFullYear()}`;
}

export interface ZonedNow {
  date: ISODate;
  /** minutes since local midnight in the configured timezone */
  minutes: number;
  time: string; // HH:MM
  iso: string; // full UTC ISO timestamp
}

/**
 * The current date/time as seen in an IANA timezone (default Asia/Manila).
 * Uses Intl so it is correct regardless of the host OS timezone.
 */
export function nowInTimezone(timezone: string, now: Date = new Date()): ZonedNow {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const time = `${hour}:${get('minute')}`;
  return { date, time, minutes: +hour * 60 + +get('minute'), iso: now.toISOString() };
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
