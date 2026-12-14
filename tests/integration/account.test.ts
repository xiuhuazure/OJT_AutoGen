import { expect, it } from 'vitest';
import { openDatabase } from '@/services/db/sqlite';
import { Repo } from '@/services/db/repo';
import { freshAccount } from '@/services/app/account';

it('reset keeps identity and schedule; delete starts a blank profile, without mutating the source', async () => {
  const original = await openDatabase({ bytes: null, persist: null });
  const copies: Awaited<ReturnType<typeof openDatabase>>[] = [];
  try {
    const repo = new Repo(original);
    repo.ensureReferenceData();
    original.run("INSERT INTO student_profiles (id,full_name,created_at,updated_at) VALUES ('student','Test Student','now','now')");
    original.run("INSERT INTO ojt_placements (id,company_name,start_date,created_at,updated_at) VALUES ('placement','Test Host','2026-12-14','now','now')");
    original.run("INSERT INTO ojt_schedules (id,version,effective_from,weekday_pattern,created_at) VALUES ('schedule',1,'2026-12-14','{}','now')");
    original.run("INSERT INTO attendance_records (id,date,status,created_at,updated_at) VALUES ('attendance','2026-12-14','absent','now','now')");
    repo.setSetting('workspace', { root: 'test-folder' });
    for (const action of ['reset', 'delete'] as const) {
      const db = await openDatabase({ bytes: await freshAccount(repo, action), persist: null });
      copies.push(db);
      const next = new Repo(db);
      expect(next.allAttendance()).toHaveLength(0);
      expect(next.workspace()).toBeNull();
      expect(next.profile()?.full_name ?? null).toBe(action === 'reset' ? 'Test Student' : null);
      expect(next.schedules()).toHaveLength(action === 'reset' ? 1 : 0);
      expect(next.placement()?.company_name ?? null).toBe(action === 'reset' ? 'Test Host' : null);
    }
    expect(repo.allAttendance()).toHaveLength(1);
    expect(repo.profile()?.full_name).toBe('Test Student');
  } finally { for (const db of copies) db.close(); original.close(); }
});
