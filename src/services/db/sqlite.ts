import type { Database as SqlJsDatabase, SqlJsStatic, SqlValue } from 'sql.js';
import { MIGRATIONS, SCHEMA_VERSION } from './migrations';

export type Params = Record<string, SqlValue | boolean | undefined> | Array<SqlValue | boolean | undefined>;

export interface PersistStatus {
  lastWriteAt: string | null;
  lastWriteOk: boolean;
  lastError: string | null;
  pending: boolean;
}

function normalize(params?: Params): any {
  if (!params) return undefined;
  const fix = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
  if (Array.isArray(params)) return params.map(fix);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) out[k.startsWith(':') || k.startsWith('$') || k.startsWith('@') ? k : `:${k}`] = fix(v);
  return out;
}

/**
 * Thin synchronous wrapper over SQLite (sql.js / WASM). Writes are persisted to
 * the application data directory as a whole-file atomic replace after each
 * committed change (debounced), so there is never a half-written WAL file to
 * worry about when backing up.
 */
export class Db {
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inTx = 0;
  private persisting: Promise<void> = Promise.resolve();
  version = 0;
  status: PersistStatus = { lastWriteAt: null, lastWriteOk: true, lastError: null, pending: false };

  constructor(
    public raw: SqlJsDatabase,
    private persistFn: ((bytes: Uint8Array) => Promise<void>) | null,
    private debounceMs = 250,
  ) {
    raw.run('PRAGMA foreign_keys = ON;');
  }

  all<T = Record<string, any>>(sql: string, params?: Params): T[] {
    const stmt = this.raw.prepare(sql);
    try {
      if (params) stmt.bind(normalize(params));
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  get<T = Record<string, any>>(sql: string, params?: Params): T | undefined {
    return this.all<T>(sql, params)[0];
  }

  scalar<T = number>(sql: string, params?: Params): T | undefined {
    const row = this.get<Record<string, T>>(sql, params);
    return row ? (Object.values(row)[0] as T) : undefined;
  }

  run(sql: string, params?: Params): number {
    this.raw.run(sql, normalize(params));
    const changes = this.raw.getRowsModified();
    if (this.inTx === 0) this.changed();
    return changes;
  }

  exec(sql: string): void {
    this.raw.exec(sql);
    if (this.inTx === 0) this.changed();
  }

  /** Run fn in a transaction; rolls back on error. Nested calls join the outer transaction. */
  tx<T>(fn: () => T): T {
    if (this.inTx > 0) {
      this.inTx++;
      try {
        return fn();
      } finally {
        this.inTx--;
      }
    }
    this.raw.run('BEGIN');
    this.inTx = 1;
    try {
      const result = fn();
      this.raw.run('COMMIT');
      this.inTx = 0;
      this.changed();
      return result;
    } catch (e) {
      this.inTx = 0;
      try {
        this.raw.run('ROLLBACK');
      } catch {
        /* already rolled back */
      }
      throw e;
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed() {
    this.version++;
    for (const l of this.listeners) l();
    this.schedulePersist();
  }

  private schedulePersist() {
    if (!this.persistFn) return;
    this.status = { ...this.status, pending: true };
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.debounceMs);
  }

  /** Persist immediately (awaits any in-flight write). */
  async flush(): Promise<PersistStatus> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.persistFn) return this.status;
    const fn = this.persistFn;
    this.persisting = this.persisting.then(async () => {
      try {
        await fn(this.raw.export());
        this.raw.run('PRAGMA foreign_keys = ON;'); // export() resets pragmas in sql.js
        this.status = { lastWriteAt: new Date().toISOString(), lastWriteOk: true, lastError: null, pending: false };
      } catch (e) {
        this.status = { ...this.status, lastWriteOk: false, lastError: (e as Error).message, pending: true };
      }
      for (const l of this.listeners) l();
    });
    await this.persisting;
    return this.status;
  }

  exportBytes(): Uint8Array {
    const b = this.raw.export();
    this.raw.run('PRAGMA foreign_keys = ON;');
    return b;
  }

  /** Stops persistence (pending debounced writes are dropped) and closes the database. */
  close() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.persistFn = null;
    this.raw.close();
  }
}

let sqlPromise: Promise<SqlJsStatic> | null = null;

export async function loadSqlJs(locateFile?: (f: string) => string): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    const mod = await import('sql.js');
    const init = (mod as any).default ?? mod;
    sqlPromise = init(locateFile ? { locateFile } : undefined);
  }
  return sqlPromise!;
}

export function migrate(db: Db): number {
  db.raw.run(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`);
  const applied = new Set(db.all<{ version: number }>('SELECT version FROM schema_migrations').map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    db.tx(() => {
      db.raw.exec(m.sql);
      db.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [m.version, m.name, new Date().toISOString()]);
    });
  }
  return SCHEMA_VERSION;
}

export async function openDatabase(opts: {
  bytes: Uint8Array | null;
  persist: ((bytes: Uint8Array) => Promise<void>) | null;
  locateFile?: (f: string) => string;
  debounceMs?: number;
}): Promise<Db> {
  const SQL = await loadSqlJs(opts.locateFile);
  const raw = opts.bytes && opts.bytes.byteLength > 0 ? new SQL.Database(opts.bytes) : new SQL.Database();
  const db = new Db(raw, opts.persist, opts.debounceMs);
  migrate(db);
  return db;
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function nowIso(): string {
  return new Date().toISOString();
}
