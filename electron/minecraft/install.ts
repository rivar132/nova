import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { versionsDir, assetsDir, sharedDir, ensureDir, instanceRoot, gameDir } from '../paths';
import { downloadFile, fetchJson, pool } from '../download';
import { resolveVersion } from './versions';
import { collectLibraries, libAbsPath } from './libraries';

export type Progress = (stage: string, done: number, total: number) => void;

export const nativesDir = (instanceId: string) => path.join(instanceRoot(instanceId), 'natives');

export async function installInstance(
  inst: { id: string; mc_version: string; loader: string; loader_version: string | null },
  onProgress: Progress, signal: AbortSignal
): Promise<void> {
  ensureDir(gameDir(inst.id));
  onProgress('Reading version metadata', 0, 1);
  const v = await resolveVersion(inst.mc_version, inst.loader, inst.loader_version, signal);

  // Client jar
  const jarPath = path.join(versionsDir(), v.jarId, `${v.jarId}.jar`);
  const client = v.downloads?.client;
  if (!client) throw new Error('This version has no client download.');
  onProgress('Downloading Minecraft', 0, 1);
  await downloadFile(client.url, jarPath, { sha1: client.sha1, signal });

  // Libraries
  const libs = collectLibraries(v);
  let done = 0;
  await pool(libs, 8, async (l) => {
    await downloadFile(l.url, libAbsPath(l), { sha1: l.sha1, signal });
    onProgress('Downloading libraries', ++done, libs.length);
  });

  // Natives (legacy versions only; modern LWJGL natives ride the classpath)
  const nd = nativesDir(inst.id);
  fs.rmSync(nd, { recursive: true, force: true });
  ensureDir(nd);
  for (const l of libs.filter((x) => x.extract)) {
    const zip = new AdmZip(libAbsPath(l));
    for (const e of zip.getEntries()) {
      if (e.isDirectory || l.excludes.some((ex) => e.entryName.startsWith(ex))) continue;
      const target = path.join(nd, path.basename(e.entryName));
      if (!target.startsWith(nd)) continue;
      fs.writeFileSync(target, e.getData());
    }
  }

  // Assets
  const idx = v.assetIndex;
  const indexFile = path.join(assetsDir(), 'indexes', `${idx.id}.json`);
  await downloadFile(idx.url, indexFile, { sha1: idx.sha1, signal });
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  const objects = Object.values(index.objects) as { hash: string }[];
  const unique = [...new Map(objects.map((o) => [o.hash, o])).values()];
  done = 0;
  await pool(unique, 24, async (o) => {
    const p = o.hash.slice(0, 2);
    await downloadFile(`https://resources.download.minecraft.net/${p}/${o.hash}`, path.join(assetsDir(), 'objects', p, o.hash), { sha1: o.hash, signal });
    if (++done % 25 === 0 || done === unique.length) onProgress('Downloading assets', done, unique.length);
  });
  onProgress('Done', 1, 1);
}
