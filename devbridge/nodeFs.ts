/**
 * Node implementation of the workspace filesystem commands.
 * Used by (1) the Vite dev bridge so the UI can run in a normal browser during
 * development and end-to-end tests while still writing REAL files to disk, and
 * (2) the Node platform used by integration tests. The production desktop app
 * uses the equivalent Rust commands in src-tauri/src/workspace.rs.
 */
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs, constants as fsConstants } from 'node:fs';
import path from 'node:path';

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function safeJoin(root: string, rel: string): string {
  if (!root || !path.isAbsolute(root)) throw new Error('Workspace root must be an absolute path.');
  if (rel.includes('\0')) throw new Error('Path contains a null byte.');
  const norm = rel.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) throw new Error('Absolute paths are not allowed.');
  const parts = norm.split('/').filter(Boolean);
  for (const p of parts) {
    if (p === '..' || p === '.') throw new Error('Path traversal is not allowed.');
    if (/[<>:"|?*\u0000-\u001f]/.test(p) || RESERVED.test(p)) throw new Error(`Invalid path segment "${p}".`);
  }
  const resolvedRoot = path.resolve(root);
  const full = path.resolve(resolvedRoot, ...parts);
  if (full !== resolvedRoot && !full.startsWith(resolvedRoot + path.sep)) throw new Error('Path escapes the workspace.');
  return full;
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function checkRoot(root: string): Promise<{ exists: boolean; writable: boolean; error?: string }> {
  try {
    const st = await fs.stat(root);
    if (!st.isDirectory()) return { exists: false, writable: false, error: 'Path is not a folder.' };
  } catch {
    return { exists: false, writable: false, error: 'Folder does not exist or is not reachable.' };
  }
  try {
    await fs.access(root, fsConstants.W_OK);
    const probe = path.join(root, `.ojt_write_probe_${randomUUID()}`);
    await fs.writeFile(probe, 'ok');
    await fs.unlink(probe);
    return { exists: true, writable: true };
  } catch (e) {
    return { exists: true, writable: false, error: `Folder is read-only or locked: ${(e as Error).message}` };
  }
}

export async function createRoot(parent: string, name: string): Promise<string> {
  if (!path.isAbsolute(parent)) throw new Error('Parent folder must be an absolute path.');
  if (!name || /[\\/]/.test(name) || name === '..' || name === '.') throw new Error('Invalid folder name.');
  const full = path.join(parent, name);
  await fs.mkdir(full, { recursive: true });
  return full;
}

export async function ensureDir(root: string, rel: string): Promise<void> {
  await fs.mkdir(safeJoin(root, rel), { recursive: true });
}

/** Atomic write: temp file in the same folder, verify size, then rename. */
export async function writeAtomic(root: string, rel: string, bytes: Uint8Array, overwrite: boolean): Promise<{ size: number; sha256: string }> {
  const full = safeJoin(root, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  if (!overwrite) {
    try {
      await fs.access(full);
      throw new Error(`File already exists: ${rel}`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  const tmp = path.join(path.dirname(full), `.${path.basename(full)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(tmp, bytes);
    const st = await fs.stat(tmp);
    if (st.size !== bytes.byteLength) throw new Error('Temporary file size mismatch.');
    await fs.rename(tmp, full);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
  return { size: bytes.byteLength, sha256: sha256(bytes) };
}

export async function readFile(root: string, rel: string): Promise<Uint8Array> {
  return new Uint8Array(await fs.readFile(safeJoin(root, rel)));
}

export async function stat(root: string, rel: string): Promise<{ size: number; modified: string; isDir: boolean } | null> {
  try {
    const st = await fs.stat(safeJoin(root, rel));
    return { size: st.size, modified: st.mtime.toISOString(), isDir: st.isDirectory() };
  } catch {
    return null;
  }
}

export interface ListEntry {
  path: string;
  isDir: boolean;
  size: number;
  modified: string;
}

export async function list(root: string, rel: string, recursive: boolean): Promise<ListEntry[]> {
  const base = rel ? safeJoin(root, rel) : path.resolve(root);
  const out: ListEntry[] = [];
  async function walk(dir: string) {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') && e.name.endsWith('.tmp')) continue;
      const full = path.join(dir, e.name);
      const st = await fs.stat(full);
      const relPath = path.relative(path.resolve(root), full).split(path.sep).join('/');
      out.push({ path: relPath, isDir: e.isDirectory(), size: st.size, modified: st.mtime.toISOString() });
      if (recursive && e.isDirectory()) await walk(full);
    }
  }
  await walk(base);
  return out;
}

export async function rename(root: string, from: string, to: string): Promise<void> {
  const a = safeJoin(root, from);
  const b = safeJoin(root, to);
  try {
    await fs.access(b);
    throw new Error(`Target already exists: ${to}`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  await fs.mkdir(path.dirname(b), { recursive: true });
  await fs.rename(a, b);
}

export async function hashFile(root: string, rel: string): Promise<string> {
  return sha256(await readFile(root, rel));
}

export async function removeTempFiles(root: string): Promise<number> {
  const entries = await list(root, '', true);
  let n = 0;
  for (const e of entries) {
    if (!e.isDir && /\/\.[^/]+\.tmp$|^\.[^/]+\.tmp$/.test(e.path)) {
      await fs.rm(safeJoin(root, e.path), { force: true });
      n++;
    }
  }
  return n;
}

// ---- application data (database file, preferences) ----

export async function appDataRead(dir: string, name: string): Promise<Uint8Array | null> {
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error('Invalid app data name.');
  try {
    return new Uint8Array(await fs.readFile(path.join(dir, name)));
  } catch {
    return null;
  }
}

export async function appDataWrite(dir: string, name: string, bytes: Uint8Array): Promise<void> {
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error('Invalid app data name.');
  await fs.mkdir(dir, { recursive: true });
  const full = path.join(dir, name);
  const tmp = `${full}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, bytes);
  await fs.rename(tmp, full);
}
