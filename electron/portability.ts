import fs from 'fs';
import path from 'path';
import archiver from 'archiver';
import extract from 'extract-zip';
import { getInstance, createInstance, updateInstance, Instance } from './instances';
import { gameDir, cacheDir, ensureDir } from './paths';

export async function exportInstance(id: string, dest: string) {
  const inst = getInstance(id);
  const meta = { nova: 'instance', version: 1, name: inst.name, mcVersion: inst.mc_version, loader: inst.loader, loaderVersion: inst.loader_version, ramMb: inst.ram_mb, jvmArgs: inst.jvm_args, notes: inst.notes };
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(dest + '.part'); const zip = archiver('zip', { zlib: { level: 6 } });
    out.on('close', resolve); out.on('error', reject); zip.on('error', reject); zip.pipe(out);
    zip.append(JSON.stringify(meta, null, 2), { name: 'nova-instance.json' });
    zip.glob('**/*', { cwd: gameDir(id), dot: true, ignore: ['logs/**', 'crash-reports/**', '**/*.part'] }, { prefix: 'minecraft' });
    zip.finalize();
  });
  fs.renameSync(dest + '.part', dest);
}

export async function importInstance(file: string): Promise<Instance> {
  const tmp = path.join(ensureDir(cacheDir()), `inst-${Date.now()}`);
  ensureDir(tmp);
  try {
    await extract(file, { dir: tmp });
    const mf = path.join(tmp, 'nova-instance.json');
    if (!fs.existsSync(mf)) throw new Error('This is not a NOVA instance export (nova-instance.json is missing).');
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    if (m.nova !== 'instance' || !/^[\w.\-]{1,40}$/.test(String(m.mcVersion)) || !['vanilla', 'fabric'].includes(m.loader)) throw new Error('This instance file is not valid.');
    const inst = createInstance({ name: String(m.name ?? 'Imported').slice(0, 60), mcVersion: m.mcVersion, loader: m.loader, loaderVersion: m.loaderVersion ?? undefined });
    const src = path.join(tmp, 'minecraft'); const dst = gameDir(inst.id);
    if (fs.existsSync(src)) for (const e of fs.readdirSync(src)) { fs.rmSync(path.join(dst, e), { recursive: true, force: true }); fs.renameSync(path.join(src, e), path.join(dst, e)); }
    updateInstance(inst.id, { ram_mb: typeof m.ramMb === 'number' ? m.ramMb : null, jvm_args: typeof m.jvmArgs === 'string' && !/[;&|`$<>\n]/.test(m.jvmArgs) ? m.jvmArgs : null, notes: String(m.notes ?? '').slice(0, 2000) });
    return getInstance(inst.id);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
