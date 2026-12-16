import fs from 'fs';
import path from 'path';
import archiver from 'archiver';
import extract from 'extract-zip';
import { getDb, getSettings } from './db';
import { listInstances, getInstance } from './instances';
import { dataRoot, gameDir, instanceRoot, ensureDir, isInside } from './paths';
import { isRunning } from './minecraft/launch';
import { notify } from './notifications';

export const COMPONENTS = ['mods', 'config', 'resourcepacks', 'shaderpacks', 'saves', 'screenshots', 'options'] as const;
export type Component = (typeof COMPONENTS)[number];
const FILES: Record<Component, string[]> = {
  mods: ['mods'], config: ['config'], resourcepacks: ['resourcepacks'], shaderpacks: ['shaderpacks'], saves: ['saves'], screenshots: ['screenshots'], options: ['options.txt', 'servers.dat']
};
const root = (id: string) => path.join(dataRoot(), 'backups', id);

export interface BackupRow { id: number; instance_id: string; name: string; file: string; kind: string; size: number; created_at: number }
export const listBackups = (instanceId: string) => getDb().prepare('SELECT * FROM backups WHERE instance_id=? ORDER BY id DESC').all(instanceId) as BackupRow[];

export async function createBackup(instanceId: string, name: string, comps: Component[], kind = 'manual'): Promise<BackupRow> {
  getInstance(instanceId);
  const chosen = comps.filter((c) => (COMPONENTS as readonly string[]).includes(c));
  if (!chosen.length) throw new Error('Choose at least one thing to back up.');
  const file = path.join(ensureDir(root(instanceId)), `${Date.now()}-${kind}.zip`);
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(file + '.part');
    const zip = archiver('zip', { zlib: { level: 6 } });
    out.on('close', resolve); zip.on('error', reject); out.on('error', reject);
    zip.pipe(out);
    for (const c of chosen) for (const f of FILES[c]) {
      const full = path.join(gameDir(instanceId), f);
      if (!fs.existsSync(full)) continue;
      if (fs.statSync(full).isDirectory()) zip.directory(full, `minecraft/${f}`); else zip.file(full, { name: `minecraft/${f}` });
    }
    zip.finalize();
  });
  fs.renameSync(file + '.part', file);
  const size = fs.statSync(file).size;
  const r = getDb().prepare('INSERT INTO backups(instance_id,name,file,kind,size,created_at) VALUES(?,?,?,?,?,?)').run(instanceId, name.slice(0, 80) || `Backup ${new Date().toLocaleString()}`, path.basename(file), kind, size, Date.now());
  notify('backup', `Backup complete: ${getInstance(instanceId).name}`, `${(size / 1048576).toFixed(1)} MB`, kind === 'manual');
  return getDb().prepare('SELECT * FROM backups WHERE id=?').get(r.lastInsertRowid) as BackupRow;
}

export async function restoreBackup(backupId: number) {
  const b = getDb().prepare('SELECT * FROM backups WHERE id=?').get(backupId) as BackupRow | undefined;
  if (!b) throw new Error('Backup not found.');
  if (isRunning(b.instance_id)) throw new Error('Close Minecraft first.');
  const src = path.join(root(b.instance_id), path.basename(b.file));
  if (!fs.existsSync(src)) throw new Error('The backup file is missing from disk.');
  await createBackup(b.instance_id, 'Automatic backup before restore', [...COMPONENTS], 'pre-restore');
  const tmp = path.join(instanceRoot(b.instance_id), 'restore-tmp');
  fs.rmSync(tmp, { recursive: true, force: true });
  await extract(src, { dir: tmp }); // extract-zip rejects entries that escape the target folder
  const base = path.join(tmp, 'minecraft');
  if (!fs.existsSync(base)) throw new Error('This backup has an unexpected layout.');
  const allowed = new Set(Object.values(FILES).flat());
  for (const entry of fs.readdirSync(base)) {
    if (!allowed.has(entry)) continue;
    const dest = path.join(gameDir(b.instance_id), entry);
    if (!isInside(gameDir(b.instance_id), dest)) continue;
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(path.join(base, entry), dest);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  notify('backup', 'Backup restored', b.name);
}

export function deleteBackup(backupId: number) {
  const b = getDb().prepare('SELECT * FROM backups WHERE id=?').get(backupId) as BackupRow | undefined;
  if (!b) return;
  fs.rmSync(path.join(root(b.instance_id), path.basename(b.file)), { force: true });
  getDb().prepare('DELETE FROM backups WHERE id=?').run(backupId);
}
export const renameBackup = (id: number, name: string) => getDb().prepare('UPDATE backups SET name=? WHERE id=?').run(name.slice(0, 80), id);

let timer: NodeJS.Timeout | null = null;
export function startScheduler() {
  const tick = async () => {
    const s = getSettings();
    if (s.autoBackupHours <= 0) return;
    for (const i of listInstances()) {
      if (!i.installed || isRunning(i.id)) continue;
      const last = (getDb().prepare("SELECT MAX(created_at) AS t FROM backups WHERE instance_id=? AND kind='auto'").get(i.id) as any)?.t ?? 0;
      if (Date.now() - last < s.autoBackupHours * 3600_000) continue;
      try {
        const comps: Component[] = ['mods', 'config', 'resourcepacks', 'shaderpacks', 'screenshots', 'options', ...(s.autoBackupSaves ? (['saves'] as Component[]) : [])];
        await createBackup(i.id, `Auto ${new Date().toLocaleString()}`, comps, 'auto');
        const autos = (getDb().prepare("SELECT id FROM backups WHERE instance_id=? AND kind='auto' ORDER BY id DESC").all(i.id) as { id: number }[]).slice(Math.max(1, s.backupKeep));
        for (const a of autos) deleteBackup(a.id);
      } catch (e: any) { notify('backup', `Automatic backup failed: ${i.name}`, e.message, true); }
    }
  };
  setTimeout(tick, 60_000);
  timer = setInterval(tick, 30 * 60_000);
  timer.unref();
}
