import net from 'net';
import { getDb } from './db';

export interface Server { id: number; name: string; address: string; description: string }
export const listServers = () => getDb().prepare('SELECT id,name,address,description FROM servers ORDER BY name').all() as Server[];
export function saveServer(s: { id?: number; name: string; address: string; description?: string }) {
  const name = s.name.trim().slice(0, 60); const address = s.address.trim().toLowerCase().slice(0, 120);
  if (!name) throw new Error('Give the server a name.');
  if (!/^[a-z0-9.\-_]+(:\d{1,5})?$/.test(address)) throw new Error('Enter an address like play.example.com or example.com:25566.');
  if (s.id) getDb().prepare('UPDATE servers SET name=?,address=?,description=? WHERE id=?').run(name, address, s.description ?? '', s.id);
  else getDb().prepare('INSERT INTO servers(name,address,description,created_at) VALUES(?,?,?,?)').run(name, address, s.description ?? '', Date.now());
}
export const deleteServer = (id: number) => getDb().prepare('DELETE FROM servers WHERE id=?').run(id);

const varint = (n: number) => { const o: number[] = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return Buffer.from(o); };
const pkt = (id: number, payload: Buffer) => { const body = Buffer.concat([varint(id), payload]); return Buffer.concat([varint(body.length), body]); };
const mstr = (s: string) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([varint(b.length), b]); };
function readVarint(buf: Buffer, off: number): [number, number] | null {
  let v = 0, shift = 0;
  for (let i = off; i < buf.length && shift < 35; i++) { v |= (buf[i] & 0x7f) << shift; if (!(buf[i] & 0x80)) return [v, i + 1]; shift += 7; }
  return null;
}
const flat = (d: any): string => (typeof d === 'string' ? d : d ? (d.text ?? '') + (Array.isArray(d.extra) ? d.extra.map(flat).join('') : '') : '');

export function pingServer(address: string, timeoutMs = 4000): Promise<{ online: boolean; motd?: string; players?: { online: number; max: number }; version?: string; ms?: number; icon?: string; error?: string }> {
  const [host, portStr] = address.split(':'); const port = portStr ? Number(portStr) : 25565;
  return new Promise((resolve) => {
    const t0 = Date.now(); let buf = Buffer.alloc(0); let done = false;
    const sock = net.connect({ host, port });
    const finish = (r: any) => { if (done) return; done = true; sock.destroy(); resolve(r); };
    sock.setTimeout(timeoutMs, () => finish({ online: false, error: 'Timed out' }));
    sock.on('error', (e) => finish({ online: false, error: e.message }));
    sock.on('connect', () => {
      const port2 = Buffer.alloc(2); port2.writeUInt16BE(port);
      sock.write(Buffer.concat([pkt(0, Buffer.concat([varint(767), mstr(host), port2, varint(1)])), pkt(0, Buffer.alloc(0))]));
    });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length > 1_500_000) return finish({ online: false, error: 'Response too large' });
      const len = readVarint(buf, 0); if (!len || buf.length < len[1] + len[0]) return;
      const id = readVarint(buf, len[1]); if (!id) return;
      const sl = readVarint(buf, id[1]); if (!sl || buf.length < sl[1] + sl[0]) return;
      try {
        const j = JSON.parse(buf.subarray(sl[1], sl[1] + sl[0]).toString('utf8'));
        finish({ online: true, motd: flat(j.description).replace(/§./g, '').trim(), players: { online: j.players?.online ?? 0, max: j.players?.max ?? 0 }, version: j.version?.name, ms: Date.now() - t0, icon: typeof j.favicon === 'string' && j.favicon.startsWith('data:image/png;base64,') ? j.favicon : undefined });
      } catch { finish({ online: false, error: 'Unreadable response' }); }
    });
  });
}
