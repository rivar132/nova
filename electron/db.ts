import Database from 'better-sqlite3';
import path from 'path';
import { dataRoot, ensureDir } from './paths';

let db: Database.Database | null = null;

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

export function getDb(): Database.Database {
  if (db) return db;
  const file = path.join(ensureDir(dataRoot()), 'nova.db');
  db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db!.exec(MIGRATIONS[v]);
      db!.pragma(`user_version = ${v + 1}`);
    })();
  }
  return db;
}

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
