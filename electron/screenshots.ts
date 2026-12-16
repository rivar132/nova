import fs from 'fs';
import path from 'path';
import { nativeImage, shell } from 'electron';
import { gameDir, isInside } from './paths';

const dir = (id: string) => path.join(gameDir(id), 'screenshots');
function resolve(id: string, name: string) {
  const full = path.join(dir(id), path.basename(name));
  if (!isInside(dir(id), full) || !/\.(png|jpe?g)$/i.test(full)) throw new Error('Invalid screenshot.');
  return full;
}
export function listScreenshots(id: string, page: number, pageSize = 24) {
  if (!fs.existsSync(dir(id))) return { total: 0, items: [] };
  const all = fs.readdirSync(dir(id)).filter((f) => /\.(png|jpe?g)$/i.test(f)).map((f) => ({ name: f, st: fs.statSync(path.join(dir(id), f)) })).sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
  const items = all.slice(page * pageSize, (page + 1) * pageSize).map(({ name, st }) => {
    const img = nativeImage.createFromPath(path.join(dir(id), name));
    const thumb = img.isEmpty() ? '' : `data:image/jpeg;base64,${img.resize({ width: 360 }).toJPEG(70).toString('base64')}`;
    return { name, size: st.size, mtime: st.mtimeMs, thumb };
  });
  return { total: all.length, items };
}
export function screenshotFull(id: string, name: string): string {
  const img = nativeImage.createFromPath(resolve(id, name));
  const s = img.getSize();
  return `data:image/jpeg;base64,${(s.width > 1600 ? img.resize({ width: 1600 }) : img).toJPEG(85).toString('base64')}`;
}
export const openScreenshot = (id: string, name: string) => shell.openPath(resolve(id, name));
export const revealScreenshot = (id: string, name: string) => shell.showItemInFolder(resolve(id, name));
export const trashScreenshot = (id: string, name: string) => shell.trashItem(resolve(id, name)); // Recycle Bin, so it can be recovered
