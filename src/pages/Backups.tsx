import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

const COMPS: [string, string][] = [['mods', 'Mods'], ['config', 'Mod configs'], ['resourcepacks', 'Resource packs'], ['shaderpacks', 'Shader packs'], ['saves', 'Worlds (can be large)'], ['screenshots', 'Screenshots'], ['options', 'Game options and server list']];
const mb = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1048576).toFixed(1) + ' MB');

export default function Backups({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [list, setList] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [comps, setComps] = useState<string[]>(COMPS.map((c) => c[0]));
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => { if (s) setList(await call('backups:list', s.id)); };
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [s?.id]);
  const run = async (label: string, fn: () => Promise<any>, ok?: string) => { setBusy(label); setErr(null); try { await fn(); if (ok) setMsg(ok); await load(); } catch (e: any) { setErr(e.message); } finally { setBusy(''); } };

  if (!s) return <div className="page"><h1>Backups</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  return (
    <div className="page">
      <h1>Backups</h1>
      <div className="muted">{s.name}. Automatic backups can be scheduled in Settings.</div>
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}
      {err && <div className="banner error">{err}</div>}
      {busy && <div className="banner">{busy}</div>}
      <div className="card">
        <h3>New backup</h3>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Before trying new mods" /></label>
        <div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', margin: '8px 0' }}>
          {COMPS.map(([id, l]) => <label key={id} className="check"><input type="checkbox" checked={comps.includes(id)} onChange={() => setComps(comps.includes(id) ? comps.filter((x) => x !== id) : [...comps, id])} />{l}</label>)}
        </div>
        <button className="btn primary" disabled={!!busy || comps.length === 0} onClick={() => run('Creating backup… this can take a while with large worlds.', () => call('backups:create', s.id, name, comps), 'Backup created.')}>Create backup</button>
      </div>
      <div className="list">
        {list.map((b) => (
          <div key={b.id} className="card row-card">
            <div className="grow"><b>{b.name}</b> <span className="tag">{b.kind}</span><div className="muted small">{new Date(b.created_at).toLocaleString()} · {mb(b.size)}</div></div>
            <div className="actions">
              <button className="btn small" disabled={!!busy} onClick={() => { const n = prompt('New name', b.name); if (n) run('', () => call('backups:rename', b.id, n)); }}>Rename</button>
              <button className="btn small" disabled={!!busy} onClick={() => confirm(`Restore "${b.name}"? Your current files for this instance will be replaced. A backup of the current state is made first.`) && run('Restoring…', () => call('backups:restore', b.id), 'Restored.')}>Restore</button>
              <button className="btn small danger" disabled={!!busy} onClick={() => confirm(`Delete backup "${b.name}"? This cannot be undone.`) && run('', () => call('backups:delete', b.id))}>Delete</button>
            </div>
          </div>
        ))}
        {list.length === 0 && <div className="card empty"><p className="muted">No backups yet.</p></div>}
      </div>
    </div>
  );
}
