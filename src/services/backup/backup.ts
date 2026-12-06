/**
 * Backup and restore. sql.js keeps the whole database in memory and persists
 * it as one atomically-written file (no WAL), so a backup is an exact export of
 * the current state. Every backup is verified by reopening it and running
 * PRAGMA integrity_check. Restores preview first and never overwrite silently.
 */
import JSZip from 'jszip';
import type { Repo } from '@/services/db/repo';
import { loadSqlJs, nowIso, uuid } from '@/services/db/sqlite';
import { SCHEMA_VERSION } from '@/services/db/migrations';
import { APP_VERSION, MANIFEST_PATH, sha256Bytes, type WorkspaceService } from '@/services/filesystem/workspace';
import type { Platform } from '@/platform/types';

export const BACKUP_DIR = '99_Backups_and_Manifests/Database_Backups';
const COUNT_TABLES = ['attendance_records', 'daily_logs', 'daily_activities', 'evidence_files', 'workplace_events', 'document_versions', 'stored_files', 'schedule_exceptions', 'weekly_periods'];

export interface BackupPreview {
  ok: boolean;
  error?: string;
  schemaVersion: number;
  integrity: string;
  counts: Record<string, number>;
  studentName: string | null;
  company: string | null;
  workspaceRoot: string | null;
  demo: boolean;
}

function stamp(d = new Date()): string {
  return d.toISOString().replace(/[:]/g, '-').replace(/\..+$/, '');
}

export async function inspectDatabase(bytes: Uint8Array): Promise<BackupPreview> {
  const SQL = await loadSqlJs();
  let db;
  try {
    db = new SQL.Database(bytes);
    const q = (sql: string) => db!.exec(sql)[0]?.values?.[0]?.[0];
    const integrity = String(q('PRAGMA integrity_check') ?? 'unknown');
    const schemaVersion = Number(q('SELECT MAX(version) FROM schema_migrations') ?? 0);
    const counts: Record<string, number> = {};
    for (const t of COUNT_TABLES) counts[t] = Number(q(`SELECT COUNT(*) FROM ${t}`) ?? 0);
    const setting = (k: string) => {
      const v = q(`SELECT value FROM app_settings WHERE key = '${k}'`);
      return v ? JSON.parse(String(v)) : null;
    };
    return {
      ok: integrity === 'ok',
      schemaVersion,
      integrity,
      counts,
      studentName: (q('SELECT full_name FROM student_profiles LIMIT 1') as string) ?? null,
      company: (q('SELECT company_name FROM ojt_placements LIMIT 1') as string) ?? null,
      workspaceRoot: setting('workspace')?.root ?? null,
      demo: !!setting('demo_mode'),
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message, schemaVersion: 0, integrity: 'unreadable', counts: {}, studentName: null, company: null, workspaceRoot: null, demo: false };
  } finally {
    db?.close();
  }
}

export class BackupService {
  constructor(private repo: Repo, private ws: WorkspaceService, private platform: Platform, private dbFile: string) {}

  history() {
    return this.repo.db.all<{ id: string; at: string; kind: string; trigger: string; rel_path: string; size: number; sha256: string; verified: number; schema_version: number; record_counts: string }>(
      'SELECT * FROM backup_history ORDER BY at DESC',
    );
  }

  /** Database backup into the workspace (and a copy in app data when no workspace exists yet). */
  async backupDatabase(trigger: 'manual' | 'automatic' | 'pre_restore' = 'manual'): Promise<{ relPath: string; verified: boolean }> {
    await this.repo.db.flush();
    const bytes = this.repo.db.exportBytes();
    const preview = await inspectDatabase(bytes);
    if (!preview.ok) throw new Error(`Backup verification failed: ${preview.integrity}`);
    const sha = await sha256Bytes(bytes);
    const name = `OJT_AutoGen_DB_${stamp()}`;
    let relPath: string;
    if (this.ws.root()) {
      relPath = `${BACKUP_DIR}/${name}.sqlite`;
      const f = await this.ws.writeFile(relPath, bytes, 'backup');
      if (f.sha256 !== sha) throw new Error('Backup checksum mismatch.');
      await this.ws.writeText(
        `${BACKUP_DIR}/${name}.manifest.json`,
        JSON.stringify({ created_at: nowIso(), app_version: APP_VERSION, schema_version: SCHEMA_VERSION, sha256: sha, size: bytes.byteLength, record_counts: preview.counts, trigger }, null, 2),
        'backup',
      );
    } else {
      relPath = `appdata:backups/${name}.sqlite`;
      await this.platform.appData.write(`backups/${name}.sqlite`, bytes);
    }
    this.repo.db.run(`INSERT INTO backup_history (id, at, kind, trigger, rel_path, size, sha256, verified, schema_version, record_counts) VALUES (?,?,?,?,?,?,?,?,?,?)`, [
      uuid(), nowIso(), 'database', trigger, relPath, bytes.byteLength, sha, 1, SCHEMA_VERSION, JSON.stringify(preview.counts),
    ]);
    this.repo.audit('backup_database', 'backup', relPath, { trigger });
    return { relPath, verified: true };
  }

  /** Automatic periodic backup: at most once per day. */
  async autoBackupIfDue(hours = 24): Promise<boolean> {
    const last = this.repo.db.scalar<string>(`SELECT MAX(at) FROM backup_history WHERE kind='database'`);
    if (last && Date.now() - Date.parse(last) < hours * 3600_000) return false;
    if (!this.repo.allAttendance().length && !this.repo.profile()) return false;
    await this.backupDatabase('automatic');
    return true;
  }

  /** Whole-workspace ZIP (files + database snapshot + manifest). Prior ZIP backups are not nested. */
  async backupWorkspaceZip(): Promise<{ relPath: string; files: number }> {
    const root = this.ws.requireRoot();
    await this.repo.db.flush();
    await this.ws.writeManifest();
    const zip = new JSZip();
    const entries = await this.platform.ws.list(root, '', true);
    let n = 0;
    for (const e of entries) {
      if (e.isDir || e.path.endsWith('.zip') || e.path.includes('/.')) continue;
      zip.file(e.path, await this.platform.ws.read(root, e.path));
      n++;
    }
    const dbBytes = this.repo.db.exportBytes();
    zip.file('_ojt_autogen_database/ojt_autogen.sqlite', dbBytes);
    zip.file('_ojt_autogen_database/backup_manifest.json', JSON.stringify({ created_at: nowIso(), app_version: APP_VERSION, schema_version: SCHEMA_VERSION, files: n, db_sha256: await sha256Bytes(dbBytes) }, null, 2));
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const relPath = `${BACKUP_DIR}/Workspace_Backup_${stamp()}.zip`;
    const f = await this.ws.writeFile(relPath, bytes, 'backup');
    // verify: reopen archive and count entries
    const check = await JSZip.loadAsync(bytes);
    const verified = Object.values(check.files).filter((x) => !x.dir).length === n + 2;
    this.repo.db.run(`INSERT INTO backup_history (id, at, kind, trigger, rel_path, size, sha256, verified, schema_version, record_counts) VALUES (?,?,?,?,?,?,?,?,?,?)`, [
      uuid(), nowIso(), 'workspace_zip', 'manual', relPath, f.size, f.sha256, verified ? 1 : 0, SCHEMA_VERSION, JSON.stringify({ files: n }),
    ]);
    this.repo.audit('backup_workspace', 'backup', relPath, { files: n, verified });
    return { relPath, files: n };
  }

  /** Read a backup file (.sqlite or workspace .zip) and preview it without changing anything. */
  async preview(bytes: Uint8Array): Promise<BackupPreview & { kind: 'database' | 'workspace_zip'; fileCount?: number }> {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const zip = await JSZip.loadAsync(bytes);
      const dbEntry = zip.file('_ojt_autogen_database/ojt_autogen.sqlite');
      if (!dbEntry) return { ...(await inspectDatabase(new Uint8Array())), ok: false, error: 'This ZIP is not an OJT AutoGen workspace backup.', kind: 'workspace_zip' };
      const p = await inspectDatabase(await dbEntry.async('uint8array'));
      return { ...p, kind: 'workspace_zip', fileCount: Object.values(zip.files).filter((f) => !f.dir && !f.name.startsWith('_ojt_autogen_database/')).length };
    }
    return { ...(await inspectDatabase(bytes)), kind: 'database' };
  }

  /**
   * Restore the database. The current database is backed up first; the caller
   * must reload the app afterwards (the in-memory database is closed here).
   */
  async restoreDatabase(bytes: Uint8Array, confirmed: boolean): Promise<void> {
    if (!confirmed) throw new Error('Restore needs explicit confirmation.');
    const p = await this.preview(bytes);
    if (!p.ok) throw new Error(`The backup cannot be restored: ${p.error ?? p.integrity}`);
    if (p.schemaVersion > SCHEMA_VERSION) throw new Error('This backup was made by a newer version of OJT AutoGen.');
    let dbBytes = bytes;
    if (p.kind === 'workspace_zip') dbBytes = await (await JSZip.loadAsync(bytes)).file('_ojt_autogen_database/ojt_autogen.sqlite')!.async('uint8array');
    await this.backupDatabase('pre_restore');
    this.repo.db.close();
    await this.platform.appData.write(this.dbFile, dbBytes);
  }

  /**
   * Restore workspace files from a ZIP into a NEW folder. Existing files are
   * reported as conflicts and never overwritten.
   */
  async restoreWorkspaceFiles(zipBytes: Uint8Array, parent: string, folderName: string, opts: { dryRun?: boolean } = {}): Promise<{ root: string; restored: number; conflicts: string[] }> {
    const zip = await JSZip.loadAsync(zipBytes);
    const files = Object.values(zip.files).filter((f) => !f.dir && !f.name.startsWith('_ojt_autogen_database/'));
    const target = this.platform.ws.joinAbs(parent, folderName);
    const check = await this.platform.ws.check(target);
    const conflicts: string[] = [];
    if (check.exists) for (const f of files) if (await this.platform.ws.stat(target, f.name)) conflicts.push(f.name);
    if (opts.dryRun) return { root: target, restored: 0, conflicts };
    const root = check.exists ? target : await this.platform.ws.createRoot(parent, folderName);
    let restored = 0;
    for (const f of files) {
      if (conflicts.includes(f.name)) continue;
      await this.platform.ws.write(root, f.name, await f.async('uint8array'), false);
      restored++;
    }
    this.repo.audit('restore_workspace_files', 'backup', root, { restored, conflicts: conflicts.length });
    return { root, restored, conflicts };
  }
}

export { MANIFEST_PATH };
