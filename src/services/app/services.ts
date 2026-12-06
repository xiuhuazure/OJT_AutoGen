/**
 * Composition root: opens the SQLite database in the app-data folder and wires
 * every service to the platform port. Real and DEMO DATA modes use separate
 * database files (and separate workspaces), so demo records never mix with
 * the student's actual records.
 */
import { openDatabase, type Db } from '@/services/db/sqlite';
import { Repo } from '@/services/db/repo';
import { WorkspaceService } from '@/services/filesystem/workspace';
import { AIService } from '@/services/ai/provider';
import { DailyService } from '@/services/daily/daily';
import type { Platform } from '@/platform/types';

export type AppMode = 'real' | 'demo';

export const DB_FILES: Record<AppMode, string> = {
  real: 'ojt_autogen.sqlite',
  demo: 'ojt_autogen_DEMO.sqlite',
};

export interface AppServices {
  mode: AppMode;
  platform: Platform;
  db: Db;
  repo: Repo;
  ws: WorkspaceService;
  ai: AIService;
  daily: DailyService;
}

export async function openServices(platform: Platform, mode: AppMode, opts: { locateFile?: (f: string) => string; debounceMs?: number } = {}): Promise<AppServices> {
  const file = DB_FILES[mode];
  const bytes = await platform.appData.read(file);
  const db = await openDatabase({
    bytes,
    persist: (b) => platform.appData.write(file, b),
    locateFile: opts.locateFile,
    debounceMs: opts.debounceMs,
  });
  const repo = new Repo(db);
  repo.ensureReferenceData();
  if (mode === 'demo') repo.setSetting('demo_mode', true);
  const ws = new WorkspaceService(repo, platform);
  const ai = new AIService(platform, () => repo.aiSettings());
  const daily = new DailyService(repo, ws, ai);
  return { mode, platform, db, repo, ws, ai, daily };
}
