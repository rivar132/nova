import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { runtimesDir, cacheDir, ensureDir } from './paths';
import { downloadFile } from './download';

export interface JavaInfo { path: string; version: string; major: number; is64: boolean; managed: boolean }

function probe(javaPath: string, managed = false): Promise<JavaInfo | null> {
  return new Promise((resolve) => {
    execFile(javaPath, ['-version'], { timeout: 8000, windowsHide: true }, (err, _out, stderr) => {
      const text = String(stderr || '');
      const m = /version "([^"]+)"/.exec(text);
      if (!m) return resolve(null);
      const v = m[1];
      const parts = v.split(/[._-]/);
      const major = parts[0] === '1' ? parseInt(parts[1], 10) : parseInt(parts[0], 10);
      resolve({ path: javaPath, version: v, major, is64: /64-Bit/i.test(text), managed });
    });
  });
}

function scan(dir: string, depth: number, out: Set<string>) {
  if (depth < 0 || !fs.existsSync(dir)) return;
  const exe = path.join(dir, 'bin', 'java.exe');
  if (fs.existsSync(exe)) { out.add(exe); return; }
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) if (e.isDirectory()) scan(path.join(dir, e.name), depth - 1, out);
}

export async function detectJavas(): Promise<JavaInfo[]> {
  const found = new Set<string>();
  if (process.env.JAVA_HOME) found.add(path.join(process.env.JAVA_HOME, 'bin', 'java.exe'));
  const pf = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)']].filter(Boolean) as string[];
  for (const base of pf) {
    for (const vendor of ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru']) {
      scan(path.join(base, vendor), 2, found);
    }
  }
  if (process.env.APPDATA) scan(path.join(process.env.APPDATA, '.minecraft', 'runtime'), 4, found);
  scan(runtimesDir(), 2, found);
  found.add('java'); // PATH lookup
  const results = await Promise.all([...found].map((p) => probe(p, p.startsWith(runtimesDir()))));
  const seen = new Set<string>();
  return results.filter((r): r is JavaInfo => !!r && r.is64).filter((r) => {
    const key = `${r.major}:${r.version}:${path.basename(path.dirname(path.dirname(r.path)))}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).sort((a, b) => b.major - a.major);
}

export async function findJavaFor(major: number, preferred?: string): Promise<JavaInfo | null> {
  if (preferred) {
    const p = await probe(preferred);
    if (p && p.major >= major) return p;
  }
  const all = await detectJavas();
  return all.find((j) => j.major === major) ?? all.find((j) => j.major > major) ?? null;
}

/** Downloads a Temurin JRE (HTTPS, Adoptium) into the launcher's own runtimes folder. */
export async function installManagedJava(major: number, signal?: AbortSignal): Promise<JavaInfo> {
  const url = `https://api.adoptium.net/v3/binary/latest/${major}/ga/windows/x64/jre/hotspot/normal/eclipse`;
  const zipPath = path.join(ensureDir(cacheDir()), `jre-${major}.zip`);
  await downloadFile(url, zipPath, { signal });
  const target = ensureDir(path.join(runtimesDir(), `jre-${major}`));
  new AdmZip(zipPath).extractAllTo(target, true);
  fs.rmSync(zipPath, { force: true });
  const found = new Set<string>();
  scan(target, 2, found);
  const exe = [...found][0];
  const info = exe ? await probe(exe, true) : null;
  if (!info) throw new Error('Java was downloaded but could not be started. Try again or install Java manually.');
  return info;
}

export function explainJavaError(output: string): string | null {
  if (/UnsupportedClassVersionError/.test(output)) return 'This Minecraft version needs a newer Java. Install Java 21 from Settings > Java.';
  if (/Could not reserve enough space|OutOfMemoryError/.test(output)) return 'Not enough memory. Lower the RAM allocation for this instance.';
  if (/Unrecognized VM option/.test(output)) return 'A JVM argument is not supported by this Java version. Remove custom JVM arguments and try again.';
  return null;
}
