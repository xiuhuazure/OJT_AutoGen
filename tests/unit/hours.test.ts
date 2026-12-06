import { describe, expect, it } from 'vitest';
import { calculateRenderedHours, formatTime12, mergeIntervals } from '@/services/time/hours';
import { addDays, eachDate, formatRange, nowInTimezone, startOfWeek, weekday } from '@/services/time/dates';

describe('hour calculation (deterministic)', () => {
  it('8:00–17:00 with a 1-hour break renders 8.0 hours', () => {
    const r = calculateRenderedHours({ timeIn: '08:00', timeOut: '17:00', breakMinutes: 60 });
    expect(r.valid).toBe(true);
    expect(r.hours).toBe(8);
    expect(r.minutes).toBe(480);
  });

  it('subtracts multiple break segments', () => {
    const r = calculateRenderedHours({
      timeIn: '08:00', timeOut: '17:00',
      breaks: [{ start: '10:00', end: '10:15' }, { start: '12:00', end: '13:00' }, { start: '15:00', end: '15:15' }],
    });
    expect(r.minutes).toBe(540 - 90);
  });

  it('does not double-count overlapping breaks', () => {
    const r = calculateRenderedHours({ timeIn: '08:00', timeOut: '17:00', breaks: [{ start: '12:00', end: '13:00' }, { start: '12:30', end: '13:15' }] });
    expect(r.unpaidBreakMinutes).toBe(75);
    expect(mergeIntervals([[1, 5], [3, 8], [10, 12]])).toEqual([[1, 8], [10, 12]]);
  });

  it('ignores paid breaks', () => {
    const r = calculateRenderedHours({ timeIn: '08:00', timeOut: '17:00', breaks: [{ start: '12:00', end: '13:00' }, { start: '15:00', end: '15:15', paid: true }] });
    expect(r.minutes).toBe(480);
  });

  it('flags missing time in / time out', () => {
    expect(calculateRenderedHours({ timeIn: null, timeOut: '17:00' }).issues.map((i) => i.code)).toContain('MISSING_TIME_IN');
    expect(calculateRenderedHours({ timeIn: '08:00', timeOut: '' }).issues.map((i) => i.code)).toContain('MISSING_TIME_OUT');
  });

  it('rejects a break longer than the shift', () => {
    const r = calculateRenderedHours({ timeIn: '08:00', timeOut: '09:00', breakMinutes: 90 });
    expect(r.valid).toBe(false);
    expect(r.issues[0].code).toBe('BREAK_EXCEEDS_SHIFT');
  });

  it('rejects time out before time in unless overnight shifts are allowed', () => {
    expect(calculateRenderedHours({ timeIn: '22:00', timeOut: '06:00', breakMinutes: 60 }).valid).toBe(false);
    const r = calculateRenderedHours({ timeIn: '22:00', timeOut: '06:00', breakMinutes: 60, allowOvernight: true });
    expect(r.valid).toBe(true);
    expect(r.hours).toBe(7);
  });

  it('flags unusually long shifts', () => {
    const r = calculateRenderedHours({ timeIn: '06:00', timeOut: '21:00', breakMinutes: 60 });
    expect(r.issues.map((i) => i.code)).toContain('LONG_SHIFT');
  });

  it('half-day', () => {
    expect(calculateRenderedHours({ timeIn: '08:00', timeOut: '12:00', breakMinutes: 0 }).hours).toBe(4);
  });

  it('rejects invalid formats', () => {
    expect(calculateRenderedHours({ timeIn: '8am', timeOut: '17:00' }).valid).toBe(false);
  });

  it('formats 12-hour time', () => {
    expect(formatTime12('08:00')).toBe('8:00 AM');
    expect(formatTime12('17:00')).toBe('5:00 PM');
    expect(formatTime12('12:30')).toBe('12:30 PM');
  });
});

describe('dates', () => {
  it('handles month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(eachDate('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(formatRange('2026-12-28', '2027-01-01')).toBe('December 28, 2026 – January 1, 2027');
    expect(formatRange('2026-12-14', '2026-12-18')).toBe('December 14–18, 2026');
  });
  it('week starts on Monday', () => {
    expect(weekday('2026-12-14')).toBe(1);
    expect(startOfWeek('2026-12-18')).toBe('2026-12-14');
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14');
  });
  it('is immune to DST in date arithmetic', () => {
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
  });
  it('computes "now" in Asia/Manila regardless of host timezone', () => {
    const n = nowInTimezone('Asia/Manila', new Date('2026-12-14T16:30:00Z'));
    expect(n.date).toBe('2026-12-15');
    expect(n.time).toBe('00:30');
  });
});
