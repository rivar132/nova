import fs from 'fs';
import path from 'path';
import { dataRoot, sharedDir, versionsDir, librariesDir, assetsDir, runtimesDir, cacheDir, instanceRoot, gameDir } from './paths';
import { listInstances } from './instances';

async function size(p: string): Promise<number> {
  let total = 0;
  const stack = [p];
  while (stack.length) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const f = path.join(cur, e.name);
      if (e.isDirectory()) stack.push(f);
      else { try { total += (await fs.promises.stat(f)).size; } catch { /* skip */ } }
    }
  }
  return total;
}
export async function usage() {
  const inst = [];
  for (const i of listInstances()) {
    const g = gameDir(i.id);
    inst.push({ id: i.id, name: i.name, mods: await size(path.join(g, 'mods')), saves: await size(path.join(g, 'saves')), screenshots: await size(path.join(g, 'screenshots')),
      packs: (await size(path.join(g, 'resourcepacks'))) + (await size(path.join(g, 'shaderpacks'))), total: await size(instanceRoot(i.id)), backups: await size(path.join(dataRoot(), 'backups', i.id)) });
  }
  return {
    versions: await size(versionsDir()), libraries: await size(librariesDir()), assets: await size(assetsDir()), java: await size(runtimesDir()), cache: await size(cacheDir()),
    shared: await size(sharedDir()), instances: inst
  };
}
