import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { gameDir, versionsDir, ensureDir, isInside } from './paths';
import { getInstance } from './instances';
import { readOptions, parseOptions, setOptionKeys, writeOptions } from './perf';
import { isRunning } from './minecraft/launch';
import { listLocalMods } from './modrinth';
import { resolveVersion } from './minecraft/versions';

export type PackKind = 'resourcepack' | 'shader';
const dirFor = (id: string, k: PackKind) => path.join(gameDir(id), k === 'resourcepack' ? 'resourcepacks' : 'shaderpacks');

export interface PackInfo {
  file: string; kind: 'zip' | 'folder'; size: number; description: string | null; packFormat: number | null;
  enabled: boolean; position: number | null; warnings: string[];
}

async function expectedPackFormat(mc: string): Promise<number | null> {
  try {
    const v = await resolveVersion(mc, 'vanilla');
    const jar = path.join(versionsDir(), v.jarId, `${v.jarId}.jar`);
    if (!fs.existsSync(jar)) return null;
    const e = new AdmZip(jar).getEntry('version.json');
    if (!e) return null;
    const pv = JSON.parse(e.getData().toString('utf8')).pack_version;
    return pv?.resource_major ?? pv?.resource ?? null;
  } catch { return null; }
}

function readMeta(full: string, isDir: boolean): any | null {
  try {
    const txt = isDir ? (fs.existsSync(path.join(full, 'pack.mcmeta')) ? fs.readFileSync(path.join(full, 'pack.mcmeta'), 'utf8') : null)
      : new AdmZip(full).getEntry('pack.mcmeta')?.getData().toString('utf8') ?? null;
    return txt ? JSON.parse(txt.replace(/^\uFEFF/, '')).pack ?? null : null;
  } catch { return null; }
}
const major = (v: any) => (Array.isArray(v) ? Number(v[0]) : typeof v === 'number' ? v : null);
function formatRange(pack: any): [number, number] | null {
  if (!pack) return null;
  const sf = pack.supported_formats;
  if (pack.min_format != null && pack.max_format != null) return [major(pack.min_format)!, major(pack.max_format)!];
  if (Array.isArray(sf) && sf.length === 2) return [sf[0], sf[1]];
  if (sf && typeof sf === 'object' && sf.min_inclusive != null) return [sf.min_inclusive, sf.max_inclusive];
  if (typeof pack.pack_format === 'number') return [pack.pack_format, pack.pack_format];
  return null;
}
const descText = (d: any): string | null => (typeof d === 'string' ? d : Array.isArray(d) ? d.map(descText).join('') : d && typeof d === 'object' ? (d.text ?? '') + (d.extra ? descText(d.extra) : '') : null);

function enabledList(id: string): string[] {
  try { return JSON.parse(parseOptions(readOptions(id)).get('resourcePacks') ?? '[]'); } catch { return []; }
}

export async function listResourcePacks(instanceId: string): Promise<PackInfo[]> {
  const inst = getInstance(instanceId);
  const dir = dirFor(instanceId, 'resourcepack');
  if (!fs.existsSync(dir)) return [];
  const want = await expectedPackFormat(inst.mc_version);
  const en = enabledList(instanceId);
  const out: PackInfo[] = [];
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f); const st = fs.statSync(full);
    const isDir = st.isDirectory();
    if (!isDir && !/\.zip$/i.test(f)) continue;
    const pack = readMeta(full, isDir);
    const range = formatRange(pack); const warnings: string[] = [];
    if (!pack) warnings.push('No readable pack.mcmeta. Minecraft may not list this pack.');
    else if (want && range && (want < range[0] || want > range[1])) warnings.push(`Made for pack format ${range[0] === range[1] ? range[0] : range.join('-')}; Minecraft ${inst.mc_version} uses ${want}. It may be marked incompatible.`);
    const pos = en.indexOf(`file/${f}`);
    out.push({ file: f, kind: isDir ? 'folder' : 'zip', size: isDir ? 0 : st.size, description: descText(pack?.description), packFormat: range?.[0] ?? null, enabled: pos >= 0, position: pos >= 0 ? pos : null, warnings });
  }
  return out.sort((a, b) => (b.position ?? -1) - (a.position ?? -1) || a.file.localeCompare(b.file));
}

function guardRunning(id: string) { if (isRunning(id)) throw new Error('Close Minecraft first. Changing packs while the game runs gets overwritten when it exits.'); }
function writeEnabled(id: string, list: string[]) { writeOptions(id, setOptionKeys(readOptions(id), { resourcePacks: JSON.stringify(list) })); }

export function setPackEnabled(instanceId: string, file: string, enabled: boolean) {
  guardRunning(instanceId);
  const entry = `file/${path.basename(file)}`;
  let list = enabledList(instanceId);
  if (!list.includes('vanilla')) list = ['vanilla', ...list];
  list = list.filter((x) => x !== entry);
  if (enabled) list.push(entry); // last = highest priority
  writeEnabled(instanceId, list);
}
export function movePack(instanceId: string, file: string, delta: -1 | 1) {
  guardRunning(instanceId);
  const entry = `file/${path.basename(file)}`;
  const list = enabledList(instanceId); const i = list.indexOf(entry); const j = i + delta;
  if (i < 0 || j < 1 || j >= list.length) return; // keep "vanilla" at the bottom
  [list[i], list[j]] = [list[j], list[i]];
  writeEnabled(instanceId, list);
}

export function importPack(instanceId: string, kind: PackKind, src: string): string {
  const name = path.basename(src);
  if (!/\.zip$/i.test(name)) throw new Error(`${name}: only .zip files can be imported.`);
  const zip = new AdmZip(src);
  if (kind === 'resourcepack' && !zip.getEntry('pack.mcmeta')) throw new Error(`${name}: no pack.mcmeta at the top level. It may be a shader pack or a zip with an extra folder.`);
  if (kind === 'shader' && !zip.getEntries().some((e) => e.entryName.startsWith('shaders/'))) throw new Error(`${name}: no "shaders" folder found. This does not look like a shader pack.`);
  const dir = ensureDir(dirFor(instanceId, kind));
  const dest = path.join(dir, name);
  if (fs.existsSync(dest)) throw new Error(`${name} already exists in this instance.`);
  fs.copyFileSync(src, dest + '.part'); fs.renameSync(dest + '.part', dest);
  return name;
}

export function deletePack(instanceId: string, kind: PackKind, file: string) {
  const full = path.join(dirFor(instanceId, kind), path.basename(file));
  if (!isInside(dirFor(instanceId, kind), full)) throw new Error('Invalid file.');
  if (kind === 'resourcepack') { try { setPackEnabled(instanceId, file, false); } catch { /* game running -> fall through to error below */ } }
  guardRunning(instanceId);
  fs.rmSync(full, { recursive: true, force: true });
}

// ---------- shaders (Iris) ----------
const irisFile = (id: string) => path.join(gameDir(id), 'config', 'iris.properties');
function readProps(file: string): Map<string, string> {
  const m = new Map<string, string>();
  if (fs.existsSync(file)) for (const l of fs.readFileSync(file, 'utf8').split(/\r?\n/)) { const i = l.indexOf('='); if (i > 0 && !l.startsWith('#')) m.set(l.slice(0, i).trim(), l.slice(i + 1).trim()); }
  return m;
}
export function listShaders(instanceId: string) {
  const inst = getInstance(instanceId);
  const dir = dirFor(instanceId, 'shader');
  const props = readProps(irisFile(instanceId));
  const active = props.get('enableShaders') === 'true' ? props.get('shaderPack') ?? null : null;
  const iris = inst.loader === 'fabric' && listLocalMods(instanceId).some((m) => m.enabled && m.id === 'iris');
  const packs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.zip$/i.test(f) || fs.statSync(path.join(dir, f)).isDirectory()).map((f) => {
    const full = path.join(dir, f); const isDir = fs.statSync(full).isDirectory(); const warnings: string[] = [];
    try { const ok = isDir ? fs.existsSync(path.join(full, 'shaders')) : new AdmZip(full).getEntries().some((e) => e.entryName.startsWith('shaders/')); if (!ok) warnings.push('No "shaders" folder found. Iris may not load this pack.'); }
    catch { warnings.push('This zip cannot be read.'); }
    return { file: f, size: isDir ? 0 : fs.statSync(full).size, enabled: active === f, warnings };
  }) : [];
  return { iris, irisNote: iris ? null : inst.loader === 'fabric' ? 'Iris is not installed in this instance. Install it from Modrinth to use shaders (it also needs Sodium).' : 'Shaders need a Fabric instance with Iris and Sodium.', packs };
}
export function setShader(instanceId: string, file: string | null) {
  guardRunning(instanceId);
  const props = readProps(irisFile(instanceId));
  if (file) { props.set('shaderPack', path.basename(file)); props.set('enableShaders', 'true'); } else props.set('enableShaders', 'false');
  ensureDir(path.dirname(irisFile(instanceId)));
  const text = [...props.entries()].map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  fs.writeFileSync(irisFile(instanceId) + '.part', text); fs.renameSync(irisFile(instanceId) + '.part', irisFile(instanceId));
}
