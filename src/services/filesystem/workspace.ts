/**
 * Local workspace automation: folder structure, atomic versioned writes,
 * file registration (checksums), manifest, and reconciliation.
 * All filesystem access goes through the Platform port.
 */
import type { Platform } from '@/platform/types';
import type { Repo } from '@/services/db/repo';
import { nowIso } from '@/services/db/sqlite';
import type { StoredFile } from '@/types/domain';
import { assertSafeRelativePath, basenameRel, dirnameRel, extname, mimeFromExt, nextVersion, sanitizeFilename, versionSuffix } from './paths';

export const WORKSPACE_FOLDERS = [
  '00_Profile_and_Settings',
  '01_Pre_Deployment_Documents/Endorsement_Letter',
  '01_Pre_Deployment_Documents/MOA_and_Company_Acceptance',
  '01_Pre_Deployment_Documents/CV_and_Resume',
  '01_Pre_Deployment_Documents/Pre_OJT_Orientation_Form',
  '02_Daily_Records',
  '03_DTR/Weekly',
  '03_DTR/Monthly',
  '03_DTR/Complete_Period',
  '04_Weekly_Training_Journals',
  '05_Weekly_Accomplishment_Reports',
  '06_Task_Evidence',
  '07_Workplace_Evidence',
  '08_Narrative_Report/Drafts',
  '08_Narrative_Report/Approved',
  '08_Narrative_Report/Exports',
  '09_Practicum_Portfolio/Technical_Evidence',
  '09_Practicum_Portfolio/Workplace_Evidence',
  '09_Practicum_Portfolio/Certificates',
  '09_Practicum_Portfolio/Project_Outputs',
  '09_Practicum_Portfolio/Portfolio_Exports',
  '10_Company_Evaluation_and_Completion/Company_Evaluation',
  '10_Company_Evaluation_and_Completion/Certificate_of_Completion',
  '11_Final_Defense/Slides',
  '11_Final_Defense/Speaker_Notes',
  '11_Final_Defense/Supporting_Visuals',
  '12_Final_Submission_Packages/Drafts',
  '12_Final_Submission_Packages/Final',
  '99_Backups_and_Manifests/Database_Backups',
  '99_Backups_and_Manifests/Workspace_Manifests',
  '99_Backups_and_Manifests/Recovery_Reports',
  '99_Backups_and_Manifests/Archived',
];

export const MANIFEST_PATH = '00_Profile_and_Settings/Workspace_Manifest.json';
export const APP_VERSION = '0.1.0';

export interface WorkspaceStatus {
  configured: boolean;
  root: string | null;
  accessible: boolean;
  writable: boolean;
  error: string | null;
  lastWriteOk: boolean;
  lastWriteAt: string | null;
  lastWriteError: string | null;
  lastBackupAt: string | null;
  checkedAt: string;
}

export interface ReconcileReport {
  checkedAt: string;
  ok: number;
  missing: StoredFile[];
  changed: Array<StoredFile & { actualSha: string }>;
  orphaned: string[];
  tempFilesRemoved: number;
}

const enc = new TextEncoder();

export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class WorkspaceService {
  lastWrite: { ok: boolean; at: string | null; error: string | null } = { ok: true, at: null, error: null };

  constructor(private repo: Repo, private platform: Platform) {}

  root(): string | null {
    return this.repo.workspace()?.root ?? null;
  }

  requireRoot(): string {
    const r = this.root();
    if (!r) throw new Error('No OJT workspace folder has been selected yet. Choose one in Local Files & Backups.');
    return r;
  }

  abs(rel: string): string {
    return this.platform.ws.joinAbs(this.requireRoot(), rel);
  }

  /** Creates the workspace root (if needed) and the full folder tree. Reports what was created. */
  async create(parent: string, name: string): Promise<{ root: string; created: string[] }> {
    const safeName = sanitizeFilename(name, 'OJT_AutoGen_Workspace');
    const root = await this.platform.ws.createRoot(parent, safeName);
    return this.adopt(root);
  }

  async adopt(root: string): Promise<{ root: string; created: string[] }> {
    const check = await this.platform.ws.check(root);
    if (!check.exists) throw new Error(check.error ?? 'The selected folder is not accessible.');
    if (!check.writable) throw new Error(check.error ?? 'The selected folder is read-only.');
    const created: string[] = [];
    for (const f of WORKSPACE_FOLDERS) {
      const st = await this.platform.ws.stat(root, f);
      if (!st) {
        await this.platform.ws.ensureDir(root, f);
        created.push(f);
      }
    }
    const prev = this.repo.workspace();
    this.repo.setSetting('workspace', { root, name: basenameRel(root.replace(/\\/g, '/')), createdAt: prev?.root === root ? prev.createdAt : nowIso() });
    this.repo.audit('workspace_selected', 'workspace', root, { created: created.length });
    await this.writeManifest();
    return { root, created };
  }

  async status(): Promise<WorkspaceStatus> {
    const root = this.root();
    const lastBackup = this.repo.db.get<{ at: string }>('SELECT at FROM backup_history WHERE verified = 1 ORDER BY at DESC LIMIT 1');
    const base = {
      lastWriteOk: this.lastWrite.ok, lastWriteAt: this.lastWrite.at, lastWriteError: this.lastWrite.error,
      lastBackupAt: lastBackup?.at ?? null, checkedAt: nowIso(),
    };
    if (!root) return { configured: false, root: null, accessible: false, writable: false, error: null, ...base };
    try {
      const c = await this.platform.ws.check(root);
      return { configured: true, root, accessible: c.exists, writable: c.writable, error: c.error ?? null, ...base };
    } catch (e) {
      return { configured: true, root, accessible: false, writable: false, error: (e as Error).message, ...base };
    }
  }

  private noteWrite(ok: boolean, error: string | null = null) {
    this.lastWrite = { ok, at: nowIso(), error };
  }

  /**
   * Write bytes atomically and register the file. Never overwrites an existing
   * file unless `overwrite` (used only for manifests/snapshots).
   */
  async writeFile(rel: string, bytes: Uint8Array, origin: StoredFile['origin'], originalName = '', overwrite = false): Promise<StoredFile> {
    const root = this.requireRoot();
    const safe = assertSafeRelativePath(rel);
    if (bytes.byteLength === 0) throw new Error('Refusing to save an empty file.');
    try {
      const res = await this.platform.ws.write(root, safe, bytes, overwrite);
      const st = await this.platform.ws.stat(root, safe);
      if (!st || st.size !== bytes.byteLength) throw new Error('Saved file failed the integrity check (size mismatch).');
      const expected = await sha256Bytes(bytes);
      if (res.sha256 && res.sha256 !== expected) throw new Error('Saved file failed the integrity check (checksum mismatch).');
      this.noteWrite(true);
      const existing = this.repo.fileByPath(safe);
      if (existing) {
        this.repo.db.run('UPDATE stored_files SET size = ?, sha256 = ?, mime = ? WHERE id = ?', [bytes.byteLength, expected, mimeFromExt(extname(safe)), existing.id]);
        return this.repo.file(existing.id)!;
      }
      return this.repo.insertFile({ rel_path: safe, original_name: originalName || basenameRel(safe), size: bytes.byteLength, mime: mimeFromExt(extname(safe)), sha256: expected, origin });
    } catch (e) {
      this.noteWrite(false, (e as Error).message);
      throw e;
    }
  }

  async writeText(rel: string, text: string, origin: StoredFile['origin'], overwrite = false): Promise<StoredFile> {
    return this.writeFile(rel, enc.encode(text), origin, '', overwrite);
  }

  async readFile(rel: string): Promise<Uint8Array> {
    return this.platform.ws.read(this.requireRoot(), assertSafeRelativePath(rel));
  }

  async exists(rel: string): Promise<boolean> {
    return !!(await this.platform.ws.stat(this.requireRoot(), assertSafeRelativePath(rel)));
  }

  /** Store an uploaded ORIGINAL under a folder with a sanitized, unique name. Duplicate content is detected by checksum. */
  async storeOriginal(folderRel: string, name: string, bytes: Uint8Array): Promise<{ file: StoredFile; duplicateOf: StoredFile | null }> {
    const root = this.requireRoot();
    const folder = assertSafeRelativePath(folderRel);
    const sha = await sha256Bytes(bytes);
    const duplicateOf = this.repo.filesBySha(sha).find((f) => f.origin === 'original') ?? null;
    const clean = sanitizeFilename(name, 'file');
    const dot = clean.lastIndexOf('.');
    const stem = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : '';
    let candidate = `${folder}/${clean}`;
    for (let i = 2; await this.platform.ws.stat(root, candidate); i++) candidate = `${folder}/${stem}_${i}${ext}`;
    const file = await this.writeFile(candidate, bytes, 'original', name);
    return { file, duplicateOf };
  }

  /**
   * Write a generated document as `<stem>_vNNN.<ext>`, choosing the next free
   * version across all formats so DOCX/PDF of the same generation share a number.
   */
  async nextVersionFor(folderRel: string, stem: string): Promise<number> {
    const root = this.requireRoot();
    const entries = await this.platform.ws.list(root, folderRel, false).catch(() => []);
    const fromDisk = nextVersion(entries.map((e) => basenameRel(e.path)), stem);
    const fromDb = nextVersion(this.repo.allFiles().filter((f) => dirnameRel(f.rel_path) === folderRel).map((f) => basenameRel(f.rel_path)), stem);
    return Math.max(fromDisk, fromDb);
  }

  versionedName(stem: string, version: number, ext: string): string {
    return `${stem}_${versionSuffix(version)}.${ext}`;
  }

  async writeManifest(): Promise<void> {
    const root = this.root();
    if (!root) return;
    const profile = this.repo.profile();
    const placement = this.repo.placement();
    const ws = this.repo.workspace();
    const docs = this.repo.documentVersions();
    const docByFile = new Map(docs.map((d) => [d.file_id, d]));
    const manifest = {
      app: 'OJT AutoGen',
      appVersion: APP_VERSION,
      workspaceId: this.repo.getSetting('workspace_id', ''),
      student: profile ? { name: profile.full_name, program: profile.degree_program, institution: profile.institution } : null,
      placement: placement ? { company: placement.company_name, start: placement.start_date } : null,
      createdAt: ws?.createdAt ?? nowIso(),
      updatedAt: nowIso(),
      folders: WORKSPACE_FOLDERS,
      files: this.repo.allFiles().map((f) => {
        const d = docByFile.get(f.id);
        return {
          id: f.id, path: f.rel_path, type: f.mime, size: f.size, sha256: f.sha256, created: f.created_at,
          origin: f.origin, status: f.archived_at ? 'archived' : d?.status ?? (f.origin === 'original' ? 'original' : 'active'),
          documentType: d?.doc_type, scope: d?.scope_key, version: d?.version, sourceRecordIds: d?.source_ids,
        };
      }),
    };
    try {
      await this.platform.ws.write(root, MANIFEST_PATH, enc.encode(JSON.stringify(manifest, null, 2)), true);
      this.noteWrite(true);
    } catch (e) {
      this.noteWrite(false, (e as Error).message);
    }
  }

  /** Scan the workspace and compare with the database: missing, changed, orphaned files. */
  async reconcile(): Promise<ReconcileReport> {
    const root = this.requireRoot();
    const tempFilesRemoved = await this.platform.ws.cleanupTemp(root).catch(() => 0);
    const files = this.repo.allFiles().filter((f) => !f.archived_at);
    const missing: StoredFile[] = [];
    const changed: Array<StoredFile & { actualSha: string }> = [];
    let ok = 0;
    for (const f of files) {
      const st = await this.platform.ws.stat(root, f.rel_path);
      if (!st) {
        missing.push(f);
        continue;
      }
      if (st.size !== f.size) {
        changed.push({ ...f, actualSha: await this.platform.ws.sha256(root, f.rel_path) });
        continue;
      }
      const sha = await this.platform.ws.sha256(root, f.rel_path);
      if (sha !== f.sha256) changed.push({ ...f, actualSha: sha });
      else ok++;
    }
    const known = new Set(files.map((f) => f.rel_path));
    known.add(MANIFEST_PATH);
    const all = await this.platform.ws.list(root, '', true);
    const orphaned = all
      .filter((e) => !e.isDir && !known.has(e.path) && !e.path.startsWith('02_Daily_Records/') && !e.path.startsWith('99_Backups_and_Manifests/') && !basenameRel(e.path).startsWith('.'))
      .map((e) => e.path);
    const report: ReconcileReport = { checkedAt: nowIso(), ok, missing, changed, orphaned, tempFilesRemoved };
    this.repo.audit('reconcile', 'workspace', '', { ok, missing: missing.length, changed: changed.length, orphaned: orphaned.length });
    return report;
  }

  /** Soft-delete: move a file into 99_Backups_and_Manifests/Archived and mark archived (never permanent deletion). */
  async archiveFile(fileId: string): Promise<void> {
    const f = this.repo.file(fileId);
    if (!f) return;
    const root = this.requireRoot();
    const target = `99_Backups_and_Manifests/Archived/${Date.now()}_${basenameRel(f.rel_path)}`;
    if (await this.platform.ws.stat(root, f.rel_path)) await this.platform.ws.rename(root, f.rel_path, target);
    this.repo.db.run('UPDATE stored_files SET archived_at = ?, rel_path = ? WHERE id = ?', [nowIso(), target, fileId]);
    this.repo.audit('archive', 'file', fileId, { from: f.rel_path, to: target });
  }

  async open(rel: string): Promise<void> {
    const root = this.requireRoot();
    if (!(await this.platform.ws.stat(root, rel))) throw new Error('This file was moved or deleted outside OJT AutoGen. Run "Check workspace" to reconcile.');
    await this.platform.opener.open(this.abs(rel));
  }

  async reveal(rel: string): Promise<void> {
    const root = this.requireRoot();
    if (!(await this.platform.ws.stat(root, rel))) throw new Error('This file was moved or deleted outside OJT AutoGen.');
    await this.platform.opener.reveal(this.abs(rel));
  }

  async openRoot(): Promise<void> {
    await this.platform.opener.open(this.requireRoot());
  }
}

export function weekFolder(week: number): string {
  return `Week_${String(week).padStart(2, '0')}`;
}
