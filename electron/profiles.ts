import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { getDb } from './db';
import { getInstance, updateInstance } from './instances';
import { gameDir } from './paths';
import { getHardware } from './hardware';
import { isRunning } from './minecraft/launch';
import { listLocalMods, toggleMod } from './modrinth';
import * as perf from './perf';
import * as hud from './hud';
import { notify } from './notifications';

export interface PvpProfile {
  id: string; name: string; description: string; builtin: boolean;
  perf: perf.ProfileId | null; hudTheme: string | null; hud?: hud.HudConfig;
  options: Record<string, string>;      // extra options.txt overrides
  resourcePacks: string[];              // name fragments (built-in) or exact "file/x.zip" entries (custom)
  enableMods: string[]; disableMods: string[]; // mod ids
  installPerfMods: boolean; ramMb: number | null; jvmArgs: string | null;
}

const B = (p: Partial<PvpProfile> & Pick<PvpProfile, 'id' | 'name' | 'description'>): PvpProfile => ({
  builtin: true, perf: null, hudTheme: null, options: {}, resourcePacks: [], enableMods: [], disableMods: [], installPerfMods: true, ramMb: null, jvmArgs: null, ...p
});

export const BUILTIN: PvpProfile[] = [
  B({ id: 'competitive-ffa', name: 'Competitive FFA', description: 'High FPS, minimal particles, competitive HUD, PvP-friendly resource pack if you have one.', perf: 'competitive-pvp', hudTheme: 'dark-competitive', resourcePacks: ['pvp'], options: { particles: '2', entityShadows: 'false' } }),
  B({ id: 'crystal-pvp', name: 'Crystal PvP', description: 'Combat info HUD, target and armor status, custom crosshair, performance-focused graphics.', perf: 'competitive-pvp', hudTheme: 'full-combat', resourcePacks: ['pvp', 'crystal'], options: { particles: '2' } }),
  B({ id: 'sword-pvp', name: 'Sword PvP', description: 'Keystrokes, CPS, FPS, ping, armor and potion status.', perf: 'competitive-pvp', hudTheme: 'lunar-pvp', resourcePacks: ['pvp'] }),
  B({ id: 'smp-performance', name: 'SMP Performance', description: 'Smooth survival multiplayer: balanced settings, entity and chunk optimizations, performance monitor.', perf: 'balanced', hudTheme: 'fps-focus' }),
  B({ id: 'maximum-fps', name: 'Maximum FPS', description: 'Performance above everything else.', perf: 'maximum-fps', hudTheme: 'fps-focus' }),
  B({ id: 'visual-quality', name: 'Visual Quality', description: 'Best looks that your hardware handles, with Iris for shaders.', perf: 'visual-quality', hudTheme: 'clean-vanilla' })
];

// ---------- storage ----------
const customRows = () => (getDb().prepare('SELECT id,data FROM pvp_profiles ORDER BY created_at').all() as { id: string; data: string }[]);
export function listProfiles(): PvpProfile[] {
  const custom = customRows().map((r) => { try { return sanitizeProfile({ ...JSON.parse(r.data), id: r.id, builtin: false }); } catch { return null; } }).filter((x): x is PvpProfile => !!x);
  return [...BUILTIN, ...custom];
}
const getProfile = (id: string) => { const p = listProfiles().find((x) => x.id === id); if (!p) throw new Error('Profile not found.'); return p; };

const SAFE_OPT_KEYS = new Set(['renderDistance', 'simulationDistance', 'entityDistanceScaling', 'maxFps', 'enableVsync', 'particles', 'graphicsMode', 'entityShadows', 'renderClouds', 'biomeBlendRadius', 'mipmapLevels', 'fov', 'guiScale', 'ao', 'bobView', 'fullscreen', 'gamma']);
const SAFE_VAL = /^[\w."\-, :]{0,40}$/;
const modId = /^[a-z0-9_.\-]{1,64}$/;
const packName = (s: string) => s.replace(/[\\/]/g, '').replace(/\.\./g, '').slice(0, 100);

export function sanitizeProfile(raw: any): PvpProfile {
  if (!raw || typeof raw !== 'object') throw new Error('Not a profile file.');
  const str = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
  const options: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw.options ?? {})) if (SAFE_OPT_KEYS.has(k) && typeof v === 'string' && SAFE_VAL.test(v)) options[k] = v;
  const perfIds = perf.PROFILES.map((p) => p.id);
  const name = str(raw.name, 60).trim();
  if (!name) throw new Error('Profile has no name.');
  return {
    id: typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : randomUUID(), name, description: str(raw.description, 300), builtin: false,
    perf: perfIds.includes(raw.perf) ? raw.perf : null,
    hudTheme: typeof raw.hudTheme === 'string' && hud.THEMES.some((t) => t.id === raw.hudTheme) ? raw.hudTheme : null,
    hud: raw.hud ? hud.sanitizeHud(raw.hud) : undefined, options,
    resourcePacks: (Array.isArray(raw.resourcePacks) ? raw.resourcePacks : []).filter((x: unknown) => typeof x === 'string').slice(0, 30).map(packName).filter(Boolean),
    enableMods: (Array.isArray(raw.enableMods) ? raw.enableMods : []).filter((x: unknown) => typeof x === 'string' && modId.test(x)).slice(0, 100),
    disableMods: (Array.isArray(raw.disableMods) ? raw.disableMods : []).filter((x: unknown) => typeof x === 'string' && modId.test(x)).slice(0, 100),
    installPerfMods: raw.installPerfMods === true, ramMb: typeof raw.ramMb === 'number' && raw.ramMb >= 1024 && raw.ramMb <= 65536 ? Math.round(raw.ramMb) : null,
    jvmArgs: typeof raw.jvmArgs === 'string' && !/[;&|`$<>\n]/.test(raw.jvmArgs) ? raw.jvmArgs.slice(0, 600) : null
  };
}

export function saveCustom(p: unknown): PvpProfile {
  const clean = sanitizeProfile(p);
  if (BUILTIN.some((b) => b.id === clean.id)) clean.id = randomUUID();
  getDb().prepare('INSERT INTO pvp_profiles(id,name,data,created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, data=excluded.data')
    .run(clean.id, clean.name, JSON.stringify(clean), Date.now());
  return clean;
}
export function deleteCustom(id: string) {
  if (BUILTIN.some((b) => b.id === id)) throw new Error('Built-in profiles cannot be deleted. Duplicate one to customize it.');
  getDb().prepare('DELETE FROM pvp_profiles WHERE id=?').run(id);
}
export function duplicate(id: string): PvpProfile {
  const p = getProfile(id);
  return saveCustom({ ...p, id: randomUUID(), name: `${p.name} (copy)`, hud: p.hud ?? (p.hudTheme ? hud.buildTheme(p.hudTheme) : undefined) });
}

/** Builds a custom profile from what the instance uses right now. */
export function fromCurrent(instanceId: string, name: string): PvpProfile {
  const inst = getInstance(instanceId);
  const opts = perf.parseOptions(perf.readOptions(instanceId));
  const options: Record<string, string> = {};
  for (const k of SAFE_OPT_KEYS) { const v = opts.get(k); if (v !== undefined) options[k] = v; }
  let packs: string[] = [];
  try { packs = JSON.parse(opts.get('resourcePacks') ?? '[]').filter((x: string) => x.startsWith('file/')).map((x: string) => x.slice(5)); } catch { /* ignore */ }
  const mods = inst.loader === 'fabric' ? listLocalMods(instanceId) : [];
  return saveCustom({
    name, description: `Saved from "${inst.name}"`, perf: null, hudTheme: null, hud: hud.readHud(instanceId), options, resourcePacks: packs,
    disableMods: mods.filter((m) => !m.enabled).map((m) => m.id), enableMods: mods.filter((m) => m.enabled).map((m) => m.id).filter((i) => modId.test(i)),
    installPerfMods: false, ramMb: inst.ram_mb, jvmArgs: inst.jvm_args
  });
}

// ---------- export / import ----------
export const exportProfile = (id: string) => JSON.stringify({ nova: 'pvp-profile', version: 1, profile: (({ id: _i, builtin: _b, ...r }) => r)(getProfile(id)) }, null, 2);
export function parseImport(text: string): PvpProfile {
  if (text.length > 262144) throw new Error('File is too large to be a profile.');
  let j: any; try { j = JSON.parse(text); } catch { throw new Error('This is not a valid profile file.'); }
  if (j?.nova !== 'pvp-profile' || !j.profile) throw new Error('This file is not a NOVA PvP profile.');
  return sanitizeProfile({ ...j.profile, id: randomUUID() });
}
export async function importFromUrl(url: string): Promise<PvpProfile> {
  if (!/^https:\/\//.test(url)) throw new Error('Only https:// links are allowed.');
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
  return parseImport(await res.text());
}

// ---------- apply ----------
const state = (id: string) => (getDb().prepare('SELECT * FROM instance_state WHERE instance_id=?').get(id) as any) ?? {};
const setState = (id: string, patch: { active_profile?: string | null; pending_profile?: string | null }) => {
  const cur = state(id);
  const next = { active_profile: cur.active_profile ?? null, pending_profile: cur.pending_profile ?? null, ...patch };
  getDb().prepare('INSERT INTO instance_state(instance_id,active_profile,pending_profile) VALUES(?,?,?) ON CONFLICT(instance_id) DO UPDATE SET active_profile=excluded.active_profile, pending_profile=excluded.pending_profile')
    .run(id, next.active_profile, next.pending_profile);
};
export const activeProfile = (id: string): string | null => state(id).active_profile ?? null;
export const pendingProfile = (id: string): string | null => state(id).pending_profile ?? null;

function matchPacks(instanceId: string, wanted: string[]): { entries: string[]; missing: string[] } {
  const dir = path.join(gameDir(instanceId), 'resourcepacks');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const entries: string[] = []; const missing: string[] = [];
  for (const w of wanted) {
    const hit = files.find((f) => f === w) ?? files.find((f) => f.toLowerCase().includes(w.toLowerCase()));
    if (hit) { if (!entries.includes(`file/${hit}`)) entries.push(`file/${hit}`); } else missing.push(w);
  }
  return { entries, missing };
}

export async function preview(instanceId: string, profileId: string) {
  const p = getProfile(profileId); const inst = getInstance(instanceId);
  const current = perf.parseOptions(perf.readOptions(instanceId));
  const out: any = { profile: p.name, instance: inst.name, running: isRunning(instanceId), hud: null, ram: null, jvm: null, options: [], packs: null, mods: null, toggles: [], warnings: [] as string[] };
  const hudStatus = hud.modStatus(instanceId);
  out.hud = { theme: p.hud ? 'Custom layout' : hud.THEMES.find((t) => t.id === p.hudTheme)?.name ?? 'unchanged', modInstalled: !!hudStatus.installed, modBundled: !!hudStatus.bundled };
  if (inst.loader === 'fabric' && !hudStatus.bundled) out.warnings.push('The HUD mod is not bundled in this NOVA build, so the HUD layout is saved but will not show in game.');
  if (inst.loader !== 'fabric') out.warnings.push('Vanilla instance: the HUD and mod changes are skipped. Settings are still applied.');

  let opts: Record<string, string> = {};
  if (p.perf) {
    const s = await perf.settingsFor(p.perf); opts = { ...s.options };
    out.ram = { from: inst.ram_mb, to: p.ramMb ?? s.ramMb }; out.jvm = { from: inst.jvm_args ?? '', to: p.jvmArgs ?? s.jvm };
  } else { if (p.ramMb) out.ram = { from: inst.ram_mb, to: p.ramMb }; if (p.jvmArgs !== null) out.jvm = { from: inst.jvm_args ?? '', to: p.jvmArgs }; }
  opts = { ...opts, ...p.options };
  out.options = Object.entries(opts).map(([key, to]) => ({ key, from: current.get(key) ?? null, to })).filter((o) => o.from !== o.to);
  if (p.resourcePacks.length) {
    const exact = p.resourcePacks.map((x) => x.replace(/^file\//, ''));
    out.packs = matchPacks(instanceId, exact);
  }
  if (inst.loader === 'fabric') {
    if (p.perf && p.installPerfMods) out.mods = (await perf.buildPlan(instanceId, p.perf)).mods;
    const local = listLocalMods(instanceId);
    for (const m of local) {
      if (p.disableMods.includes(m.id) && m.enabled) out.toggles.push({ name: m.name, enable: false });
      if (p.enableMods.includes(m.id) && !m.enabled) out.toggles.push({ name: m.name, enable: true });
    }
  }
  return out;
}

export async function apply(instanceId: string, profileId: string, opts: { allowQueue?: boolean } = { allowQueue: true }) {
  const p = getProfile(profileId); const inst = getInstance(instanceId);
  if (isRunning(instanceId)) {
    if (!opts.allowQueue) throw new Error('Close Minecraft first.');
    setState(instanceId, { pending_profile: p.id });
    notify('profile', `Profile queued: ${p.name}`, 'It will be applied the next time you launch this instance.');
    return { queued: true, applied: [] as string[], failed: [] as string[] };
  }
  const applied: string[] = []; const failed: string[] = [];
  const before = { ram: inst.ram_mb, jvm: inst.jvm_args, options: perf.readOptions(instanceId), added: [] as string[], hud: hud.readHudRaw(instanceId), toggled: [] as { filename: string; wasEnabled: boolean }[] };

  if (inst.loader === 'fabric') {
    try { const r = await hud.installHudMod(instanceId); before.added.push(...r.addedFiles); applied.push(`HUD mod ${r.version}`); }
    catch (e: any) { failed.push(`HUD mod: ${e.message}`); }
    try {
      if (p.hud) hud.writeHud(instanceId, p.hud); else if (p.hudTheme) hud.writeHud(instanceId, hud.buildTheme(p.hudTheme));
      if (p.hud || p.hudTheme) applied.push('HUD layout');
    } catch (e: any) { failed.push(`HUD layout: ${e.message}`); }
    if (p.perf && p.installPerfMods) {
      const r = await perf.installProfileMods(instanceId, p.perf);
      before.added.push(...r.added); failed.push(...r.failed);
      if (r.added.length) applied.push(`${r.added.length} performance mod file(s)`);
    }
    for (const m of listLocalMods(instanceId)) {
      try {
        if (p.disableMods.includes(m.id) && m.enabled) { toggleMod(instanceId, m.filename, false); before.toggled.push({ filename: m.filename, wasEnabled: true }); }
        else if (p.enableMods.includes(m.id) && !m.enabled) { toggleMod(instanceId, m.filename, true); before.toggled.push({ filename: m.filename.replace(/\.disabled$/i, ''), wasEnabled: false }); }
      } catch (e: any) { failed.push(`${m.name}: ${e.message}`); }
    }
  }

  let optChanges: Record<string, string> = {};
  if (p.perf) {
    const s = await perf.settingsFor(p.perf); optChanges = { ...s.options };
    updateInstance(instanceId, { ram_mb: p.ramMb ?? s.ramMb, jvm_args: p.jvmArgs ?? s.jvm }); applied.push('Memory and JVM settings');
  } else {
    if (p.ramMb) updateInstance(instanceId, { ram_mb: p.ramMb });
    if (p.jvmArgs !== null) updateInstance(instanceId, { jvm_args: p.jvmArgs });
  }
  optChanges = { ...optChanges, ...p.options };
  if (p.resourcePacks.length) {
    const { entries } = matchPacks(instanceId, p.resourcePacks.map((x) => x.replace(/^file\//, '')));
    let keep: string[] = [];
    try { keep = (JSON.parse(perf.parseOptions(before.options).get('resourcePacks') ?? '[]') as string[]).filter((x) => !x.startsWith('file/') && x !== 'vanilla'); } catch { /* ignore */ }
    optChanges.resourcePacks = JSON.stringify(['vanilla', ...keep, ...entries]);
    applied.push(entries.length ? `${entries.length} resource pack(s)` : 'resource packs (none of the listed packs are installed)');
  }
  if (Object.keys(optChanges).length) { perf.writeOptions(instanceId, perf.setOptionKeys(before.options, optChanges)); applied.push(`${Object.keys(optChanges).length} game settings`); }

  getDb().prepare('INSERT INTO snapshots(instance_id,label,created_at,data) VALUES(?,?,?,?)').run(instanceId, `Profile: ${p.name}`, Date.now(), JSON.stringify(before));
  setState(instanceId, { active_profile: p.id, pending_profile: null });
  notify('profile', `Profile applied: ${p.name}`, failed.length ? `${failed.length} item(s) failed.` : applied.join(', '));
  return { queued: false, applied, failed };
}

export async function applyPending(instanceId: string) {
  const id = pendingProfile(instanceId);
  if (!id) return null;
  try { return await apply(instanceId, id, { allowQueue: false }); } catch (e: any) { notify('profile', 'Queued profile could not be applied', e.message, true); setState(instanceId, { pending_profile: null }); return null; }
}

// ---------- recommendation ----------
export async function recommend(instanceId: string, mode?: string) {
  const inst = getInstance(instanceId); const hw = await getHardware(); const tier = perf.tierOf(hw);
  const mods = inst.loader === 'fabric' ? listLocalMods(instanceId) : [];
  const has = (id: string) => mods.some((m) => m.enabled && m.id === id);
  const m = (mode ?? '').toLowerCase();
  let id = 'competitive-ffa';
  if (/crystal/.test(m)) id = 'crystal-pvp'; else if (/sword|sweat|1\.9|combat/.test(m)) id = 'sword-pvp'; else if (/smp|survival/.test(m)) id = 'smp-performance';
  else if (/visual|shader|pretty|quality/.test(m)) id = 'visual-quality'; else if (/fps|potato|low/.test(m) || tier === 0) id = tier === 0 ? 'maximum-fps' : id;
  const p = getProfile(id);
  const bits = [`Minecraft ${inst.mc_version}`, inst.loader === 'fabric' ? 'Fabric' : 'vanilla', has('sodium') ? 'Sodium' : 'no Sodium'];
  return { profileId: id, text: `Your system is running ${bits.join(' with ')}, on ${hw.cpuModel} with ${Math.round(hw.totalRamMb / 1024)} GB RAM. NOVA recommends the ${p.name} profile${mode ? ` for ${mode}` : ''}. Review the proposed changes before applying; everything can be restored.` };
}
