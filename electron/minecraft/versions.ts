import fs from 'fs';
import path from 'path';
import { versionsDir, ensureDir } from '../paths';
import { fetchJson, downloadFile } from '../download';

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

export interface ManifestVersion { id: string; type: string; url: string; sha1: string; releaseTime: string }

export async function getManifest(): Promise<{ versions: ManifestVersion[] }> {
  return fetchJson(MANIFEST);
}

export async function getVersionJson(id: string, signal?: AbortSignal): Promise<any> {
  const file = path.join(versionsDir(), id, `${id}.json`);
  if (!fs.existsSync(file)) {
    const m = await getManifest();
    const v = m.versions.find((x) => x.id === id);
    if (!v) throw new Error(`Minecraft version ${id} was not found in Mojang's version list.`);
    await downloadFile(v.url, file, { sha1: v.sha1, signal });
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export async function getFabricLoaders(mc: string): Promise<{ version: string; stable: boolean }[]> {
  const res = await fetchJson<any[]>(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}`);
  return res.map((r) => ({ version: r.loader.version, stable: !!r.loader.stable }));
}

export function fabricProfileId(mc: string, loader: string) { return `fabric-loader-${loader}-${mc}`; }

export async function getFabricProfile(mc: string, loader: string): Promise<any> {
  const id = fabricProfileId(mc, loader);
  const file = path.join(versionsDir(), id, `${id}.json`);
  if (!fs.existsSync(file)) {
    const json = await fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(loader)}/profile/json`);
    ensureDir(path.dirname(file));
    fs.writeFileSync(file + '.part', JSON.stringify(json));
    fs.renameSync(file + '.part', file);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Resolves inheritsFrom and merges into a single launchable version description. */
export async function resolveVersion(mc: string, loader: string, loaderVersion?: string | null, signal?: AbortSignal): Promise<any> {
  const parent = await getVersionJson(mc, signal);
  if (loader !== 'fabric') return { ...parent, jarId: parent.id };
  if (!loaderVersion) throw new Error('No Fabric Loader version selected for this instance.');
  const child = await getFabricProfile(mc, loaderVersion);
  const args = (k: 'game' | 'jvm') => [...(parent.arguments?.[k] ?? []), ...(child.arguments?.[k] ?? [])];
  return {
    ...parent, ...child,
    libraries: [...child.libraries, ...parent.libraries],
    arguments: { game: args('game'), jvm: args('jvm') },
    mainClass: child.mainClass,
    jarId: parent.id
  };
}
