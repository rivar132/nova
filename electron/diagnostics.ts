import fs from 'fs';
import path from 'path';
import { gameDir, isInside } from './paths';
import { listLocalMods } from './modrinth';
import { getInstance } from './instances';

const crashDir = (id: string) => path.join(gameDir(id), 'crash-reports');
export function listReports(id: string) {
  const out: { name: string; kind: 'crash' | 'log'; mtime: number }[] = [];
  if (fs.existsSync(crashDir(id))) for (const f of fs.readdirSync(crashDir(id))) if (f.endsWith('.txt')) out.push({ name: f, kind: 'crash', mtime: fs.statSync(path.join(crashDir(id), f)).mtimeMs });
  const log = path.join(gameDir(id), 'logs', 'latest.log');
  if (fs.existsSync(log)) out.push({ name: 'latest.log', kind: 'log', mtime: fs.statSync(log).mtimeMs });
  return out.sort((a, b) => b.mtime - a.mtime);
}
function readReport(id: string, name: string): string {
  const full = name === 'latest.log' ? path.join(gameDir(id), 'logs', 'latest.log') : path.join(crashDir(id), path.basename(name));
  if (!isInside(gameDir(id), full) || !fs.existsSync(full)) throw new Error('Report not found.');
  const st = fs.statSync(full); const len = Math.min(st.size, 1_500_000);
  const fd = fs.openSync(full, 'r');
  try { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, name === 'latest.log' ? st.size - len : 0); return b.toString('utf8'); } finally { fs.closeSync(fd); }
}

const RULES: { cat: string; label: string; re: RegExp; steps: string[] }[] = [
  { cat: 'java', label: 'Java version problem', re: /UnsupportedClassVersionError|class file version|Unsupported major\.minor/i,
    steps: ['Install Java 21 from Settings > Java and set it as default.', 'Check the instance has no custom Java path pointing at an older version.'] },
  { cat: 'memory', label: 'Memory problem', re: /OutOfMemoryError|GC overhead limit|Java heap space|Could not reserve enough space/i,
    steps: ['Raise RAM for this instance (Performance page shows a recommended amount).', 'Remove memory-heavy mods or shaders, or lower render distance.', 'If the error says it could not reserve space, lower RAM: your PC may not have that much free.'] },
  { cat: 'dependencies', label: 'Missing or mismatched mod dependencies', re: /Incompatible mods found|requires (any version|version)|which is missing|Missing mandatory|depends on/i,
    steps: ['Open Mods and look for "Missing dependency" warnings.', 'Install the missing mod from Modrinth, choosing the version for your Minecraft version.', 'Update outdated mods, then launch again.'] },
  { cat: 'mod-conflict', label: 'Mod conflict (mixin failure)', re: /Mixin apply failed|InvalidInjectionException|MixinTransformerError|Mixin transformation .* failed|mixin.*failed/i,
    steps: ['Two mods may be changing the same code, or a mod does not match this Minecraft version.', 'Disable recently added mods one at a time to narrow it down.', 'Check each mod page on Modrinth for known incompatibilities.'] },
  { cat: 'graphics', label: 'Graphics or driver problem', re: /GLFW error|pixel format|WGL|Failed to create window|EXCEPTION_ACCESS_VIOLATION|nvoglv|atio6axx|ig9icd|ig\d+icd|OpenGL/i,
    steps: ['Update your graphics driver from NVIDIA, AMD or Intel directly.', 'Try disabling shaders and rendering mods temporarily.', 'On laptops, make sure Java runs on the dedicated GPU in Windows graphics settings.'] }
];

export function diagnose(instanceId: string, name: string) {
  const text = readReport(instanceId, name);
  const lines = text.split(/\r?\n/);
  const inst = getInstance(instanceId);
  const matches = RULES.filter((r) => r.re.test(text));
  const primary = matches[0];
  const idx = primary ? lines.findIndex((l) => primary.re.test(l)) : lines.findIndex((l) => /Exception|Error/.test(l));
  const excerpt = idx >= 0 ? lines.slice(Math.max(0, idx - 4), idx + 28).join('\n') : lines.slice(0, 30).join('\n');
  const desc = /Description: (.+)/.exec(text)?.[1] ?? null;
  const cause = [...text.matchAll(/Caused by: (.+)/g)].map((m) => m[1]).slice(-1)[0] ?? null;
  const requires = [...text.matchAll(/Mod '([^']+)' \(([^)]+)\)[^\n]*?requires[^\n]*/g)].slice(0, 6).map((m) => m[0].slice(0, 220));
  const mods = inst.loader === 'fabric' ? listLocalMods(instanceId) : [];
  const suspects = mods.filter((m) => m.id.length > 2 && !['minecraft', 'java', 'fabricloader', 'fabric-api'].includes(m.id) && new RegExp(`\\b${m.id.replace(/[^a-z0-9_]/gi, '.')}\\b`, 'i').test(text)).map((m) => m.name).slice(0, 6);
  return {
    file: name, category: primary?.cat ?? 'unknown', label: primary?.label ?? 'Cause not identified', description: desc, lastError: cause, requirements: requires,
    suspects, excerpt,
    steps: primary?.steps ?? ['Read the excerpt below and search the exact error text on Modrinth or the mod pages.', 'Try launching with only the HUD and performance mods to see if a different mod is responsible.'],
    caveat: 'These are possible causes read from the report. NOVA cannot confirm a single mod is responsible.'
  };
}
export const rawReport = readReport;
