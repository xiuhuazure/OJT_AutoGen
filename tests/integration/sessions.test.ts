import { expect, it } from 'vitest';
import { openDatabase } from '@/services/db/sqlite';
import { Repo } from '@/services/db/repo';
import { DailyService } from '@/services/daily/daily';
import { WeeklyService } from '@/services/weekly/weekly';
import type { WorkspaceService } from '@/services/filesystem/workspace';

it('persists sessions and exports every pair without changing legacy attendance', async () => {
  const db = await openDatabase({ bytes: null, persist: null });
  let reopened: Awaited<ReturnType<typeof openDatabase>> | undefined;
  try {
    const repo = new Repo(db);
    repo.ensureReferenceData();
    const ws = {} as WorkspaceService;
    const daily = new DailyService(repo, ws, null);
    const sessions = [{ time_in: '08:00', time_out: '12:00' }, { time_in: '13:00', time_out: '17:00' }];
    const saved = daily.saveAttendance('2026-12-14', { status: 'present', time_in: '08:00', time_out: '17:00', sessions, break_minutes: 0 });
    expect(saved.ok).toBe(true);
    expect(saved.record?.rendered_minutes).toBe(480);
    reopened = await openDatabase({ bytes: db.exportBytes(), persist: null });
    expect(new Repo(reopened).attendance('2026-12-14')?.sessions).toEqual(sessions);
    const rows = new WeeklyService(repo, ws).dtrPeriodForRange('2026-12-14', '2026-12-14', 'test', 'test').rows;
    expect(rows[0].timeIn).toBe('8:00 AM\n1:00 PM');
    expect(rows[0].timeOut).toBe('12:00 PM\n5:00 PM');
    expect(daily.saveAttendance('2026-12-15', { status: 'present', time_in: '08:00', time_out: '17:00', break_minutes: 60 }).record?.rendered_minutes).toBe(480);
    expect(daily.saveAttendance('2026-12-14', { status: 'absent', time_in: null, time_out: null, sessions }).record?.sessions).toEqual([]);
  } finally { reopened?.close(); db.close(); }
});
