/**
 * Deterministic attendance/hour calculations. Never AI-generated.
 * All arithmetic is done in integer minutes.
 */

export type HHMM = string; // 24-hour "HH:MM"
export interface WorkSession { time_in: string | null; time_out: string | null; }

/** Each pair is worked time; gaps between pairs are unpaid automatically. */
export function calculateSessions(sessions: WorkSession[], breakMinutes = 0, allowOvernight = false): HourResult {
  const issues: HourIssue[] = [];
  let gross = 0;
  let previousEnd = -1;
  const anchor = parseTime(sessions[0]?.time_in) ?? 0;
  for (const [index, session] of sessions.entries()) {
    const result = calculateRenderedHours({ timeIn: session.time_in, timeOut: session.time_out, breakMinutes: 0, allowOvernight });
    issues.push(...result.issues.map((i) => ({ ...i, message: `Session ${index + 1}: ${i.message}` })));
    if (!result.valid) continue;
    let start = parseTime(session.time_in)!;
    if (allowOvernight && start < anchor) start += 1440;
    const end = start + result.grossMinutes;
    if (start < previousEnd) issues.push({ code: 'OVERLAPPING_SESSIONS', severity: 'error', message: `Session ${index + 1} overlaps or is out of order. Enter sessions in time order.` });
    if (end - anchor > 1440) issues.push({ code: 'LONG_SHIFT', severity: 'error', message: 'Sessions must fit within one 24-hour attendance day.' });
    previousEnd = end;
    gross += result.grossMinutes;
  }
  if (!sessions.length) issues.push({ code: 'MISSING_TIME_IN', severity: 'error', message: 'Add at least one work session.' });
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0) issues.push({ code: 'NEGATIVE_BREAK', severity: 'error', message: 'Additional unpaid break must be a whole number of minutes, zero or more.' });
  if (gross > 0 && breakMinutes >= gross) issues.push({ code: 'BREAK_EXCEEDS_SHIFT', severity: 'error', message: 'Additional breaks must be shorter than the worked sessions.' });
  if (gross - breakMinutes > LONG_SHIFT_MINUTES) issues.push({ code: 'LONG_SHIFT', severity: 'warning', message: 'Total work exceeds 12 hours. Please check the sessions.' });
  const valid = !issues.some((i) => i.severity === 'error');
  const minutes = valid ? gross - breakMinutes : 0;
  return { minutes, hours: roundHours(minutes), grossMinutes: gross, unpaidBreakMinutes: breakMinutes, issues, valid };
}

export interface BreakSegment {
  start: HHMM;
  end: HHMM;
  paid?: boolean;
}

export interface ShiftInput {
  timeIn: HHMM | null | undefined;
  timeOut: HHMM | null | undefined;
  /** explicit break segments (preferred when known) */
  breaks?: BreakSegment[];
  /** unpaid break minutes when segments are not supplied */
  breakMinutes?: number | null;
  allowOvernight?: boolean;
}

export type HourIssueCode =
  | 'OVERLAPPING_SESSIONS'
  | 'MISSING_TIME_IN'
  | 'MISSING_TIME_OUT'
  | 'INVALID_TIME'
  | 'TIME_OUT_BEFORE_TIME_IN'
  | 'BREAK_EXCEEDS_SHIFT'
  | 'BREAK_OUTSIDE_SHIFT'
  | 'NEGATIVE_BREAK'
  | 'LONG_SHIFT'
  | 'OVERNIGHT_SHIFT';

export interface HourIssue {
  code: HourIssueCode;
  severity: 'error' | 'warning';
  message: string;
}

export interface HourResult {
  /** rendered minutes (0 when not computable) */
  minutes: number;
  hours: number;
  grossMinutes: number;
  unpaidBreakMinutes: number;
  issues: HourIssue[];
  valid: boolean;
}

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function parseTime(value: string | null | undefined): number | null {
  if (value == null || value === '') return null;
  const m = TIME_RE.exec(value.trim());
  if (!m) return NaN;
  return +m[1] * 60 + +m[2];
}

export function formatTime(minutes: number): HHMM {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** "8:00 AM" */
export function formatTime12(value: string | null | undefined): string {
  const mins = parseTime(value ?? '');
  if (mins == null || Number.isNaN(mins)) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function roundHours(minutes: number): number {
  return Math.round((minutes / 60) * 100) / 100;
}

export function formatHours(hours: number, digits = 1): string {
  return (Math.round(hours * 100) / 100).toFixed(digits);
}

/** Merge overlapping [start,end) intervals so breaks are never double-counted. */
export function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  const sorted = intervals.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const LONG_SHIFT_MINUTES = 12 * 60;

export function calculateRenderedHours(input: ShiftInput): HourResult {
  const issues: HourIssue[] = [];
  const tin = parseTime(input.timeIn ?? null);
  const tout = parseTime(input.timeOut ?? null);
  const fail = (): HourResult => ({ minutes: 0, hours: 0, grossMinutes: 0, unpaidBreakMinutes: 0, issues, valid: false });

  if (tin == null) issues.push({ code: 'MISSING_TIME_IN', severity: 'error', message: 'Time in is missing.' });
  if (tout == null) issues.push({ code: 'MISSING_TIME_OUT', severity: 'error', message: 'Time out is missing.' });
  if ((tin != null && Number.isNaN(tin)) || (tout != null && Number.isNaN(tout))) {
    issues.push({ code: 'INVALID_TIME', severity: 'error', message: 'Times must use the HH:MM 24-hour format.' });
  }
  if (tin == null || tout == null || Number.isNaN(tin) || Number.isNaN(tout)) return fail();

  let start = tin;
  let end = tout;
  if (end <= start) {
    if (input.allowOvernight && end < start) {
      end += 1440;
      issues.push({ code: 'OVERNIGHT_SHIFT', severity: 'warning', message: 'This shift crosses midnight. Please confirm it is correct.' });
    } else {
      issues.push({ code: 'TIME_OUT_BEFORE_TIME_IN', severity: 'error', message: 'Time out must be later than time in.' });
      return fail();
    }
  }
  const gross = end - start;

  let unpaid = 0;
  if (input.breaks && input.breaks.length > 0) {
    const intervals: Array<[number, number]> = [];
    for (const b of input.breaks) {
      if (b.paid) continue;
      let bs = parseTime(b.start);
      let be = parseTime(b.end);
      if (bs == null || be == null || Number.isNaN(bs) || Number.isNaN(be)) {
        issues.push({ code: 'INVALID_TIME', severity: 'error', message: 'A break segment has an invalid time.' });
        return fail();
      }
      if (end > 1440 && bs < start) { bs += 1440; be += 1440; }
      if (be <= bs) be += input.allowOvernight ? 1440 : 0;
      if (be <= bs) {
        issues.push({ code: 'NEGATIVE_BREAK', severity: 'error', message: 'A break ends before it starts.' });
        return fail();
      }
      const cs = Math.max(bs, start);
      const ce = Math.min(be, end);
      if (ce <= cs || cs !== bs || ce !== be) {
        issues.push({ code: 'BREAK_OUTSIDE_SHIFT', severity: 'warning', message: 'A break falls partly outside the shift; only the overlapping part was deducted.' });
      }
      if (ce > cs) intervals.push([cs, ce]);
    }
    unpaid = mergeIntervals(intervals).reduce((s, [a, b]) => s + (b - a), 0);
  } else {
    const bm = input.breakMinutes ?? 0;
    if (bm < 0) {
      issues.push({ code: 'NEGATIVE_BREAK', severity: 'error', message: 'Break duration cannot be negative.' });
      return fail();
    }
    unpaid = bm;
  }

  if (unpaid >= gross) {
    issues.push({ code: 'BREAK_EXCEEDS_SHIFT', severity: 'error', message: 'Break time is equal to or longer than the shift.' });
    return { ...fail(), grossMinutes: gross, unpaidBreakMinutes: unpaid };
  }
  const minutes = gross - unpaid;
  if (minutes > LONG_SHIFT_MINUTES) {
    issues.push({ code: 'LONG_SHIFT', severity: 'warning', message: 'Unusually long shift (over 12 hours). Please review for overtime approval.' });
  }
  return {
    minutes,
    hours: roundHours(minutes),
    grossMinutes: gross,
    unpaidBreakMinutes: unpaid,
    issues,
    valid: !issues.some((i) => i.severity === 'error'),
  };
}
