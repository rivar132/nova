import { useEffect, useState } from 'react';
import { call, on, Hardware } from '../api';
import type { Ctx } from '../App';

export default function Home({ ctx }: { ctx: Ctx }) {
  const [hw, setHw] = useState<Hardware | null>(null);
  const [prof, setProf] = useState<{ list: any[]; active: string | null }>({ list: [], active: null });
  const [pick, setPick] = useState('');
  const [step, setStep] = useState('');
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [setupErr, setSetupErr] = useState<string | null>(null);
  useEffect(() => on('install:progress', (d) => { setProg(d.total > 1 ? d : null); if (d.stage && d.stage !== 'Done') setStep(d.stage); }), []);

  const setup = async () => {
    setSetupErr(null);
    try {
      setStep('Checking Java…');
      const javas = await call<any[]>('java:list');
      if (!javas.some((j) => j.major >= 21)) { setStep('Downloading Java 21…'); await call('java:install', 21); }
      let inst = ctx.selected;
      if (!inst) {
        setStep('Creating your instance…');
        const versions = await call<string[]>('mc:versions'); const mc = versions.includes('1.21.11') ? '1.21.11' : versions[0];
        const loaders = await call<{ version: string; stable: boolean }[]>('mc:fabricLoaders', mc);
        inst = await call('instances:create', { name: `Fabric ${mc}`, mcVersion: mc, loader: 'fabric', loaderVersion: (loaders.find((l) => l.stable) ?? loaders[0]).version });
        ctx.select(inst!.id);
      }
      if (!inst!.installed) { setStep('Downloading Minecraft…'); await call('instances:install', inst!.id); }
      if (inst!.loader === 'fabric') { setStep('Installing the PvP HUD…'); try { await call('hud:install', inst!.id); } catch (e: any) { setSetupErr(`Minecraft is ready. The HUD mod could not be installed: ${e.message}`); } }
      await ctx.refresh();
    } catch (e: any) { setSetupErr(e.message); } finally { setStep(''); setProg(null); }
  };
  const ready = !!ctx.selected?.installed;
  const launchLast = async () => { try { await call('game:launch', ctx.selected!.id); ctx.go('play'); } catch (e: any) { setSetupErr(e.message); } };
  useEffect(() => { call<Hardware>('hw:get').then(setHw).catch(() => {}); }, []);
  useEffect(() => {
    if (!ctx.selected) return;
    Promise.all([call<any[]>('profiles:list'), call<any>('profiles:state', ctx.selected.id)]).then(([list, st]) => { setProf({ list, active: st.active }); setPick(st.active ?? list[0]?.id ?? ''); }).catch(() => {});
  }, [ctx.selected?.id]);
  const s = ctx.selected;
  return (
    <div className="page">
      <h1>Home</h1>
      {(!ready || !ctx.account) && (
        <div className="card">
          <h3>Get playing in three steps</h3>
          <div className="small" style={{ lineHeight: 1.9 }}>
            <div>{ready ? '✓' : '1.'} Set up Minecraft (Java, game files and the PvP HUD, done for you)</div>
            <div>{ctx.account ? '✓' : '2.'} Sign in with Microsoft</div>
            <div>{ready && ctx.account ? '✓' : '3.'} Press Launch</div>
          </div>
          <div className="actions" style={{ marginTop: 10 }}>
            {!ready && <button className="btn primary" disabled={!!step} onClick={setup}>{step || 'Set everything up for me'}</button>}
            {!ctx.account && <button className="btn primary" onClick={() => ctx.signIn()} disabled={ctx.signingIn}>Sign in with Microsoft</button>}
          </div>
          {prog && <div className="bar"><div style={{ width: `${Math.round((prog.done / prog.total) * 100)}%` }} /></div>}
          {setupErr && <div className="banner error" style={{ marginTop: 8 }}>{setupErr}</div>}
        </div>
      )}
      <div className="hero card">
        <div>
          <div className="muted small">Selected instance</div>
          <h2>{s ? s.name : 'No instance yet'}</h2>
          <div className="muted">{s ? `Minecraft ${s.mc_version} · ${s.loader === 'fabric' ? `Fabric ${s.loader_version}` : 'Vanilla'}` : 'Create one to get started.'}</div>
        </div>
        <div className="actions">
          {s?.installed === 1 && ctx.account && <button className="btn primary big" onClick={launchLast}>Launch</button>}
          <button className="btn big" onClick={() => ctx.go(s ? 'play' : 'instances')}>{s ? 'Open Play' : 'Create instance'}</button>
        </div>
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
          {!ctx.account && <button className="btn" onClick={() => ctx.signIn()}>Sign in with Microsoft</button>}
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
