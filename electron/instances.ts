import { randomUUID } from 'crypto';
import fs from 'fs';
import { shell } from 'electron';
import { getDb } from './db';
import { instanceRoot, gameDir, instancesDir, isInside, ensureDir } from './paths';

export interface Instance {
  id: string; name: string; mc_version: string; loader: 'vanilla' | 'fabric'; loader_version: string | null;
  java_path: string | null; ram_mb: number | null; jvm_args: string | null; notes: string;
  installed: number; created_at: number; last_played: number | null;
}

export const listInstances = (): Instance[] => getDb().prepare('SELECT * FROM instances ORDER BY COALESCE(last_played, created_at) DESC').all() as Instance[];
export const getInstance = (id: string): Instance => {
  const i = getDb().prepare('SELECT * FROM instances WHERE id=?').get(id) as Instance | undefined;
  if (!i) throw new Error('Instance not found.');
  return i;
};

export function createInstance(p: { name: string; mcVersion: string; loader: 'vanilla' | 'fabric'; loaderVersion?: string }): Instance {
  const name = p.name.trim();
  if (!name) throw new Error('Give the instance a name.');
  const id = randomUUID();
  ensureDir(gameDir(id));
  getDb().prepare('INSERT INTO instances(id,name,mc_version,loader,loader_version,created_at) VALUES(?,?,?,?,?,?)')
    .run(id, name, p.mcVersion, p.loader, p.loader === 'fabric' ? p.loaderVersion ?? null : null, Date.now());
  return getInstance(id);
}

export function updateInstance(id: string, patch: Partial<Pick<Instance, 'name' | 'java_path' | 'ram_mb' | 'jvm_args' | 'notes'>>): Instance {
  const allowed = ['name', 'java_path', 'ram_mb', 'jvm_args', 'notes'] as const;
  for (const k of allowed) if (k in patch) getDb().prepare(`UPDATE instances SET ${k}=? WHERE id=?`).run((patch as any)[k], id);
  return getInstance(id);
}

export const markInstalled = (id: string) => getDb().prepare('UPDATE instances SET installed=1 WHERE id=?').run(id);
export const markPlayed = (id: string) => getDb().prepare('UPDATE instances SET last_played=? WHERE id=?').run(Date.now(), id);

export function deleteInstance(id: string) {
  getInstance(id);
  const dir = instanceRoot(id);
  if (!isInside(instancesDir(), dir)) throw new Error('Refusing to delete outside the instances folder.');
  fs.rmSync(dir, { recursive: true, force: true });
  getDb().prepare('DELETE FROM instances WHERE id=?').run(id);
}

export function duplicateInstance(id: string): Instance {
  const src = getInstance(id);
  const copy = createInstance({ name: `${src.name} (copy)`, mcVersion: src.mc_version, loader: src.loader, loaderVersion: src.loader_version ?? undefined });
  fs.cpSync(gameDir(id), gameDir(copy.id), { recursive: true });
  updateInstance(copy.id, { java_path: src.java_path, ram_mb: src.ram_mb, jvm_args: src.jvm_args, notes: src.notes });
  if (src.installed) markInstalled(copy.id);
  return getInstance(copy.id);
}

export const openInstanceFolder = (id: string) => shell.openPath(gameDir(getInstance(id).id));

/** Changes Minecraft version and/or loader. Files are kept, the game is marked for reinstall. Mods may need updating afterwards. */
export function changeVersion(id: string, p: { mcVersion: string; loader: 'vanilla' | 'fabric'; loaderVersion?: string }): Instance {
  const cur = getInstance(id);
  if (!/^[\w.\-]{1,40}$/.test(p.mcVersion)) throw new Error('Invalid Minecraft version.');
  if (p.loader === 'fabric' && !p.loaderVersion) throw new Error('Choose a Fabric Loader version.');
  getDb().prepare('UPDATE instances SET mc_version=?, loader=?, loader_version=?, installed=0 WHERE id=?')
    .run(p.mcVersion, p.loader, p.loader === 'fabric' ? p.loaderVersion : null, id);
  return { ...cur, ...getInstance(id) };
}
