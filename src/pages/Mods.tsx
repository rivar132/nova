import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function Mods({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [mods, setMods] = useState<any[]>([]);
  const [updates, setUpdates] = useState<any[] | null>(null);
  const [backups, setBackups] = useState<string[]>([]);
  const [backup, setBackup] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);

  const load = async () => {
    if (!s) return;
    setMods(await call('mods:list', s.id)); const b = await call<string[]>('mods:backups', s.id); setBackups(b); setBackup(b[0] ?? '');
  };
  useEffect(() => { setUpdates(null); load().catch((e) => setErr(e.message)); }, [s?.id]);
  const act = async (fn: () => Promise<any>, ok?: string) => { setErr(null); setBusy(true); try { await fn(); if (ok) setMsg(ok); await load(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };

  if (!s) return <div className="page"><h1>Mods</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  if (s.loader !== 'fabric') return <div className="page"><h1>Mods</h1><div className="card empty"><p className="muted">"{s.name}" is a vanilla instance. Create a Fabric instance to use mods.</p></div></div>;

  const issues = mods.reduce((n, m) => n + m.issues.length, 0);
  return (
    <div className="page"
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); const paths = [...e.dataTransfer.files].map((f) => window.nova.pathForFile(f)); act(async () => { const r = await call('mods:import', s.id, paths); setMsg(`Added ${r.added.length}. ${r.skipped.join(' ')}`); }); }}>
      <h1>Mods</h1>
      <div className="muted">{s.name} · Minecraft {s.mc_version} · {mods.length} mods{issues ? ` · ${issues} issue(s)` : ''}</div>
      <div className={`drop ${drag ? 'on' : ''}`}>Drop .jar files here to add them to this instance</div>
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}
      {err && <div className="banner error">{err}</div>}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => act(async () => { const u = await call('mods:checkUpdates', s.id); setUpdates(u); setMsg(u.length ? `${u.length} update(s) available.` : 'Everything NOVA installed is up to date.'); })}>Check for updates</button>
        <button className="btn" onClick={() => call('instances:openFolder', s.id)}>Open folder</button>
        {updates && updates.length > 0 && <button className="btn primary" disabled={busy} onClick={() => act(async () => { for (const u of updates) await call('mods:update', s.id, u.projectId); setUpdates([]); }, 'Updated.')}>Update all ({updates.length})</button>}
        {backups.length > 0 && <span className="inline"><select value={backup} onChange={(e) => setBackup(e.target.value)}>{backups.map((b) => <option key={b}>{b}</option>)}</select>
          <button className="btn" disabled={busy} onClick={() => confirm('Replace the current mods folder with this backup?') && act(() => call('mods:restoreBackup', s.id, backup), 'Backup restored.')}>Restore backup</button></span>}
      </div>
      <div className="list">
        {mods.map((m) => {
          const u = updates?.find((x) => x.projectId === m.projectId);
          return (
            <div key={m.filename} className="card row-card">
              <div className="grow"><b style={{ opacity: m.enabled ? 1 : 0.5 }}>{m.name}</b> <span className="muted small">{m.version}{m.authors.length ? ` · ${m.authors.slice(0, 2).join(', ')}` : ''} · Fabric{m.tracked ? '' : ' · added manually'}</span>
                {m.issues.map((i: string) => <div key={i} className="small warn">{i}</div>)}
                {u && <div className="small ok">Update available: {u.from} → {u.to} <button className="btn small" disabled={busy} onClick={() => act(() => call('mods:update', s.id, u.projectId), 'Updated.')}>Update</button></div>}
              </div>
              <div className="actions">
                <button className="btn small" disabled={busy} onClick={() => act(() => call('mods:toggle', s.id, m.filename, !m.enabled))}>{m.enabled ? 'Disable' : 'Enable'}</button>
                <button className="btn small danger" disabled={busy} onClick={() => confirm(`Remove ${m.name}? A backup is saved first.`) && act(() => call('mods:remove', s.id, m.filename))}>Remove</button>
              </div>
            </div>
          );
        })}
        {mods.length === 0 && <div className="card empty"><p className="muted">No mods yet. Browse Modrinth to add some.</p><button className="btn primary" onClick={() => ctx.go('modrinth')}>Browse Modrinth</button></div>}
      </div>
    </div>
  );
}
