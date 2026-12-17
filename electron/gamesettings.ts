import { readOptions, parseOptions, setOptionKeys, writeOptions } from './perf';
import { isRunning } from './minecraft/launch';

type Spec = { key: string; label: string; type: 'number' | 'bool' | 'enum' | 'fov' | 'clouds'; min?: number; max?: number; step?: number; options?: [string, string][]; def: string };
const SPEC: Spec[] = [
  { key: 'fov', label: 'Field of view', type: 'fov', min: 30, max: 110, step: 1, def: '0' },
  { key: 'renderDistance', label: 'Render distance (chunks)', type: 'number', min: 2, max: 32, step: 1, def: '12' },
  { key: 'simulationDistance', label: 'Simulation distance (chunks)', type: 'number', min: 5, max: 32, step: 1, def: '12' },
  { key: 'maxFps', label: 'Max FPS (260 = unlimited)', type: 'number', min: 10, max: 260, step: 10, def: '120' },
  { key: 'enableVsync', label: 'VSync', type: 'bool', def: 'true' },
  { key: 'graphicsMode', label: 'Graphics', type: 'enum', options: [['0', 'Fast'], ['1', 'Fancy'], ['2', 'Fabulous']], def: '1' },
  { key: 'particles', label: 'Particles', type: 'enum', options: [['0', 'All'], ['1', 'Decreased'], ['2', 'Minimal']], def: '0' },
  { key: 'renderClouds', label: 'Clouds', type: 'clouds', options: [['true', 'Fancy'], ['fast', 'Fast'], ['false', 'Off']], def: 'true' },
  { key: 'guiScale', label: 'GUI scale (0 = auto)', type: 'number', min: 0, max: 6, step: 1, def: '0' },
  { key: 'gamma', label: 'Brightness', type: 'number', min: 0, max: 1, step: 0.05, def: '0.5' },
  { key: 'mouseSensitivity', label: 'Mouse sensitivity', type: 'number', min: 0, max: 1, step: 0.01, def: '0.5' },
  { key: 'soundCategory_master', label: 'Master volume', type: 'number', min: 0, max: 1, step: 0.05, def: '1.0' },
  { key: 'entityShadows', label: 'Entity shadows', type: 'bool', def: 'true' },
  { key: 'bobView', label: 'View bobbing', type: 'bool', def: 'true' },
  { key: 'biomeBlendRadius', label: 'Biome blend (0 to 7)', type: 'number', min: 0, max: 7, step: 1, def: '2' },
  { key: 'mipmapLevels', label: 'Mipmap levels', type: 'number', min: 0, max: 4, step: 1, def: '4' },
  { key: 'toggleSprint', label: 'Toggle sprint', type: 'bool', def: 'false' },
  { key: 'toggleCrouch', label: 'Toggle sneak', type: 'bool', def: 'false' },
  { key: 'fullscreen', label: 'Fullscreen', type: 'bool', def: 'false' }
];

export function getGameSettings(instanceId: string) {
  const cur = parseOptions(readOptions(instanceId));
  return SPEC.map((s) => {
    const raw = cur.get(s.key) ?? s.def;
    let value: string | number | boolean = raw;
    if (s.type === 'bool') value = raw === 'true';
    else if (s.type === 'fov') value = Math.round(70 + Number(raw) * 40);
    else if (s.type === 'number') value = Number(raw);
    else if (s.type === 'clouds') value = raw.replace(/"/g, '');
    return { key: s.key, label: s.label, type: s.type === 'clouds' ? 'enum' : s.type === 'fov' ? 'number' : s.type, min: s.min, max: s.max, step: s.step, options: s.options, value, isSet: cur.has(s.key) };
  });
}

export function setGameSettings(instanceId: string, values: Record<string, string | number | boolean>) {
  if (isRunning(instanceId)) throw new Error('Close Minecraft first. The game rewrites its settings file when it exits.');
  const changes: Record<string, string> = {};
  for (const s of SPEC) {
    if (!(s.key in values)) continue;
    const v = values[s.key];
    if (s.type === 'bool') changes[s.key] = String(v === true || v === 'true');
    else if (s.type === 'enum') { if (!s.options!.some((o) => o[0] === String(v))) throw new Error(`Invalid value for ${s.label}.`); changes[s.key] = String(v); }
    else if (s.type === 'clouds') { if (!s.options!.some((o) => o[0] === String(v))) throw new Error(`Invalid value for ${s.label}.`); changes[s.key] = `"${v}"`; }
    else {
      const n = Number(v); if (!isFinite(n)) throw new Error(`Invalid number for ${s.label}.`);
      const c = Math.min(s.max!, Math.max(s.min!, n));
      changes[s.key] = s.type === 'fov' ? String(((c - 70) / 40).toFixed(4)).replace(/\.?0+$/, '') || '0' : s.step && s.step < 1 ? String(Math.round(c * 100) / 100) : String(Math.round(c));
    }
  }
  if (Object.keys(changes).length) writeOptions(instanceId, setOptionKeys(readOptions(instanceId), changes));
}
