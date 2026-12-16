import path from 'path';
import { librariesDir } from '../paths';

export interface LibFile { key: string; relPath: string; url: string; sha1?: string; extract: boolean; excludes: string[] }

const ARCH = process.arch === 'arm64' ? 'arm64' : process.arch === 'ia32' ? 'x86' : null;

export function rulesAllow(rules: any[] | undefined, features: Record<string, boolean> = {}): boolean {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const r of rules) {
    let match = true;
    if (r.os) {
      if (r.os.name && r.os.name !== 'windows') match = false;
      if (r.os.arch && r.os.arch !== ARCH) match = false;
    }
    if (r.features) {
      for (const [k, v] of Object.entries(r.features)) if ((features[k] ?? false) !== v) match = false;
    }
    if (match) allowed = r.action === 'allow';
  }
  return allowed;
}

function mavenPath(name: string): string {
  const [group, artifact, version, classifier] = name.split(':');
  const file = `${artifact}-${version}${classifier ? '-' + classifier : ''}.jar`;
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

export function collectLibraries(version: any): LibFile[] {
  const out: LibFile[] = [];
  const seen = new Set<string>();
  for (const lib of version.libraries as any[]) {
    if (!rulesAllow(lib.rules)) continue;
    const [g, a, , cls] = String(lib.name).split(':');
    const key = `${g}:${a}:${cls ?? ''}`;
    if (seen.has(key)) continue; // earlier entries (loader) win over vanilla
    seen.add(key);

    const nativeClass = lib.natives?.windows?.replace('${arch}', '64');
    if (nativeClass && lib.downloads?.classifiers?.[nativeClass]) {
      const f = lib.downloads.classifiers[nativeClass];
      out.push({ key: key + ':native', relPath: f.path, url: f.url, sha1: f.sha1, extract: true, excludes: lib.extract?.exclude ?? [] });
      if (!lib.downloads.artifact) continue;
    }
    if (lib.downloads?.artifact) {
      const f = lib.downloads.artifact;
      out.push({ key, relPath: f.path, url: f.url, sha1: f.sha1, extract: false, excludes: [] });
    } else if (lib.url) {
      const rel = mavenPath(lib.name);
      out.push({ key, relPath: rel, url: lib.url.replace(/\/?$/, '/') + rel, sha1: lib.sha1, extract: false, excludes: [] });
    }
  }
  return out;
}

export const libAbsPath = (l: LibFile) => path.join(librariesDir(), ...l.relPath.split('/'));
