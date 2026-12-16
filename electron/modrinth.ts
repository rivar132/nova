import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { getDb } from './db';
import { getInstance } from './instances';
import { gameDir, instanceRoot, isInside, ensureDir } from './paths';
import { downloadFile } from './download';

const API = 'https://api.modrinth.com/v2';
const UA = 'NovaClient/0.1.0 (Minecraft launcher)';
export type ProjectType = 'mod' | 'resourcepack' | 'shader';
const FOLDER: Record<ProjectType, string> = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };

async function mr<T = any>(p: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(API + p);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (res.status === 429) throw new Error('Modrinth is limiting requests. Wait a minute and try again.');
  if (res.status === 404) throw new Error('Not found on Modrinth.');
  if (!res.ok) throw new Error(`Modrinth returned HTTP ${res.status}.`);
  return (await res.json()) as T;
}

export async function search(q: { query: string; type: ProjectType; mc?: string; loader?: string; sort: string; offset: number }) {
  const facets: string[][] = [[`project_type:${q.type}`]];
  if (q.mc) facets.push([`versions:${q.mc}`]);
  if (q.type === 'mod' && q.loader && q.loader !== 'vanilla') facets.push([`categories:${q.loader}`]);
  const r = await mr('/search', { query: q.query, facets: JSON.stringify(facets), index: q.sort, limit: '20', offset: String(q.offset) });
  return {
    total: r.total_hits as number,
    hits: r.hits.map((h: any) => ({
      id: h.project_id, slug: h.slug, title: h.title, description: h.description, author: h.author, downloads: h.downloads,
      icon: h.icon_url, type: h.project_type, categories: h.display_categories ?? [], updated: h.date_modified
    }))
  };
}

export async function project(idOrSlug: string) {
  const [p, members] = await Promise.all([mr(`/project/${idOrSlug}`), mr(`/project/${idOrSlug}/members`).catch(() => [])]);
  return {
    id: p.id, slug: p.slug, title: p.title, description: p.description, body: p.body, icon: p.icon_url, downloads: p.downloads,
    type: p.project_type, gallery: (p.gallery ?? []).slice(0, 4).map((g: any) => g.url), clientSide: p.client_side, serverSide: p.server_side,
    authors: (members as any[]).map((m) => m.user.username)
  };
}

function mapVersion(v: any) {
  const f = v.files.find((x: any) => x.primary) ?? v.files[0];
  return {
    id: v.id, projectId: v.project_id, number: v.version_number, name: v.name, channel: v.version_type, published: v.date_published,
    gameVersions: v.game_versions, loaders: v.loaders, dependencies: v.dependencies as any[],
    file: f ? { name: f.filename as string, url: f.url as string, sha1: f.hashes?.sha1 as string, size: f.size as number } : null
  };
}

export async function versionsFor(projectId: string, type: ProjectType, mc: string, loader: string) {
  const params: Record<string, string> = { game_versions: JSON.stringify([mc]) };
  if (type === 'mod') params.loaders = JSON.stringify([loader]);
  return (await mr<any[]>(`/project/${projectId}/version`, params)).map(mapVersion);
}

export interface PlanItem {
  projectId: string; title: string; type: ProjectType; versionId: string; versionNumber: string;
  filename: string; url: string; sha1: string; size: number; reason: 'requested' | 'dependency';
}
export interface Plan { items: PlanItem[]; warnings: string[] }

const trackedProjects = (instanceId: string) =>
  new Set((getDb().prepare('SELECT project_id FROM mods WHERE instance_id=?').all(instanceId) as any[]).map((r) => r.project_id));

/** Resolves a project (plus required dependencies) into concrete files, using only versions compatible with the instance. */
export async function planInstall(instanceId: string, projectId: string, versionId?: string, replace = false): Promise<Plan> {
  const inst = getInstance(instanceId);
  const have = trackedProjects(instanceId);
  const queue: { projectId?: string; versionId?: string; reason: 'requested' | 'dependency' }[] = [{ projectId, versionId, reason: 'requested' }];
  const items: PlanItem[] = []; const warnings: string[] = []; const planned = new Set<string>();
  const incompatibles: { by: string; project: string }[] = [];

  while (queue.length) {
    const q = queue.shift()!;
    let v: ReturnType<typeof mapVersion> | undefined;
    let pid = q.projectId;
    if (q.versionId) { v = mapVersion(await mr(`/version/${q.versionId}`)); pid = v.projectId; }
    if (!pid) continue;
    if (planned.has(pid) || (have.has(pid) && !(replace && q.reason === 'requested'))) continue;
    const proj = await project(pid);
    if (proj.type === 'mod' && inst.loader !== 'fabric') throw new Error('Mods need a Fabric instance. This instance is vanilla.');
    if (!v) {
      const list = await versionsFor(pid, proj.type, inst.mc_version, inst.loader);
      v = list.find((x) => x.channel === 'release') ?? list[0];
    }
    if (!v || !v.file) {
      if (q.reason === 'requested') throw new Error(`${proj.title} has no version for Minecraft ${inst.mc_version}${proj.type === 'mod' ? ' on ' + inst.loader : ''}.`);
      warnings.push(`Required dependency "${proj.title}" has no version for Minecraft ${inst.mc_version}. The mod may not load.`);
      continue;
    }
    planned.add(pid);
    items.push({ projectId: pid, title: proj.title, type: proj.type, versionId: v.id, versionNumber: v.number, filename: v.file.name, url: v.file.url, sha1: v.file.sha1, size: v.file.size, reason: q.reason });
    for (const d of v.dependencies) {
      if (d.dependency_type === 'required' && (d.project_id || d.version_id)) queue.push({ projectId: d.project_id ?? undefined, versionId: d.version_id ?? undefined, reason: 'dependency' });
      if (d.dependency_type === 'incompatible' && d.project_id) incompatibles.push({ by: proj.title, project: d.project_id });
    }
  }
  for (const inc of incompatibles) {
    if (have.has(inc.project) || planned.has(inc.project)) warnings.push(`${inc.by} is marked incompatible with a mod that is already installed or planned (project ${inc.project}). Check Modrinth before launching.`);
  }
  return { items, warnings };
}

function targetFile(instanceId: string, it: PlanItem): string {
  const dir = path.join(gameDir(instanceId), FOLDER[it.type]);
  const name = path.basename(it.filename);
  const ok = it.type === 'mod' ? /\.jar$/i.test(name) : /\.zip$/i.test(name);
  if (!ok || name !== it.filename) throw new Error(`Unexpected file name from Modrinth: ${it.filename}`);
  const dest = path.join(dir, name);
  if (!isInside(gameDir(instanceId), dest)) throw new Error('Blocked unsafe file path.');
  return dest;
}

export async function installPlan(instanceId: string, plan: Plan, onProgress?: (done: number, total: number, title: string) => void, signal?: AbortSignal): Promise<string[]> {
  const written: string[] = [];
  let n = 0;
  for (const it of plan.items) {
    if (new URL(it.url).hostname !== 'cdn.modrinth.com') throw new Error(`Refusing to download from ${new URL(it.url).hostname}.`);
    onProgress?.(n, plan.items.length, it.title);
    const dest = targetFile(instanceId, it);
    await downloadFile(it.url, dest, { sha1: it.sha1, signal });
    // Replace any older file tracked for this project
    const old = getDb().prepare('SELECT * FROM mods WHERE instance_id=? AND project_id=?').all(instanceId, it.projectId) as any[];
    for (const o of old) {
      if (o.filename !== it.filename) for (const suffix of ['', '.disabled']) fs.rmSync(path.join(gameDir(instanceId), FOLDER[o.project_type as ProjectType], o.filename + suffix), { force: true });
      getDb().prepare('DELETE FROM mods WHERE id=?').run(o.id);
    }
    getDb().prepare('INSERT OR REPLACE INTO mods(instance_id,project_id,version_id,version_number,title,filename,project_type,explicit) VALUES(?,?,?,?,?,?,?,?)')
      .run(instanceId, it.projectId, it.versionId, it.versionNumber, it.title, it.filename, it.type, it.reason === 'requested' ? 1 : 0);
    written.push(dest);
    onProgress?.(++n, plan.items.length, it.title);
  }
  return written;
}

// ---------- Local mod scanning (fabric.mod.json) ----------

export interface LocalMod {
  filename: string; enabled: boolean; id: string; name: string; version: string; authors: string[];
  projectId: string | null; versionId: string | null; tracked: boolean; issues: string[];
}
const BUILTIN = new Set(['minecraft', 'java', 'fabricloader']);

function readFabricJson(buf: Buffer | string): any | null {
  try {
    const e = new AdmZip(buf as any).getEntry('fabric.mod.json');
    return e ? JSON.parse(e.getData().toString('utf8').replace(/^\uFEFF/, '')) : null;
  } catch { return null; }
}
function nestedIds(meta: any, zipSrc: string): string[] {
  const ids: string[] = [];
  try {
    const z = new AdmZip(zipSrc);
    for (const j of meta.jars ?? []) {
      const e = z.getEntry(j.file);
      const m = e && readFabricJson(e.getData());
      if (m?.id) ids.push(m.id, ...(m.provides ?? []));
    }
  } catch { /* ignore */ }
  return ids;
}

export function listLocalMods(instanceId: string): LocalMod[] {
  const dir = path.join(gameDir(instanceId), 'mods');
  if (!fs.existsSync(dir)) return [];
  const rows = getDb().prepare("SELECT * FROM mods WHERE instance_id=? AND project_type='mod'").all(instanceId) as any[];
  const mods: (LocalMod & { depends: string[]; breaks: string[]; provided: string[] })[] = [];
  for (const f of fs.readdirSync(dir)) {
    const enabled = /\.jar$/i.test(f);
    if (!enabled && !/\.jar\.disabled$/i.test(f)) continue;
    const full = path.join(dir, f);
    const meta = readFabricJson(full);
    const base = f.replace(/\.disabled$/i, '');
    const row = rows.find((r) => r.filename === base);
    const authors = (meta?.authors ?? []).map((a: any) => (typeof a === 'string' ? a : a.name));
    mods.push({
      filename: f, enabled, id: meta?.id ?? base, name: meta?.name ?? base, version: meta?.version ?? row?.version_number ?? '?', authors,
      projectId: row?.project_id ?? null, versionId: row?.version_id ?? null, tracked: !!row,
      issues: meta ? [] : ['No fabric.mod.json found. This file may not be a Fabric mod.'],
      depends: Object.keys(meta?.depends ?? {}),
      breaks: Object.entries(meta?.breaks ?? {}).filter(([, v]) => v === '*' || (Array.isArray(v) && v.includes('*'))).map(([k]) => k),
      provided: meta ? [meta.id, ...(meta.provides ?? []), ...nestedIds(meta, full)] : []
    });
  }
  const active = mods.filter((m) => m.enabled);
  const provided = new Set(active.flatMap((m) => m.provided));
  const counts = new Map<string, number>();
  for (const m of active) counts.set(m.id, (counts.get(m.id) ?? 0) + 1);
  for (const m of active) {
    if ((counts.get(m.id) ?? 0) > 1) m.issues.push(`Duplicate: more than one enabled file provides "${m.id}".`);
    for (const d of m.depends) if (!BUILTIN.has(d) && !provided.has(d) && !(d === 'fabric' && provided.has('fabric-api'))) m.issues.push(`Missing dependency: ${d}.`);
    for (const b of m.breaks) if (provided.has(b)) m.issues.push(`Declares itself incompatible with "${b}", which is installed.`);
  }
  return mods.map(({ depends, breaks, provided: _p, ...rest }) => rest).sort((a, b) => a.name.localeCompare(b.name));
}

function modFile(instanceId: string, filename: string) {
  const dir = path.join(gameDir(instanceId), 'mods');
  const full = path.join(dir, path.basename(filename));
  if (path.basename(filename) !== filename || !isInside(dir, full)) throw new Error('Invalid mod file name.');
  return full;
}

export function toggleMod(instanceId: string, filename: string, enable: boolean) {
  const from = modFile(instanceId, filename);
  const to = enable ? from.replace(/\.disabled$/i, '') : from.endsWith('.disabled') ? from : from + '.disabled';
  if (from !== to) fs.renameSync(from, to);
}

export function removeMod(instanceId: string, filename: string) {
  backupMods(instanceId, 'before-remove');
  fs.rmSync(modFile(instanceId, filename), { force: true });
  getDb().prepare('DELETE FROM mods WHERE instance_id=? AND filename=?').run(instanceId, filename.replace(/\.disabled$/i, ''));
}

export function importJars(instanceId: string, files: string[]): { added: string[]; skipped: string[] } {
  const dir = ensureDir(path.join(gameDir(instanceId), 'mods'));
  const added: string[] = []; const skipped: string[] = [];
  for (const f of files) {
    const name = path.basename(f);
    const dest = path.join(dir, name);
    if (!/\.jar$/i.test(name)) { skipped.push(`${name}: not a .jar`); continue; }
    if (fs.existsSync(dest)) { skipped.push(`${name}: already exists`); continue; }
    if (!readFabricJson(f)) { skipped.push(`${name}: not a Fabric mod (no fabric.mod.json)`); continue; }
    fs.copyFileSync(f, dest + '.part'); fs.renameSync(dest + '.part', dest);
    added.push(name);
  }
  return { added, skipped };
}

export async function checkUpdates(instanceId: string): Promise<{ projectId: string; title: string; from: string; to: string; versionId: string }[]> {
  const inst = getInstance(instanceId);
  const rows = getDb().prepare('SELECT * FROM mods WHERE instance_id=?').all(instanceId) as any[];
  const out = [];
  for (const r of rows) {
    try {
      const list = await versionsFor(r.project_id, r.project_type, inst.mc_version, inst.loader);
      const latest = list.find((x) => x.channel === 'release') ?? list[0];
      if (latest && latest.id !== r.version_id) out.push({ projectId: r.project_id, title: r.title, from: r.version_number, to: latest.number, versionId: latest.id });
    } catch { /* skip projects that fail to load */ }
  }
  return out;
}

// ---------- Backups ----------

const backupsDir = (id: string) => path.join(instanceRoot(id), 'backups');

export function backupMods(instanceId: string, label: string): string | null {
  const dir = path.join(gameDir(instanceId), 'mods');
  if (!fs.existsSync(dir)) return null;
  const out = path.join(ensureDir(backupsDir(instanceId)), `mods-${Date.now()}-${label}.zip`);
  const z = new AdmZip(); z.addLocalFolder(dir); z.writeZip(out);
  const all = fs.readdirSync(backupsDir(instanceId)).filter((f) => f.startsWith('mods-')).sort();
  for (const old of all.slice(0, Math.max(0, all.length - 15))) fs.rmSync(path.join(backupsDir(instanceId), old), { force: true });
  return out;
}
export const listBackups = (id: string) => (fs.existsSync(backupsDir(id)) ? fs.readdirSync(backupsDir(id)).filter((f) => f.startsWith('mods-')).sort().reverse() : []);

export function restoreBackup(instanceId: string, name: string) {
  const file = path.join(backupsDir(instanceId), path.basename(name));
  if (!fs.existsSync(file)) throw new Error('Backup not found.');
  backupMods(instanceId, 'before-restore');
  const dir = path.join(gameDir(instanceId), 'mods');
  const tmp = dir + '.restore';
  fs.rmSync(tmp, { recursive: true, force: true });
  ensureDir(tmp);
  new AdmZip(file).extractAllTo(tmp, true);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  for (const r of getDb().prepare("SELECT id, filename FROM mods WHERE instance_id=? AND project_type='mod'").all(instanceId) as any[]) {
    if (!fs.existsSync(path.join(dir, r.filename)) && !fs.existsSync(path.join(dir, r.filename + '.disabled'))) getDb().prepare('DELETE FROM mods WHERE id=?').run(r.id);
  }
}
