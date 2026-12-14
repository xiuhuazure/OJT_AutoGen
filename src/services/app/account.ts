import { openDatabase } from '@/services/db/sqlite';
import { Repo } from '@/services/db/repo';

export type AccountAction = 'reset' | 'delete';

/** Build a replacement without touching the active records until it is ready. */
export async function freshAccount(repo: Repo, action: AccountAction, locateFile?: (name: string) => string): Promise<Uint8Array> {
  const fresh = await openDatabase({ bytes: null, persist: null, locateFile });
  try {
    if (action === 'reset') {
      for (const table of ['student_profiles', 'ojt_placements', 'ojt_schedules']) {
        for (const row of repo.db.all<Record<string, string | number | null>>(`SELECT * FROM ${table}`)) {
          const columns = Object.keys(row);
          fresh.run(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`, Object.values(row));
        }
      }
    }
    new Repo(fresh).ensureReferenceData();
    return fresh.exportBytes();
  } finally { fresh.close(); }
}
