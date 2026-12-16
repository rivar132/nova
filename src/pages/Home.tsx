import { useEffect, useState } from 'react';
import { call, Hardware } from '../api';
import type { Ctx } from '../App';

export default function Home({ ctx }: { ctx: Ctx }) {
  const [hw, setHw] = useState<Hardware | null>(null);
  const [prof, setProf] = useState<{ list: any[]; active: string | null }>({ list: [], active: null });
  const [pick, setPick] = useState('');
  useEffect(() => { call<Hardware>('hw:get').then(setHw).catch(() => {}); }, []);
  useEffect(() => {
    if (!ctx.selected) return;
    Promise.all([call<any[]>('profiles:list'), call<any>('profiles:state', ctx.selected.id)]).then(([list, st]) => { setProf({ list, active: st.active }); setPick(st.active ?? list[0]?.id ?? ''); }).catch(() => {});
  }, [ctx.selected?.id]);
  const s = ctx.selected;
  return (
    <div className="page">
      <h1>Home</h1>
      <div className="hero card">
        <div>
          <div className="muted small">Selected instance</div>
          <h2>{s ? s.name : 'No instance yet'}</h2>
          <div className="muted">{s ? `Minecraft ${s.mc_version} · ${s.loader === 'fabric' ? `Fabric ${s.loader_version}` : 'Vanilla'}` : 'Create one to get started.'}</div>
        </div>
        <button className="btn primary big" onClick={() => ctx.go(s ? 'play' : 'instances')}>{s ? 'Open Play' : 'Create instance'}</button>
      </div>
      {s && (
        <div className="card row-card">
          <div><div className="muted small">PvP profile</div><b>{prof.list.find((p) => p.id === prof.active)?.name ?? 'None selected'}</b></div>
          <div className="actions">
            <select value={pick} onChange={(e) => setPick(e.target.value)}>{prof.list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="btn primary" onClick={() => { sessionStorage.setItem('novaPvpProfile', pick); ctx.go('profiles'); }}>Switch profile</button>
          </div>
        </div>
      )}
      <div className="grid">
        <div className="card">
          <h3>Account</h3>
          <p>{ctx.account ? ctx.account.name : 'Not signed in'}</p>
          {!ctx.account && <button className="btn" onClick={ctx.signIn}>Sign in with Microsoft</button>}
        </div>
        <div className="card">
          <h3>Recent instances</h3>
          {ctx.instances.slice(0, 4).map((i) => (
            <button key={i.id} className="row link" onClick={() => { ctx.select(i.id); ctx.go('play'); }}>
              <span>{i.name}</span><span className="muted small">{i.mc_version}</span>
            </button>
          ))}
          {ctx.instances.length === 0 && <p className="muted">No instances yet.</p>}
        </div>
        <div className="card">
          <h3>Recent updates</h3>
          {ctx.notices.slice(0, 4).map((n) => <div key={n.id} className="small" style={{ padding: '3px 0' }}><b>{n.title}</b><div className="muted">{n.body}</div></div>)}
          {ctx.notices.length === 0 && <p className="muted small">Backups, profile changes and crashes show up here.</p>}
        </div>
        <div className="card">
          <h3>Your PC</h3>
          {hw ? (<>
            <p className="small">{hw.cpuModel} · {hw.cores}C/{hw.threads}T</p>
            <p className="small">{hw.gpus[0]?.model ?? 'GPU not detected'}</p>
            <p className="small">{Math.round(hw.totalRamMb / 1024)} GB RAM · recommended Minecraft heap {hw.recommendedRamMb / 1024} GB</p>
          </>) : <p className="muted">Detecting…</p>}
        </div>
      </div>
    </div>
  );
}
