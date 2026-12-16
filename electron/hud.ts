import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import { gameDir, ensureDir } from './paths';
import { getInstance } from './instances';
import { listLocalMods, planInstall, installPlan } from './modrinth';

export const ELEMENT_IDS = ['fps', 'avgfps', 'frametime', 'ping', 'memory', 'cpu', 'cps', 'keystrokes', 'sprint', 'sneak', 'armor', 'weapon', 'potions',
  'coords', 'direction', 'biome', 'dimension', 'time', 'speed', 'health', 'hunger', 'cooldown', 'target'] as const;
export type ElementId = (typeof ELEMENT_IDS)[number];

export interface ElementStyle {
  enabled: boolean; x: number; y: number; scale: number; color: string; bg: boolean; bgColor: string; bgOpacity: number;
  border: boolean; borderColor: string; shadow: boolean; padding: number;
}
export interface Crosshair { enabled: boolean; style: 'cross' | 'dot' | 'plus'; size: number; gap: number; thickness: number; color: string; outline: boolean }
export interface HudConfig {
  version: 1; theme: string; editorKey: number; lineSpacing: number;
  elements: Record<string, ElementStyle>; crosshair: Crosshair;
}

const BASE: ElementStyle = { enabled: false, x: 0.01, y: 0.02, scale: 1, color: '#FFFFFF', bg: true, bgColor: '#000000', bgOpacity: 0.4, border: false, borderColor: '#8B5CF6', shadow: true, padding: 3 };

type Place = [ElementId, number, number];
interface ThemeDef { id: string; name: string; style: Partial<ElementStyle>; place: Place[]; scale?: number; crosshair?: Partial<Crosshair> }

const TL = (n: number): [number, number] => [0.008, 0.015 + n * 0.042];
const TR = (n: number): [number, number] => [0.9, 0.015 + n * 0.042];
const P = (id: ElementId, pos: [number, number]): Place => [id, pos[0], pos[1]];
const SLOTS = {
  keys: [0.008, 0.62] as [number, number], armor: [0.925, 0.4] as [number, number], potions: [0.008, 0.36] as [number, number],
  cooldown: [0.475, 0.54] as [number, number], health: [0.008, 0.93] as [number, number], target: [0.43, 0.08] as [number, number]
};

export const THEMES: ThemeDef[] = [
  { id: 'lunar-pvp', name: 'Lunar PvP', style: { bgOpacity: 0.35 }, place: [P('fps', TL(0)), P('cps', TL(1)), P('ping', TL(2)), P('coords', TL(3)), P('keystrokes', SLOTS.keys), P('armor', SLOTS.armor), P('potions', SLOTS.potions)] },
  { id: 'minimal-competitive', name: 'Minimal Competitive', style: { bg: false, shadow: true }, place: [P('fps', TL(0)), P('cps', TL(1)), P('ping', TL(2))] },
  { id: 'clean-vanilla', name: 'Clean Vanilla', style: { bg: false, shadow: true }, place: [P('fps', TL(0)), P('coords', TL(1)), P('direction', TL(2)), P('biome', TL(3))] },
  { id: 'modern-purple', name: 'Modern Purple', style: { bgColor: '#14131A', bgOpacity: 0.65, border: true, borderColor: '#8B5CF6', color: '#ECE9FF' },
    place: [P('fps', TL(0)), P('ping', TL(1)), P('cps', TL(2)), P('keystrokes', SLOTS.keys), P('armor', SLOTS.armor), P('potions', SLOTS.potions), P('health', SLOTS.health)], crosshair: { enabled: true, color: '#C4B5FD' } },
  { id: 'dark-competitive', name: 'Dark Competitive', style: { bgColor: '#000000', bgOpacity: 0.75, border: true, borderColor: '#333333', color: '#E6E6E6' },
    place: [P('fps', TL(0)), P('avgfps', TL(1)), P('frametime', TL(2)), P('ping', TL(3)), P('cps', TR(0)), P('keystrokes', SLOTS.keys), P('armor', SLOTS.armor), P('potions', SLOTS.potions), P('cooldown', SLOTS.cooldown), P('target', SLOTS.target)] },
  { id: 'classic-keystrokes', name: 'Classic Keystrokes', style: { bgOpacity: 0.5 }, scale: 1.2, place: [P('keystrokes', [0.008, 0.55]), P('cps', [0.008, 0.48])] },
  { id: 'fps-focus', name: 'FPS Focus', style: { bgOpacity: 0.4 }, place: [P('fps', TL(0)), P('avgfps', TL(1)), P('frametime', TL(2)), P('memory', TL(3)), P('cpu', TL(4))] },
  { id: 'full-combat', name: 'Full Combat HUD', style: { bgOpacity: 0.4, border: true, borderColor: '#4F7CFF' },
    place: [P('fps', TL(0)), P('ping', TL(1)), P('cps', TL(2)), P('coords', TL(3)), P('sprint', TR(0)), P('sneak', TR(1)), P('weapon', TR(2)), P('keystrokes', SLOTS.keys), P('armor', SLOTS.armor), P('potions', SLOTS.potions), P('health', SLOTS.health), P('hunger', [0.1, 0.93]), P('cooldown', SLOTS.cooldown), P('target', SLOTS.target)], crosshair: { enabled: true } }
];

export function buildTheme(id: string): HudConfig {
  const t = THEMES.find((x) => x.id === id) ?? THEMES[3];
  const elements: Record<string, ElementStyle> = {};
  for (const e of ELEMENT_IDS) elements[e] = { ...BASE };
  for (const [eid, x, y] of t.place) elements[eid] = { ...BASE, ...t.style, enabled: true, x, y, scale: t.scale ?? 1 };
  return {
    version: 1, theme: t.id, editorKey: 344, lineSpacing: 1, elements,
    crosshair: { enabled: false, style: 'plus', size: 5, gap: 3, thickness: 1, color: '#FFFFFF', outline: true, ...t.crosshair }
  };
}

// ---------- validation (also used for imported files) ----------
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const col = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

export function sanitizeHud(raw: any): HudConfig {
  const base = buildTheme(typeof raw?.theme === 'string' ? raw.theme : 'modern-purple');
  if (!raw || typeof raw !== 'object') return base;
  const out: HudConfig = {
    version: 1, theme: typeof raw.theme === 'string' ? raw.theme.slice(0, 40) : 'custom',
    editorKey: Math.round(num(raw.editorKey, 32, 348, 344)), lineSpacing: num(raw.lineSpacing, 0, 8, 1), elements: {}, crosshair: base.crosshair
  };
  for (const id of ELEMENT_IDS) {
    const e = raw.elements?.[id] ?? {}; const d = base.elements[id];
    out.elements[id] = {
      enabled: bool(e.enabled, d.enabled), x: num(e.x, 0, 1, d.x), y: num(e.y, 0, 1, d.y), scale: num(e.scale, 0.5, 4, d.scale),
      color: col(e.color, d.color), bg: bool(e.bg, d.bg), bgColor: col(e.bgColor, d.bgColor), bgOpacity: num(e.bgOpacity, 0, 1, d.bgOpacity),
      border: bool(e.border, d.border), borderColor: col(e.borderColor, d.borderColor), shadow: bool(e.shadow, d.shadow), padding: Math.round(num(e.padding, 0, 12, d.padding))
    };
  }
  const c = raw.crosshair ?? {}; const dc = base.crosshair;
  out.crosshair = {
    enabled: bool(c.enabled, dc.enabled), style: ['cross', 'dot', 'plus'].includes(c.style) ? c.style : dc.style, size: Math.round(num(c.size, 1, 30, dc.size)),
    gap: Math.round(num(c.gap, 0, 20, dc.gap)), thickness: Math.round(num(c.thickness, 1, 6, dc.thickness)), color: col(c.color, dc.color), outline: bool(c.outline, dc.outline)
  };
  return out;
}

// ---------- per-instance config file ----------
export const hudPath = (id: string) => path.join(gameDir(id), 'config', 'nova-hud.json');
export function readHudRaw(id: string): string | null { return fs.existsSync(hudPath(id)) ? fs.readFileSync(hudPath(id), 'utf8') : null; }
export function readHud(id: string): HudConfig {
  const raw = readHudRaw(id);
  try { return raw ? sanitizeHud(JSON.parse(raw)) : buildTheme('modern-purple'); } catch { return buildTheme('modern-purple'); }
}
export function writeHud(id: string, cfg: unknown): HudConfig {
  const clean = sanitizeHud(cfg);
  const p = hudPath(id);
  ensureDir(path.dirname(p));
  fs.writeFileSync(p + '.part', JSON.stringify(clean, null, 2)); fs.renameSync(p + '.part', p);
  return clean;
}
export function restoreHudRaw(id: string, raw: string | null) {
  if (raw === null) fs.rmSync(hudPath(id), { force: true });
  else { ensureDir(path.dirname(hudPath(id))); fs.writeFileSync(hudPath(id) + '.part', raw); fs.renameSync(hudPath(id) + '.part', hudPath(id)); }
}

// ---------- companion mod ----------
function bundledDir() { return app.isPackaged ? path.join(process.resourcesPath, 'mod') : path.join(app.getAppPath(), 'resources', 'mod'); }
const JAR_RE = /^nova-hud-([\w.+-]+)\.jar$/i;
export function bundledMod(): { file: string; version: string } | null {
  const d = bundledDir();
  if (!fs.existsSync(d)) return null;
  const f = fs.readdirSync(d).find((n) => JAR_RE.test(n) && !/sources|dev/i.test(n));
  return f ? { file: path.join(d, f), version: JAR_RE.exec(f)![1] } : null;
}
export function installedMod(instanceId: string): { filename: string; version: string; enabled: boolean } | null {
  const dir = path.join(gameDir(instanceId), 'mods');
  if (!fs.existsSync(dir)) return null;
  for (const f of fs.readdirSync(dir)) {
    const base = f.replace(/\.disabled$/i, '');
    const m = JAR_RE.exec(base);
    if (m) return { filename: f, version: m[1], enabled: !f.endsWith('.disabled') };
  }
  return null;
}
export function modStatus(instanceId: string) {
  const b = bundledMod(); const i = installedMod(instanceId);
  const inst = getInstance(instanceId);
  return {
    fabric: inst.loader === 'fabric', bundled: b?.version ?? null, installed: i, upToDate: !!(b && i && i.version === b.version),
    fabricApi: listLocalMods(instanceId).some((m) => m.enabled && m.id === 'fabric-api')
  };
}

export async function installHudMod(instanceId: string): Promise<{ version: string; addedFiles: string[] }> {
  const inst = getInstance(instanceId);
  if (inst.loader !== 'fabric') throw new Error('The HUD mod needs a Fabric instance.');
  const b = bundledMod();
  if (!b) throw new Error('This NOVA build does not contain the HUD mod. Build it with the GitHub workflow (see README, "Building the HUD mod").');
  const added: string[] = [];
  if (!listLocalMods(instanceId).some((m) => m.enabled && m.id === 'fabric-api')) {
    const plan = await planInstall(instanceId, 'P7dR8mSH'); // Fabric API
    added.push(...(await installPlan(instanceId, plan)).map((f) => path.basename(f)));
  }
  const dir = ensureDir(path.join(gameDir(instanceId), 'mods'));
  for (const f of fs.readdirSync(dir)) if (JAR_RE.test(f.replace(/\.disabled$/i, ''))) fs.rmSync(path.join(dir, f), { force: true });
  const dest = path.join(dir, path.basename(b.file));
  fs.copyFileSync(b.file, dest + '.part'); fs.renameSync(dest + '.part', dest);
  added.push(path.basename(dest));
  if (!fs.existsSync(hudPath(instanceId))) writeHud(instanceId, buildTheme('modern-purple'));
  return { version: b.version, addedFiles: added };
}
