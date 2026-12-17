import fs from 'fs';
import path from 'path';
import extract from 'extract-zip';
import { createInstance, deleteInstance, Instance } from './instances';
import { gameDir, cacheDir, ensureDir, isInside } from './paths';
import { downloadFile, pool } from './download';
import { getFabricLoaders } from './minecraft/versions';

const HOSTS = new Set(['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com']);
const BLOCKED = /\.(exe|bat|cmd|ps1|sh|msi|scr|vbs|com|lnk|js|jse|wsf)$/i;

function safeDest(root: string, rel: string): string | null {
  const clean = rel.replace(/\\/g, '/');
  if (!clean || path.isAbsolute(clean) || clean.split('/').some((p) => p === '..' || p === '') || BLOCKED.test(clean)) return null;
  const dest = path.join(root, ...clean.split('/'));
  return isInside(root, dest) ? dest : null;
}
function copyTree(from: string, to: string, root: string) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, e.name); const dst = path.join(to, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { copyTree(src, dst, root); continue; }
    if (BLOCKED.test(e.name) || !isInside(root, dst)) continue;
    ensureDir(path.dirname(dst)); fs.copyFileSync(src, dst);
  }
}

export async function importMrpack(file: string, onProgress: (stage: string, done: number, total: number) => void, signal?: AbortSignal): Promise<Instance> {
  const tmp = path.join(ensureDir(cacheDir()), `mrpack-${Date.now()}`);
  ensureDir(tmp);
  let created: Instance | null = null;
  try {
    onProgress('Reading modpack', 0, 1);
    await extract(file, { dir: tmp }); // rejects entries that would escape the folder
    const idxFile = path.join(tmp, 'modrinth.index.json');
    if (!fs.existsSync(idxFile)) throw new Error('This is not a Modrinth modpack (.mrpack): modrinth.index.json is missing.');
    const idx = JSON.parse(fs.readFileSync(idxFile, 'utf8'));
    if (idx.game !== 'minecraft' || idx.formatVersion !== 1) throw new Error('Unsupported modpack format.');
    const deps = idx.dependencies ?? {};
    const mc = String(deps.minecraft ?? '');
    if (!/^[\w.\-]{1,40}$/.test(mc)) throw new Error('The modpack does not name a valid Minecraft version.');
    if (!deps['fabric-loader'] && (deps.forge || deps.neoforge || deps['quilt-loader'])) throw new Error('This pack needs Forge, NeoForge or Quilt. NOVA currently supports Fabric and vanilla packs.');
    const loader = deps['fabric-loader'] ? 'fabric' : 'vanilla';
    let lv: string | undefined;
    if (loader === 'fabric') {
      const list = await getFabricLoaders(mc);
      lv = list.find((l) => l.version === deps['fabric-loader'])?.version ?? list.find((l) => l.stable)?.version ?? list[0]?.version;
      if (!lv) throw new Error(`Fabric does not support Minecraft ${mc} yet.`);
    }
    created = createInstance({ name: String(idx.name ?? 'Modpack').slice(0, 60), mcVersion: mc, loader, loaderVersion: lv });
    const root = gameDir(created.id);
    const files = (idx.files as any[]).filter((f) => f.env?.client !== 'unsupported');
    let done = 0; const skipped: string[] = [];
    await pool(files, 6, async (f) => {
      const dest = safeDest(root, String(f.path ?? ''));
      if (!dest) { skipped.push(String(f.path)); return; }
      const urls: string[] = (f.downloads ?? []).filter((u: string) => { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.has(x.hostname); } catch { return false; } });
      if (!urls.length) { skipped.push(String(f.path)); return; }
      let lastErr: unknown;
      for (const u of urls) { try { await downloadFile(u, dest, { sha1: f.hashes?.sha1, signal }); lastErr = null; break; } catch (e) { lastErr = e; } }
      if (lastErr) throw lastErr;
      onProgress('Downloading modpack files', ++done, files.length);
    });
    for (const o of ['overrides', 'client-overrides']) if (fs.existsSync(path.join(tmp, o))) copyTree(path.join(tmp, o), root, root);
    onProgress('Done', 1, 1);
    return created;
  } catch (e) {
    if (created) { try { deleteInstance(created.id); } catch { /* ignore */ } }
    throw e;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
