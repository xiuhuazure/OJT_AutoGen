import { describe, expect, it } from 'vitest';
import { calculateSessions } from '@/services/time/hours';

const pair = (time_in: string | null, time_out: string | null) => ({ time_in, time_out });
describe('multiple work sessions', () => {
  it('sums work and excludes gaps without deducting them twice', () => {
    expect(calculateSessions([pair('08:00', '12:00'), pair('13:00', '17:00')]).minutes).toBe(480);
    expect(calculateSessions([pair('08:00', '12:00'), pair('13:00', '17:00')], 15).minutes).toBe(465);
  });
  it('rejects overlaps, reversed order, incomplete pairs and invalid deductions', () => {
    for (const sessions of [[pair('08:00', '12:00'), pair('11:00', '13:00')], [pair('13:00', '17:00'), pair('08:00', '12:00')], [pair('08:00', null)]]) {
      expect(calculateSessions(sessions).valid).toBe(false);
      expect(calculateSessions(sessions).minutes).toBe(0);
    }
    expect(calculateSessions([pair('08:00', '09:00')], 60).valid).toBe(false);
    expect(calculateSessions([pair('08:00', '09:00')], -1).valid).toBe(false);
    expect(calculateSessions([]).valid).toBe(false);
  });
  it('allows adjacent sessions and overnight only when enabled', () => {
    expect(calculateSessions([pair('08:00', '10:00'), pair('10:00', '12:00')]).minutes).toBe(240);
    expect(calculateSessions([pair('22:00', '02:00'), pair('03:00', '05:00')], 0, true).minutes).toBe(360);
    expect(calculateSessions([pair('22:00', '02:00')]).valid).toBe(false);
  });
});
