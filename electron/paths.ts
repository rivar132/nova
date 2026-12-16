import { app } from 'electron';
import path from 'path';
import fs from 'fs';

export const dataRoot = () => app.getPath('userData');
export const sharedDir = () => path.join(dataRoot(), 'shared');
export const versionsDir = () => path.join(sharedDir(), 'versions');
export const librariesDir = () => path.join(sharedDir(), 'libraries');
export const assetsDir = () => path.join(sharedDir(), 'assets');
export const instancesDir = () => path.join(dataRoot(), 'instances');
export const runtimesDir = () => path.join(dataRoot(), 'runtimes');
export const cacheDir = () => path.join(dataRoot(), 'cache');

export function ensureDir(p: string): string {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

/** True only if `child` is strictly inside `parent`. Used before every destructive operation. */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export const instanceRoot = (id: string) => path.join(instancesDir(), id);
export const gameDir = (id: string) => path.join(instanceRoot(id), 'minecraft');
