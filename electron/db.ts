import initSqlJs, { Database as SqlDb } from 'sql.js';
import fs from 'fs';
import path from 'path';
import { dataRoot, ensureDir } from './paths';

/**
 * Small wrapper that gives sql.js (SQLite compiled to WebAssembly, so nothing to compile on install)
 * the subset of the better-sqlite3 API the app uses. The database lives in memory and is saved to disk
 * a moment after every change, and again when the app quits.
 */
export class Db {
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;
  constructor(private raw: SqlDb, private file: string) {}

  private params(p: unknown[]): any[] { return p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v)); }
  private touch() {
    this.dirty = true;
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 300);
  }
  exec(sql: string) { this.raw.exec(sql); this.touch(); }
  pragma(text: string, opts?: { simple?: boolean }): any {
    const r = this.raw.exec(`PRAGMA ${text}`);
    if (!/=/.test(text)) { if (opts?.simple) return r[0]?.values[0]?.[0]; return r[0]?.values; }
    this.touch();
  }
  prepare(sql: string) {
    return {
      run: (...p: unknown[]) => this.run(sql, p),
      get: (...p: unknown[]): any => this.query(sql, p, 1)[0],
      all: (...p: unknown[]): any[] => this.query(sql, p)
    };
  }
  transaction<F extends (...a: any[]) => any>(fn: F): F {
    return ((...a: any[]) => {
      this.raw.exec('BEGIN');
      try { const r = fn(...a); this.raw.exec('COMMIT'); this.touch(); return r; }
      catch (e) { try { this.raw.exec('ROLLBACK'); } catch { /* already rolled back */ } throw e; }
    }) as F;
  }
  private run(sql: string, p: unknown[]) {
    const st = this.raw.prepare(sql);
    try { st.run(this.params(p)); } finally { st.free(); }
    const changes = this.raw.getRowsModified();
    const id = Number(this.raw.exec('SELECT last_insert_rowid()')[0].values[0][0]);
    this.touch();
    return { changes, lastInsertRowid: id };
  }
  private query(sql: string, p: unknown[], limit?: number): any[] {
    const st = this.raw.prepare(sql);
    try {
      st.bind(this.params(p));
      const out: any[] = [];
      while (st.step()) { out.push(st.getAsObject()); if (limit && out.length >= limit) break; }
      return out;
    } finally { st.free(); }
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.dirty) return;
    const data = this.raw.export();           // export() resets per-connection pragmas
    this.raw.exec('PRAGMA foreign_keys = ON');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.part', Buffer.from(data));
    fs.renameSync(this.file + '.part', this.file);
    this.dirty = false;
  }
}

let db: Db | null = null;

// Append new migrations to the end. Never edit an existing entry.
const MIGRATIONS: string[] = [
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE instances (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, mc_version TEXT NOT NULL,
     loader TEXT NOT NULL DEFAULT 'vanilla', loader_version TEXT,
     java_path TEXT, ram_mb INTEGER, jvm_args TEXT, notes TEXT DEFAULT '',
     installed INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL, last_played INTEGER
   );
   CREATE TABLE accounts (
     uuid TEXT PRIMARY KEY, name TEXT NOT NULL,
     refresh_enc TEXT NOT NULL, mc_token_enc TEXT, mc_expires INTEGER,
     active INTEGER NOT NULL DEFAULT 0
   );`,
  `CREATE TABLE mods (
     id INTEGER PRIMARY KEY AUTOINCREMENT, instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
     project_id TEXT NOT NULL, version_id TEXT NOT NULL, version_number TEXT, title TEXT,
     filename TEXT NOT NULL, project_type TEXT NOT NULL, explicit INTEGER NOT NULL DEFAULT 1,
     UNIQUE(instance_id, filename)
   );
   CREATE TABLE snapshots (
     id INTEGER PRIMARY KEY AUTOINCREMENT, instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
     label TEXT NOT NULL, created_at INTEGER NOT NULL, data TEXT NOT NULL
   );
   CREATE TABLE ai_messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL
   );
   CREATE TABLE secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  `CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE instance_state (
     instance_id TEXT PRIMARY KEY REFERENCES instances(id) ON DELETE CASCADE, active_profile TEXT, pending_profile TEXT
   );
   CREATE TABLE pvp_profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
   CREATE TABLE servers (
     id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, address TEXT NOT NULL, description TEXT DEFAULT '', created_at INTEGER NOT NULL
   );
   CREATE TABLE notifications (
     id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT DEFAULT '',
     created_at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE backups (
     id INTEGER PRIMARY KEY AUTOINCREMENT, instance_id TEXT NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
     name TEXT NOT NULL, file TEXT NOT NULL, kind TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL
   );`
];

export async function initDb(): Promise<Db> {
  if (db) return db;
  const SQL = await initSqlJs();
  const file = path.join(ensureDir(dataRoot()), 'nova2.db');
  const raw = new SQL.Database(fs.existsSync(file) ? fs.readFileSync(file) : undefined);
  const d = new Db(raw, file);
  d.pragma('foreign_keys = ON');
  const current = (d.pragma('user_version', { simple: true }) as number) ?? 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    d.transaction(() => { d.exec(MIGRATIONS[v]); d.pragma(`user_version = ${v + 1}`); })();
  }
  d.flush();
  db = d;
  return d;
}
export function getDb(): Db {
  if (!db) throw new Error('Database is not ready yet.');
  return db;
}
export const flushDb = () => db?.flush();

export const DEFAULT_SETTINGS = {
  theme: 'nova-purple',
  defaultRamMb: 0, // 0 = use hardware recommendation
  defaultJavaPath: '',
  defaultJvmArgs: '',
  azureClientId: '',
  closeOnLaunch: false,
  aiProvider: 'none' as 'none' | 'anthropic' | 'openai',
  aiModel: 'claude-sonnet-5-5',
  aiBaseUrl: 'https://api.openai.com/v1',
  accent: '',
  bgImage: '',
  autoBackupHours: 0,
  backupKeep: 5,
  autoBackupSaves: false,
  closeBehavior: 'quit' as 'quit' | 'tray'
};
export type Settings = typeof DEFAULT_SETTINGS;

export function getSettings(): Settings {
  const rows = getDb().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const out: any = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    try { out[r.key] = JSON.parse(r.value); } catch { /* ignore corrupt row */ }
  }
  return out;
}

export function setSettings(patch: Partial<Settings>): Settings {
  const stmt = getDb().prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  getDb().transaction(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (k in DEFAULT_SETTINGS) stmt.run(k, JSON.stringify(v));
    }
  })();
  return getSettings();
}
