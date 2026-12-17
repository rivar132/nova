import fs from 'fs';
import path from 'path';
import { getDb } from './db';
import { getInstance, updateInstance } from './instances';
import { gameDir } from './paths';
import { getHardware, recommendRamMb, HardwareInfo } from './hardware';
import { findJavaFor } from './java';
import { getVersionJson } from './minecraft/versions';
import { isRunning } from './minecraft/launch';
import { listLocalMods, planInstall, installPlan, backupMods, project, toggleMod, Plan } from './modrinth';
import { restoreHudRaw } from './hud';

export type ProfileId = 'maximum-fps' | 'competitive-pvp' | 'balanced' | 'visual-quality' | 'potato';
type Tier = 0 | 1 | 2;

interface ProfileDef {
  id: ProfileId; name: string; description: string; mods: string[];
  ramFactor: number; renderDistance: [number, number, number]; simDistance: [number, number, number];
  particles: 0 | 1 | 2; graphicsMode: 0 | 1; shadows: boolean; clouds: 'true' | 'fast' | 'false';
  maxFps: number; vsync: boolean; entityScale: number; biomeBlend: number; mipmaps: number;
}

const CORE = ['sodium', 'lithium', 'ferrite-core'];
export const PROFILES: ProfileDef[] = [
  { id: 'maximum-fps', name: 'Maximum FPS', description: 'Highest frame rate. Lowest visual quality.', mods: [...CORE, 'immediatelyfast', 'entityculling', 'moreculling', 'modernfix', 'dynamic-fps', 'ebe', 'sodium-extra'],
    ramFactor: 1, renderDistance: [6, 8, 12], simDistance: [5, 6, 8], particles: 2, graphicsMode: 0, shadows: false, clouds: 'false', maxFps: 260, vsync: false, entityScale: 0.75, biomeBlend: 1, mipmaps: 2 },
  { id: 'competitive-pvp', name: 'Competitive PvP', description: 'High FPS with full entity visibility for fights.', mods: [...CORE, 'immediatelyfast', 'entityculling', 'modernfix', 'dynamic-fps', 'sodium-extra'],
    ramFactor: 1, renderDistance: [8, 10, 12], simDistance: [5, 8, 8], particles: 2, graphicsMode: 0, shadows: false, clouds: 'false', maxFps: 260, vsync: false, entityScale: 1, biomeBlend: 1, mipmaps: 2 },
  { id: 'balanced', name: 'Balanced', description: 'Good FPS without giving up how the game looks.', mods: [...CORE, 'immediatelyfast', 'modernfix'],
    ramFactor: 1, renderDistance: [8, 12, 16], simDistance: [6, 10, 12], particles: 1, graphicsMode: 1, shadows: true, clouds: 'fast', maxFps: 144, vsync: false, entityScale: 1, biomeBlend: 2, mipmaps: 4 },
  { id: 'visual-quality', name: 'Visual Quality', description: 'Best looks that the hardware can still handle. Adds Iris for shaders.', mods: [...CORE, 'immediatelyfast', 'iris'],
    ramFactor: 1.25, renderDistance: [10, 16, 20], simDistance: [8, 10, 12], particles: 0, graphicsMode: 1, shadows: true, clouds: 'true', maxFps: 120, vsync: true, entityScale: 1, biomeBlend: 5, mipmaps: 4 },
  { id: 'potato', name: 'Potato PC', description: 'For weak hardware. Trades looks for playability.', mods: [...CORE, 'modernfix', 'entityculling', 'moreculling', 'dynamic-fps', 'sodium-extra'],
    ramFactor: 0.75, renderDistance: [4, 6, 8], simDistance: [5, 5, 6], particles: 2, graphicsMode: 0, shadows: false, clouds: 'false', maxFps: 120, vsync: false, entityScale: 0.5, biomeBlend: 0, mipmaps: 0 }
];

const JVM_PRESET = '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=50 -XX:+PerfDisableSharedMem';
const OUTDATED_FLAGS = ['UseConcMarkSweepGC', 'UseParNewGC', 'PermSize', 'MaxPermSize', 'AggressiveOpts', 'UseFastAccessorMethods', 'CMSIncrementalMode', 'UseBiasedLocking'];

export function tierOf(hw: HardwareInfo): Tier {
  const ramGb = hw.totalRamMb / 1024;
  if (hw.threads >= 12 && ramGb >= 15) return 2;
  if (hw.threads >= 6 && ramGb >= 7) return 1;
  return 0;
}
export const isIntegrated = (hw: HardwareInfo) => hw.gpus.length > 0 && hw.gpus.every((g) => /intel|uhd|iris|radeon\(tm\) graphics|vega \d|radeon graphics/i.test(g.model));

// ---------- options.txt ----------

const optionsPath = (id: string) => path.join(gameDir(id), 'options.txt');
export const readOptions = (id: string): string | null => (fs.existsSync(optionsPath(id)) ? fs.readFileSync(optionsPath(id), 'utf8') : null);
export function parseOptions(text: string | null): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of (text ?? '').split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) m.set(line.slice(0, i), line.slice(i + 1)); }
  return m;
}
export function writeOptions(id: string, text: string) {
  const p = optionsPath(id);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p + '.part', text); fs.renameSync(p + '.part', p);
}
export function setOptionKeys(text: string | null, changes: Record<string, string>): string {
  const lines = (text ?? '').split(/\r?\n/).filter((l, i, a) => !(l === '' && i === a.length - 1));
  const seen = new Set<string>();
  const out = lines.map((l) => { const i = l.indexOf(':'); const k = i > 0 ? l.slice(0, i) : ''; if (k in changes) { seen.add(k); return `${k}:${changes[k]}`; } return l; });
  for (const [k, v] of Object.entries(changes)) if (!seen.has(k)) out.push(`${k}:${v}`);
  return out.join('\n') + '\n';
}

// ---------- Recommendation + plan ----------

export interface PerfPlan {
  instanceId: string; profileId: ProfileId; tier: Tier;
  ram: { from: number | null; to: number };
  jvm: { from: string; to: string };
  options: { key: string; from: string | null; to: string }[];
  mods: { slug: string; status: 'install' | 'present' | 'skip'; title?: string; versionNumber?: string; reason?: string; extras?: string[] }[];
  notes: string[]; warnings: string[];
}

export function recommendedRam(hw: HardwareInfo, factor: number): number {
  let ram = Math.floor((recommendRamMb(hw.totalRamMb) * factor) / 512) * 512;
  if (hw.totalRamMb <= 6144) ram = Math.min(ram, 3072);
  return Math.max(2048, Math.min(10240, ram));
}

export async function settingsFor(profileId: ProfileId, hwIn?: HardwareInfo) {
  const prof = PROFILES.find((p) => p.id === profileId);
  if (!prof) throw new Error('Unknown profile.');
  const hw = hwIn ?? (await getHardware());
  const tier = tierOf(hw);
  const rdShift = isIntegrated(hw) ? 2 : 0;
  const rd = Math.max(2, prof.renderDistance[tier] - rdShift);
  const sd = Math.min(rd, prof.simDistance[tier]);
  const options: Record<string, string> = {
    renderDistance: String(rd), simulationDistance: String(sd), entityDistanceScaling: String(prof.entityScale),
    maxFps: String(prof.maxFps), enableVsync: String(prof.vsync), particles: String(prof.particles), graphicsMode: String(prof.graphicsMode),
    entityShadows: String(prof.shadows), renderClouds: `"${prof.clouds}"`, biomeBlendRadius: String(prof.biomeBlend), mipmapLevels: String(prof.mipmaps)
  };
  return { options, ramMb: recommendedRam(hw, prof.ramFactor), jvm: JVM_PRESET, prof, tier };
}

/** Installs the compatible performance mods for a profile. Returns file names added (for restore points). */
export async function installProfileMods(instanceId: string, profileId: ProfileId): Promise<{ added: string[]; failed: string[]; skipped: string[] }> {
  const plan = await buildPlan(instanceId, profileId);
  const out = { added: [] as string[], failed: [] as string[], skipped: plan.mods.filter((m) => m.status === 'skip').map((m) => `${m.slug}: ${m.reason}`) };
  backupMods(instanceId, `before-${profileId}`);
  for (const m of plan.mods.filter((x) => x.status === 'install')) {
    try {
      const p = await project(m.slug);
      const files = await installPlan(instanceId, await planInstall(instanceId, p.id));
      out.added.push(...files.map((f) => path.basename(f)));
    } catch (e: any) { out.failed.push(`${m.title ?? m.slug}: ${e.message}`); }
  }
  return out;
}

export async function buildPlan(instanceId: string, profileId: ProfileId): Promise<PerfPlan> {
  const prof = PROFILES.find((p) => p.id === profileId);
  if (!prof) throw new Error('Unknown profile.');
  const inst = getInstance(instanceId);
  const hw = await getHardware();
  const tier = tierOf(hw);
  const notes: string[] = []; const warnings: string[] = [];
  if (isIntegrated(hw)) { notes.push('Your GPU looks integrated, so render distance is kept lower than the tier would normally allow.'); }
  const { options: desired } = await settingsFor(profileId, hw);
  const current = parseOptions(readOptions(instanceId));
  const options = Object.entries(desired).map(([key, to]) => ({ key, from: current.get(key) ?? null, to })).filter((o) => o.from !== o.to);

  const mods: PerfPlan['mods'] = [];
  if (inst.loader !== 'fabric') {
    notes.push('This is a vanilla instance, so only settings and memory are changed. Create a Fabric instance to use performance mods.');
  } else {
    const local = listLocalMods(instanceId);
    const present = (slug: string) => local.some((m) => m.enabled && (m.id === slug || m.id === slug.replace(/-/g, '') || m.id.replace(/[-_]/g, '') === slug.replace(/-/g, '')));
    const tracked = new Set((getDb().prepare('SELECT project_id FROM mods WHERE instance_id=?').all(instanceId) as any[]).map((r) => r.project_id));
    for (const slug of prof.mods) {
      try {
        const p = await project(slug);
        if (present(slug) || tracked.has(p.id)) { mods.push({ slug, status: 'present', title: p.title }); continue; }
        const plan = await planInstall(instanceId, p.id);
        const main = plan.items.find((i) => i.projectId === p.id)!;
        mods.push({ slug, status: 'install', title: p.title, versionNumber: main.versionNumber, extras: plan.items.filter((i) => i.projectId !== p.id).map((i) => `${i.title} ${i.versionNumber}`) });
        warnings.push(...plan.warnings);
      } catch (e: any) {
        mods.push({ slug, status: 'skip', reason: e.message });
      }
    }
  }

  const ramTo = recommendedRam(hw, prof.ramFactor);
  const inst2 = getInstance(instanceId);
  return {
    instanceId, profileId, tier,
    ram: { from: inst2.ram_mb, to: ramTo },
    jvm: { from: inst2.jvm_args ?? '', to: JVM_PRESET },
    options, mods, notes, warnings: [...new Set(warnings)]
  };
}

// ---------- Apply / restore ----------

export interface Selection { ram: boolean; jvm: boolean; options: string[]; mods: string[] }

export async function applyPlan(instanceId: string, profileId: ProfileId, sel: Selection, onProgress?: (msg: string) => void) {
  if (isRunning(instanceId)) throw new Error('Close Minecraft first. NOVA will not change files of a running game.');
  const plan = await buildPlan(instanceId, profileId);
  const inst = getInstance(instanceId);
  const before = { ram: inst.ram_mb, jvm: inst.jvm_args, options: readOptions(instanceId), added: [] as string[] };
  const result = { applied: [] as string[], failed: [] as string[] };

  if (sel.mods.length) backupMods(instanceId, `before-${profileId}`);
  if (sel.ram) { updateInstance(instanceId, { ram_mb: plan.ram.to }); result.applied.push(`RAM ${plan.ram.to} MB`); }
  if (sel.jvm) { updateInstance(instanceId, { jvm_args: plan.jvm.to }); result.applied.push('JVM arguments'); }
  const chosen = plan.options.filter((o) => sel.options.includes(o.key));
  if (chosen.length) {
    writeOptions(instanceId, setOptionKeys(before.options, Object.fromEntries(chosen.map((o) => [o.key, o.to]))));
    result.applied.push(`${chosen.length} game settings`);
  }
  for (const m of plan.mods.filter((x) => x.status === 'install' && sel.mods.includes(x.slug))) {
    try {
      onProgress?.(`Installing ${m.title}`);
      const p = await project(m.slug);
      const mp: Plan = await planInstall(instanceId, p.id);
      const files = await installPlan(instanceId, mp);
      before.added.push(...files.map((f) => path.basename(f)));
      result.applied.push(m.title ?? m.slug);
    } catch (e: any) { result.failed.push(`${m.title ?? m.slug}: ${e.message}`); }
  }
  getDb().prepare('INSERT INTO snapshots(instance_id,label,created_at,data) VALUES(?,?,?,?)')
    .run(instanceId, PROFILES.find((p) => p.id === profileId)!.name, Date.now(), JSON.stringify(before));
  return result;
}

export const listSnapshots = (instanceId: string) =>
  (getDb().prepare('SELECT id,label,created_at FROM snapshots WHERE instance_id=? ORDER BY id DESC').all(instanceId) as any[]);

export function restoreSnapshot(snapshotId: number) {
  const row = getDb().prepare('SELECT * FROM snapshots WHERE id=?').get(snapshotId) as any;
  if (!row) throw new Error('Snapshot not found.');
  const id: string = row.instance_id;
  if (isRunning(id)) throw new Error('Close Minecraft first.');
  const d = JSON.parse(row.data) as { ram: number | null; jvm: string | null; options: string | null; added: string[]; hud?: string | null; toggled?: { filename: string; wasEnabled: boolean }[] };
  updateInstance(id, { ram_mb: d.ram, jvm_args: d.jvm });
  if (d.options === null) fs.rmSync(optionsPath(id), { force: true }); else writeOptions(id, d.options);
  for (const f of d.added) {
    const full = path.join(gameDir(id), 'mods', path.basename(f));
    for (const s of ['', '.disabled']) fs.rmSync(full + s, { force: true });
    getDb().prepare('DELETE FROM mods WHERE instance_id=? AND filename=?').run(id, path.basename(f));
  }
  if ('hud' in d) restoreHudRaw(id, d.hud ?? null);
  for (const t of d.toggled ?? []) { try { toggleMod(id, t.filename, t.wasEnabled); } catch { /* file may be gone */ } }
  getDb().prepare('DELETE FROM snapshots WHERE id=?').run(snapshotId);
}

// ---------- Analysis (evidence-based, no fake measurements) ----------

export interface Finding { severity: 'info' | 'warn' | 'issue'; title: string; detail: string; evidence: 'config' | 'log' | 'hardware' | 'measured' }

export function readLogTail(instanceId: string, bytes = 2_000_000): string {
  const f = path.join(gameDir(instanceId), 'logs', 'latest.log');
  if (!fs.existsSync(f)) return '';
  const st = fs.statSync(f); const fd = fs.openSync(f, 'r');
  try { const len = Math.min(bytes, st.size); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, st.size - len); return buf.toString('utf8'); } finally { fs.closeSync(fd); }
}

export interface Metrics { ts: number; fps: number; avgFps: number; low1Fps: number; avgFrameMs: number; p99FrameMs: number; cpuPercent: number; heapUsedMb: number; heapMaxMb: number; gcPercent: number }
export function readMetrics(instanceId: string): (Metrics & { ageMin: number }) | null {
  try {
    const f = path.join(gameDir(instanceId), 'nova-metrics.json');
    if (!fs.existsSync(f)) return null;
    const m = JSON.parse(fs.readFileSync(f, 'utf8')) as Metrics;
    if (![m.ts, m.avgFps, m.cpuPercent, m.heapUsedMb, m.heapMaxMb].every((n) => typeof n === 'number' && isFinite(n))) return null;
    return { ...m, ageMin: Math.round((Date.now() - m.ts) / 60000) };
  } catch { return null; }
}

export async function analyze(instanceId: string) {
  const inst = getInstance(instanceId);
  const hw = await getHardware();
  const tier = tierOf(hw);
  const findings: Finding[] = [];
  const add = (severity: Finding['severity'], title: string, detail: string, evidence: Finding['evidence']) => findings.push({ severity, title, detail, evidence });

  let needMajor = 21;
  try { needMajor = (await getVersionJson(inst.mc_version)).javaVersion?.majorVersion ?? 21; } catch { /* offline: keep default */ }
  const java = await findJavaFor(needMajor, inst.java_path ?? undefined);
  if (!java) add('issue', `Java ${needMajor} not found`, `Minecraft ${inst.mc_version} needs Java ${needMajor}. Install it from Settings > Java.`, 'config');

  const ram = inst.ram_mb ?? recommendRamMb(hw.totalRamMb);
  if (ram > hw.totalRamMb * 0.7) add('warn', 'Memory allocation is high for this PC', `${ram} MB is over 70% of your ${hw.totalRamMb} MB. Windows and other programs may start swapping, which can cause stutter.`, 'hardware');
  else if (ram < 2048) add('warn', 'Memory allocation is low', `${ram} MB may be too little for Minecraft ${inst.mc_version}. Around ${recommendRamMb(hw.totalRamMb)} MB is recommended here.`, 'config');
  else if (ram > 12288) add('info', 'Very large heap', 'More than 12 GB rarely helps Minecraft and can make garbage-collection pauses longer.', 'config');

  const jvm = `${inst.jvm_args ?? ''}`;
  const bad = OUTDATED_FLAGS.filter((f) => jvm.includes(f));
  if (bad.length) add('issue', 'Outdated JVM flags', `Removed or ineffective on modern Java: ${bad.join(', ')}. Java may refuse to start with them.`, 'config');

  const opts = parseOptions(readOptions(instanceId));
  const rd = Number(opts.get('renderDistance') ?? 12);
  const rec = PROFILES[2].renderDistance[tier];
  if (rd > rec + 6) add('warn', 'Render distance may be high for this hardware', `It is ${rd} chunks. Hardware in your tier usually handles around ${rec} to ${rec + 4}. Lowering it is the quickest way to gain FPS if you are limited by CPU or chunk loading.`, 'config');
  if (opts.get('graphicsMode') === '2') add('warn', 'Fabulous graphics is enabled', 'This mode can cost a lot of GPU time. Fast or Fancy is cheaper.', 'config');
  if (opts.get('enableVsync') === 'true') add('info', 'VSync is on', 'FPS is capped to your monitor refresh rate and input can feel slightly delayed. Fine for casual play, not ideal for PvP.', 'config');
  if (Number(opts.get('entityDistanceScaling') ?? 1) > 1.5) add('warn', 'Entity distance is high', 'Rendering far-away entities can lower FPS in busy areas.', 'config');

  if (inst.loader === 'fabric') {
    const local = listLocalMods(instanceId);
    const ids = new Set(local.filter((m) => m.enabled).map((m) => m.id));
    if (!ids.has('sodium')) add('info', 'No Sodium installed', 'Sodium replaces the game renderer and is usually the biggest single FPS gain on Fabric.', 'config');
    if (!ids.has('lithium')) add('info', 'No Lithium installed', 'Lithium optimizes game logic. It mostly helps CPU-bound situations.', 'config');
    for (const m of local) for (const issue of m.issues) add('warn', `${m.name}: ${issue}`, 'Detected from the mod file metadata.', 'config');
  }

  const mx = readMetrics(instanceId);
  if (mx && mx.ageMin < 24 * 60) {
    const when = mx.ageMin < 2 ? 'just now' : `${mx.ageMin} min ago`;
    const tag = `Measured by the HUD mod (${when}).`;
    if (mx.avgFps < 60 && mx.cpuPercent >= 85) add('warn', `Low FPS with a busy CPU (${mx.avgFps} FPS, CPU ${mx.cpuPercent}%)`, `${tag} The processor was close to its limit while FPS was low, so this session looks CPU-limited. Lower simulation and render distance, and use the Maximum FPS or Potato profile. CPU is system-wide, so other programs count too.`, 'measured');
    else if (mx.avgFps < 60 && mx.cpuPercent < 60) add('warn', `Low FPS without a busy CPU (${mx.avgFps} FPS, CPU ${mx.cpuPercent}%)`, `${tag} The CPU had headroom, so the limit may be the GPU, VSync or a frame cap. Lower shaders, graphics mode and render distance. This is a possible cause, not a confirmed one.`, 'measured');
    if (mx.gcPercent >= 5) add('warn', `Garbage collection used ${mx.gcPercent.toFixed(1)}% of the time`, `${tag} A lot of time spent cleaning memory causes stutter. Try a different RAM amount (too small or too large can both do this) and fewer memory-heavy mods.`, 'measured');
    if (mx.heapMaxMb > 0 && mx.heapUsedMb / mx.heapMaxMb > 0.9) add('warn', `Memory nearly full (${mx.heapUsedMb} of ${mx.heapMaxMb} MB)`, `${tag} Minecraft was close to its allocated memory. Raise the RAM allocation if your PC has room.`, 'measured');
    if (mx.avgFps > 0 && mx.low1Fps > 0 && mx.low1Fps < mx.avgFps * 0.4) add('warn', `Uneven frame times (average ${mx.avgFps} FPS, worst 1% at ${mx.low1Fps} FPS)`, `${tag} Big dips like this feel like stutter. Common causes are chunk loading, garbage collection and background programs.`, 'measured');
    if (!findings.some((f) => f.evidence === 'measured')) add('info', `Measured performance looks healthy (${mx.avgFps} FPS average, worst 1% at ${mx.low1Fps})`, tag, 'measured');
  } else {
    add('info', 'No measured performance data yet', 'Install the PvP HUD mod and play for a minute. NOVA then uses real FPS, frame-time, CPU and memory numbers instead of guessing.', 'measured');
  }

  const log = readLogTail(instanceId);
  if (log) {
    const cant = (log.match(/Can't keep up!/g) ?? []).length;
    if (cant) add('warn', `The game logged "Can't keep up" ${cant} time(s)`, 'The game loop fell behind, which points to CPU load in the logged session. Lower simulation distance or close background programs.', 'log');
    if (/OutOfMemoryError/.test(log)) add('issue', 'Out-of-memory error in the last log', 'Minecraft ran out of heap memory. Raise RAM, or remove memory-hungry mods or shaders.', 'log');
    if (/GC overhead limit/.test(log)) add('issue', 'Garbage-collection overhead error in the last log', 'The JVM spent most of its time collecting garbage. This usually means the heap is too small.', 'log');
  } else add('info', 'No game log yet', 'Launch the game once so NOVA can look for evidence in the log. Without it, findings come from settings only.', 'log');

  if (isIntegrated(hw)) add('info', 'Integrated graphics detected', 'On integrated GPUs, shaders and high render distances cost the most. The Potato or Maximum FPS profiles fit best.', 'hardware');
  if (hw.totalRamMb < 7000) add('warn', 'Low installed RAM', 'With under 8 GB, keep Minecraft near 2 to 3 GB and avoid shaders.', 'hardware');

  return { hardware: { ...hw, tier, recommendedRamMb: recommendRamMb(hw.totalRamMb) }, findings, note: 'Findings marked "measured" come from real numbers recorded by the HUD mod. The rest are possible causes read from settings, mod files and logs, not confirmed.' };
}

export function crashSummary(instanceId: string) {
  const dir = path.join(gameDir(instanceId), 'crash-reports');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t) : [];
  const text = files[0] ? fs.readFileSync(path.join(dir, files[0].f), 'utf8') : readLogTail(instanceId, 400_000);
  if (!text) return null;
  const desc = /Description: (.+)/.exec(text)?.[1] ?? null;
  const cause = [...text.matchAll(/Caused by: (.+)/g)].map((m) => m[1]).slice(-1)[0] ?? /^(?:java|net|org)\S*(?:Exception|Error).*/m.exec(text)?.[0] ?? null;
  const suspects = listLocalMods(instanceId).filter((m) => m.id.length > 2 && !['minecraft', 'fabricloader', 'java'].includes(m.id) && new RegExp(`\\b${m.id.replace(/[^a-z0-9_]/gi, '.')}\\b`, 'i').test(text)).map((m) => m.name);
  return { source: files[0]?.f ?? 'latest.log', description: desc, cause, suspects };
}
