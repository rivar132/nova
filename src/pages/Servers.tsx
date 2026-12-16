import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function Servers({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<any[]>([]);
  const [status, setStatus] = useState<Record<string, any>>({});
  const [form, setForm] = useState({ id: 0, name: '', address: '', description: '' });
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const ping = (addr: string) => call('servers:ping', addr).then((r) => setStatus((s) => ({ ...s, [addr]: r })));
  const load = async () => { const l = await call<any[]>('servers:list'); setList(l); l.forEach((x) => ping(x.address)); };
  useEffect(() => { load().catch((e) => setErr(e.message)); }, []);

  const save = async () => { setErr(null); try { await call('servers:save', form.id ? form : { name: form.name, address: form.address, description: form.description }); setForm({ id: 0, name: '', address: '', description: '' }); await load(); } catch (e: any) { setErr(e.message); } };
  const join = async (addr: string) => {
    setErr(null);
    try { if (!ctx.selected?.installed) throw new Error('Select an installed instance on the Play page first.'); await call('game:launch', ctx.selected.id, addr); ctx.go('play'); } catch (e: any) { setErr(e.message); }
  };

  return (
    <div className="page">
      <h1>Servers</h1>
      <div className="muted">Favorite servers with live status. "Join" launches {ctx.selected?.name ?? 'the selected instance'} and connects directly (Minecraft 1.20 and newer).</div>
      {err && <div className="banner error">{err}</div>}
      {msg && <div className="banner">{msg}</div>}
      <div className="card">
        <h3>{form.id ? 'Edit server' : 'Add server'}</h3>
        <div className="form">
          <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Address<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="play.example.com" /></label>
          <label>Notes<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        </div>
        <div className="actions"><button className="btn primary" onClick={save}>{form.id ? 'Save' : 'Add'}</button>{form.id !== 0 && <button className="btn" onClick={() => setForm({ id: 0, name: '', address: '', description: '' })}>Cancel</button>}</div>
      </div>
      <div className="list">
        {list.map((sv) => {
          const st = status[sv.address];
          return (
            <div key={sv.id} className="card row-card">
              {st?.icon ? <img className="sicon" src={st.icon} alt="" /> : <div className="sicon" />}
              <div className="grow">
                <b>{sv.name}</b> <span className="muted small">{sv.address}</span>
                <div className="small"><span className={`dotl ${st ? (st.online ? 'on' : 'off') : ''}`} />{!st ? 'Checking…' : st.online ? `${st.players.online}/${st.players.max} players · ${st.version} · ${st.ms} ms` : `Offline (${st.error})`}</div>
                {st?.motd && <div className="muted small">{st.motd}</div>}
                {sv.description && <div className="muted small">{sv.description}</div>}
              </div>
              <div className="actions">
                <button className="btn small primary" onClick={() => join(sv.address)}>Join</button>
                <button className="btn small" onClick={() => ping(sv.address)}>Refresh</button>
                <button className="btn small" onClick={() => navigator.clipboard.writeText(sv.address).then(() => setMsg('Address copied.'))}>Copy</button>
                <button className="btn small" onClick={() => setForm(sv)}>Edit</button>
                <button className="btn small danger" onClick={() => confirm(`Remove ${sv.name}?`) && call('servers:delete', sv.id).then(load)}>Remove</button>
              </div>
            </div>
          );
        })}
        {list.length === 0 && <div className="card empty"><p className="muted">No servers saved yet.</p></div>}
      </div>
    </div>
  );
}
