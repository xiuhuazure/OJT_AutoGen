import type { FileEntry, Platform, RootCheck } from './types';

/**
 * Web platform (hosted build). Nothing is uploaded: the database and settings
 * live in this browser's IndexedDB, and the workspace is either
 *
 *  - a real folder on the student's computer, picked with the File System
 *    Access API (Chrome, Edge, and other Chromium browsers), or
 *  - "browser storage": a private file area inside IndexedDB, for browsers
 *    without folder access (Firefox, Safari). Files are downloaded on open.
 *
 * Workspace roots are strings, like on the desktop:
 *   browser-folder:<id>:<folder name>/<child>/…   (picked folder handle)
 *   browser-storage/<child>/…                     (IndexedDB file area)
 *
 * The same path rules as the desktop app apply: relative paths only, no
 * traversal, no reserved names, and writes never overwrite unless asked.
 */

const DB_NAME = 'ojt-autogen';
const STORES = ['appdata', 'files', 'handles'] as const;
type StoreName = (typeof STORES)[number];

export const STORAGE_ROOT = 'browser-storage';
const FOLDER_PREFIX = 'browser-folder:';
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

// ---------------------------------------------------------------- IndexedDB

let dbPromise: Promise<IDBDatabase> | null = null;
function idb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Browser storage (IndexedDB) is unavailable.'));
  });
  return dbPromise;
}

async function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await idb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : (undefined as T));
    t.onerror = () => reject(t.error ?? new Error('Browser storage write failed.'));
    t.onabort = () => reject(t.error ?? new Error('Browser storage write was aborted (storage may be full).'));
  });
}

const idbGet = <T,>(store: StoreName, key: string) => tx<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
const idbPut = (store: StoreName, key: string, value: unknown) => tx(store, 'readwrite', (s) => void s.put(value, key));
const idbDel = (store: StoreName, key: string) => tx(store, 'readwrite', (s) => void s.delete(key));
const idbAll = <T,>(store: StoreName) => idbRange<T>(store, '');

function idbRange<T>(store: StoreName, prefix: string): Promise<Array<[string, T]>> {
  return idb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const out: Array<[string, T]> = [];
        const req = db.transaction(store, 'readonly').objectStore(store).openCursor(IDBKeyRange.bound(prefix, `${prefix}￿`));
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return resolve(out);
          out.push([String(c.key), c.value as T]);
          c.continue();
        };
        req.onerror = () => reject(req.error);
      }),
  );
}

// ---------------------------------------------------------------- paths

function segments(rel: string): string[] {
  if (rel.includes('\0')) throw new Error('Path contains a null byte.');
  const norm = rel.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) throw new Error('Absolute paths are not allowed.');
  const parts = norm.split('/').filter(Boolean);
  for (const p of parts) {
    if (p === '..' || p === '.') throw new Error('Path traversal is not allowed.');
    if (/[<>:"|?*\u0000-\u001f]/.test(p) || RESERVED.test(p)) throw new Error(`Invalid path segment "${p}".`);
  }
  return parts;
}

interface Stat {
  isDir: boolean;
  size: number;
  modified: string;
}

/** Minimal filesystem over a root, implemented twice below. */
interface Vfs {
  label: string;
  stat(parts: string[]): Promise<Stat | null>;
  mkdirp(parts: string[]): Promise<void>;
  read(parts: string[]): Promise<Uint8Array>;
  write(parts: string[], bytes: Uint8Array): Promise<void>;
  children(parts: string[]): Promise<Array<{ name: string } & Stat>>;
  remove(parts: string[]): Promise<void>;
}

// IndexedDB file area. Keys are "<path>" relative to browser-storage.
interface IdbFile {
  isDir: boolean;
  bytes?: Uint8Array;
  size: number;
  modified: string;
}

const idbVfs: Vfs = {
  label: 'browser storage',
  async stat(parts) {
    if (!parts.length) return { isDir: true, size: 0, modified: new Date(0).toISOString() };
    const f = await idbGet<IdbFile>('files', parts.join('/'));
    return f ? { isDir: f.isDir, size: f.size, modified: f.modified } : null;
  },
  async mkdirp(parts) {
    for (let i = 1; i <= parts.length; i++) {
      const key = parts.slice(0, i).join('/');
      const f = await idbGet<IdbFile>('files', key);
      if (f && !f.isDir) throw new Error(`A file is in the way: ${key}`);
      if (!f) await idbPut('files', key, { isDir: true, size: 0, modified: new Date().toISOString() } satisfies IdbFile);
    }
  },
  async read(parts) {
    const f = await idbGet<IdbFile>('files', parts.join('/'));
    if (!f || f.isDir || !f.bytes) throw new Error(`File not found: ${parts.join('/')}`);
    return new Uint8Array(f.bytes);
  },
  async write(parts, bytes) {
    await idbPut('files', parts.join('/'), { isDir: false, bytes: new Uint8Array(bytes), size: bytes.byteLength, modified: new Date().toISOString() } satisfies IdbFile);
  },
  async children(parts) {
    const prefix = parts.length ? `${parts.join('/')}/` : '';
    const all = await idbRange<IdbFile>('files', prefix);
    return all
      .filter(([k]) => k.length > prefix.length && !k.slice(prefix.length).includes('/'))
      .map(([k, f]) => ({ name: k.slice(prefix.length), isDir: f.isDir, size: f.size, modified: f.modified }));
  },
  async remove(parts) {
    await idbDel('files', parts.join('/'));
  },
};

// File System Access API folder.
type PermState = 'granted' | 'denied' | 'prompt';
interface DirHandle extends FileSystemDirectoryHandle {
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermState>;
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
}

export class FolderAccessError extends Error {}

function fsaVfs(handle: DirHandle): Vfs {
  const ensure = async () => {
    const st = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
    if (st !== 'granted') throw new FolderAccessError(`OJT AutoGen needs permission again to use the folder "${handle.name}". Select "Reconnect folder" at the top of the window.`);
  };
  const dir = async (parts: string[], create: boolean): Promise<FileSystemDirectoryHandle> => {
    await ensure();
    let d: FileSystemDirectoryHandle = handle;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create });
    return d;
  };
  const notFound = (e: unknown) => e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');
  return {
    label: handle.name,
    async stat(parts) {
      if (!parts.length) {
        await ensure();
        return { isDir: true, size: 0, modified: new Date(0).toISOString() };
      }
      let parent: FileSystemDirectoryHandle;
      try {
        parent = await dir(parts.slice(0, -1), false);
      } catch (e) {
        if (notFound(e)) return null;
        throw e;
      }
      const name = parts[parts.length - 1];
      try {
        await parent.getDirectoryHandle(name);
        return { isDir: true, size: 0, modified: new Date(0).toISOString() };
      } catch (e) {
        if (!notFound(e)) throw e;
      }
      try {
        const f = await (await parent.getFileHandle(name)).getFile();
        return { isDir: false, size: f.size, modified: new Date(f.lastModified).toISOString() };
      } catch (e) {
        if (notFound(e)) return null;
        throw e;
      }
    },
    async mkdirp(parts) {
      await dir(parts, true);
    },
    async read(parts) {
      const d = await dir(parts.slice(0, -1), false);
      const f = await (await d.getFileHandle(parts[parts.length - 1])).getFile();
      return new Uint8Array(await f.arrayBuffer());
    },
    async write(parts, bytes) {
      // createWritable writes to a swap file and only replaces the target on close(): atomic.
      const d = await dir(parts.slice(0, -1), true);
      const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await fh.createWritable();
      try {
        await w.write(bytes as unknown as ArrayBuffer);
        await w.close();
      } catch (e) {
        await w.abort().catch(() => undefined);
        throw e;
      }
    },
    async children(parts) {
      let d: DirHandle;
      try {
        d = (await dir(parts, false)) as DirHandle;
      } catch (e) {
        if (notFound(e)) return [];
        throw e;
      }
      const out: Array<{ name: string } & Stat> = [];
      for await (const [name, h] of d.entries()) {
        if (h.kind === 'directory') out.push({ name, isDir: true, size: 0, modified: new Date(0).toISOString() });
        else {
          const f = await (h as FileSystemFileHandle).getFile();
          out.push({ name, isDir: false, size: f.size, modified: new Date(f.lastModified).toISOString() });
        }
      }
      return out;
    },
    async remove(parts) {
      const d = await dir(parts.slice(0, -1), false);
      await d.removeEntry(parts[parts.length - 1]);
    },
  };
}

// ---------------------------------------------------------------- roots

interface StoredHandle {
  handle: DirHandle;
  name: string;
}

function parseRoot(root: string): { kind: 'storage' | 'folder'; id?: string; parts: string[] } {
  const norm = root.replace(/\\/g, '/').replace(/\/+$/, '');
  const [head, ...rest] = norm.split('/');
  if (head === STORAGE_ROOT) return { kind: 'storage', parts: segments(rest.join('/')) };
  if (head.startsWith(FOLDER_PREFIX)) {
    const id = head.slice(FOLDER_PREFIX.length).split(':')[0];
    if (!/^[a-z0-9]{6,40}$/.test(id)) throw new Error('Unknown folder.');
    return { kind: 'folder', id, parts: segments(rest.join('/')) };
  }
  throw new Error('In the web version, choose a folder with "Browse" (or use browser storage). Typed paths cannot be opened by a browser.');
}

async function resolve(root: string): Promise<{ fs: Vfs; base: string[] }> {
  const r = parseRoot(root);
  if (r.kind === 'storage') return { fs: idbVfs, base: r.parts };
  const stored = await idbGet<StoredHandle>('handles', r.id!);
  if (!stored) throw new Error('This folder is no longer connected in this browser. Choose it again with "Browse".');
  return { fs: fsaVfs(stored.handle), base: r.parts };
}

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  txt: 'text/plain',
};

function download(name: string, bytes: Uint8Array) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const url = URL.createObjectURL(new Blob([bytes as unknown as ArrayBuffer], { type: MIME[ext] ?? 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Files picked through <input type=file>, readable once by readExternal. */
const picked = new Map<string, Uint8Array>();

function pickWithInput(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function supportsFolderAccess(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/** Folders whose permission must be granted again (after a reload). */
async function pendingFolders(): Promise<StoredHandle[]> {
  const all = await idbAll<StoredHandle>('handles');
  const out: StoredHandle[] = [];
  for (const [, h] of all) if (((await h.handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted') !== 'granted') out.push(h);
  return out;
}

export function createBrowserPlatform(): Platform {
  void navigator.storage?.persist?.().catch(() => false);
  const folderAccess = supportsFolderAccess();

  const ws: Platform['ws'] = {
    async check(root): Promise<RootCheck> {
      try {
        const { fs, base } = await resolve(root);
        const st = await fs.stat(base);
        if (!st) return { exists: false, writable: false, error: 'Folder does not exist or is not reachable.' };
        if (!st.isDir) return { exists: false, writable: false, error: 'Path is not a folder.' };
        const probe = [...base, `.ojt_write_probe_${randomId()}`];
        await fs.write(probe, new TextEncoder().encode('ok'));
        await fs.remove(probe);
        return { exists: true, writable: true };
      } catch (e) {
        return { exists: false, writable: false, error: (e as Error).message };
      }
    },
    async createRoot(parent, name) {
      if (!name || /[\\/]/.test(name) || name === '..' || name === '.') throw new Error('Invalid folder name.');
      segments(name);
      const root = `${parent.replace(/\/+$/, '')}/${name}`;
      const { fs, base } = await resolve(root);
      await fs.mkdirp(base);
      return root;
    },
    async ensureDir(root, rel) {
      const { fs, base } = await resolve(root);
      await fs.mkdirp([...base, ...segments(rel)]);
    },
    async write(root, rel, bytes, overwrite = false) {
      const { fs, base } = await resolve(root);
      const parts = [...base, ...segments(rel)];
      if (!overwrite && (await fs.stat(parts))) throw new Error(`File already exists: ${rel}`);
      await fs.mkdirp(parts.slice(0, -1));
      await fs.write(parts, bytes);
      const st = await fs.stat(parts);
      if (!st || st.size !== bytes.byteLength) throw new Error('Written file size mismatch.');
      return { size: bytes.byteLength, sha256: await sha256Hex(bytes) };
    },
    async read(root, rel) {
      const { fs, base } = await resolve(root);
      return fs.read([...base, ...segments(rel)]);
    },
    async stat(root, rel) {
      const { fs, base } = await resolve(root);
      return fs.stat([...base, ...segments(rel)]);
    },
    async list(root, rel, recursive = false) {
      const { fs, base } = await resolve(root);
      const out: FileEntry[] = [];
      const walk = async (parts: string[]) => {
        for (const c of await fs.children(parts)) {
          if (c.name.startsWith('.') && c.name.endsWith('.tmp')) continue;
          const full = [...parts, c.name];
          out.push({ path: full.slice(base.length).join('/'), isDir: c.isDir, size: c.size, modified: c.modified });
          if (recursive && c.isDir) await walk(full);
        }
      };
      await walk([...base, ...segments(rel)]);
      return out;
    },
    async rename(root, from, to) {
      const { fs, base } = await resolve(root);
      const a = [...base, ...segments(from)];
      const b = [...base, ...segments(to)];
      if (await fs.stat(b)) throw new Error(`Target already exists: ${to}`);
      const st = await fs.stat(a);
      if (!st) throw new Error(`File not found: ${from}`);
      if (st.isDir) throw new Error('Moving folders is not supported in the web version.');
      const bytes = await fs.read(a);
      await fs.mkdirp(b.slice(0, -1));
      await fs.write(b, bytes);
      await fs.remove(a);
    },
    async sha256(root, rel) {
      return sha256Hex(await ws.read(root, rel));
    },
    async cleanupTemp(root) {
      const { fs, base } = await resolve(root);
      let n = 0;
      const walk = async (parts: string[]) => {
        for (const c of await fs.children(parts)) {
          if (c.isDir) await walk([...parts, c.name]);
          else if (/^\.ojt_write_probe_|^\..+\.tmp$/.test(c.name)) {
            await fs.remove([...parts, c.name]);
            n++;
          }
        }
      };
      await walk(base);
      return n;
    },
    joinAbs: (root, rel) => `${root.replace(/[\\/]+$/, '')}/${rel}`,
  };

  const openPath = async (p: string) => {
    const norm = p.replace(/\\/g, '/').replace(/\/+$/, '');
    const cut = norm.lastIndexOf('/');
    const st = cut > 0 ? await ws.stat(norm.slice(0, cut), norm.slice(cut + 1)).catch(() => null) : null;
    if (!st || st.isDir) {
      const { fs } = await resolve(norm);
      throw new Error(
        fs === idbVfs
          ? 'Folders in browser storage cannot be opened directly. Use Files & Backups → "Workspace ZIP" to download everything, or open a single file to download it.'
          : `Open the folder "${fs.label}" in your file manager. A browser cannot open folders for you.`,
      );
    }
    download(norm.slice(cut + 1), await ws.read(norm.slice(0, cut), norm.slice(cut + 1)));
  };

  return {
    kind: 'browser',
    description: folderAccess
      ? 'Web version: records are kept in this browser, and documents are written to the folder you choose. Nothing is uploaded.'
      : 'Web version: this browser cannot write to folders, so documents are kept in browser storage and downloaded when you open them. Use Chrome or Edge to save directly into a folder. Nothing is uploaded.',
    appData: {
      dir: async () => 'This browser (IndexedDB)',
      read: async (name) => {
        if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error('Invalid app data name.');
        const v = await idbGet<Uint8Array>('appdata', name);
        return v ? new Uint8Array(v) : null;
      },
      write: async (name, bytes) => {
        if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error('Invalid app data name.');
        await idbPut('appdata', name, new Uint8Array(bytes)); // one transaction: atomic
      },
    },
    ws,
    dialog: {
      async pickFolder() {
        if (!folderAccess) return STORAGE_ROOT;
        try {
          const handle = (await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ mode: 'readwrite', id: 'ojt-autogen' })) as DirHandle;
          if ((await handle.requestPermission?.({ mode: 'readwrite' })) === 'denied') throw new Error('Write permission for that folder was denied.');
          // reuse the id when the same folder is picked again
          for (const [id, h] of await idbAll<StoredHandle>('handles')) if (await h.handle.isSameEntry(handle)) return `${FOLDER_PREFIX}${id}:${handle.name.replace(/[/:\\]/g, '_')}`;
          const id = randomId();
          await idbPut('handles', id, { handle, name: handle.name } satisfies StoredHandle);
          return `${FOLDER_PREFIX}${id}:${handle.name.replace(/[/:\\]/g, '_')}`;
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') return null;
          throw e;
        }
      },
      async pickFile(_title, extensions) {
        const f = await pickWithInput(extensions.map((e) => `.${e.replace(/^\./, '')}`).join(','));
        if (!f) return null;
        const key = `upload:${randomId()}/${f.name}`;
        picked.set(key, new Uint8Array(await f.arrayBuffer()));
        return key;
      },
      async readExternal(p) {
        const b = picked.get(p);
        if (!b) throw new Error('Choose the file again.');
        picked.delete(p);
        return b;
      },
    },
    opener: { open: openPath, reveal: openPath },
    notify: {
      available: async () => typeof Notification !== 'undefined',
      requestPermission: async () => {
        if (typeof Notification === 'undefined') return false;
        if (Notification.permission === 'granted') return true;
        return (await Notification.requestPermission()) === 'granted';
      },
      send: async (title, body) => {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
        new Notification(title, { body });
        return true;
      },
    },
    // A browser has no OS keychain, so no secret is ever stored: AI drafting and email stay off.
    secrets: {
      available: async () => false,
      set: async () => {
        throw new Error('The web version cannot store passwords or API keys safely. Optional AI drafting and email reminders need the desktop app.');
      },
      get: async () => null,
      remove: async () => {},
    },
    email: {
      available: () => false,
      send: async () => {
        throw new Error('Email reminders need the desktop app (SMTP + OS credential store).');
      },
    },
    background: {
      capabilities: () => ({
        tray: false,
        autostart: false,
        closedAppReminders: false,
        note: 'Web version: reminders fire only while this tab is open (desktop notifications if you allow them). Due reminders are reconciled once when you come back.',
      }),
    },
    http: { fetch: (url, init) => fetch(url, init) },
    access: {
      async pending() {
        return (await pendingFolders()).map((h) => h.name);
      },
      async reconnect() {
        let ok = true;
        for (const h of await pendingFolders()) if ((await h.handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted') ok = false;
        return ok;
      },
    },
  };
}
