import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

export function sha1Of(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

export interface DlOpts { sha1?: string; signal?: AbortSignal; retries?: number }

/** Downloads to a .part file, verifies SHA-1 when given, then atomically renames. Skips if a valid file exists. */
export async function downloadFile(url: string, dest: string, opts: DlOpts = {}): Promise<void> {
  if (!url.startsWith('https://')) throw new Error(`Refusing non-HTTPS download: ${url}`);
  if (fs.existsSync(dest)) {
    if (!opts.sha1 || (await sha1Of(dest)) === opts.sha1) return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const retries = opts.retries ?? 3;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const tmp = dest + '.part';
    try {
      const res = await fetch(url, { signal: opts.signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
      await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(tmp));
      if (opts.sha1 && (await sha1Of(tmp)) !== opts.sha1) throw new Error(`Checksum mismatch for ${url}`);
      fs.renameSync(tmp, dest);
      return;
    } catch (e) {
      lastErr = e;
      try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
      if (opts.signal?.aborted) throw new Error('Cancelled');
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export async function fetchJson<T = any>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { 'User-Agent': 'NovaClient/0.1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

export async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}
