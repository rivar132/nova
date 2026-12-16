import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function Instances({ ctx }: { ctx: Ctx }) {
  const [versions, setVersions] = useState<string[]>([]);
  const [loaders, setLoaders] = useState<{ version: string; stable: boolean }[]>([]);
  const [name, setName] = useState('');
  const [mc, setMc] = useState('');
  const [loader, setLoader] = useState<'vanilla' | 'fabric'>('fabric');
  const [loaderVer, setLoaderVer] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    call<string[]>('mc:versions').then((v) => { setVersions(v); setMc(v.includes('1.21.11') ? '1.21.11' : v[0]); }).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    if (loader !== 'fabric' || !mc) return;
    setLoaders([]); setLoaderVer('');
    call<{ version: string; stable: boolean }[]>('mc:fabricLoaders', mc)
      .then((l) => { setLoaders(l); setLoaderVer(l.find((x) => x.stable)?.version ?? l[0]?.version ?? ''); })
      .catch((e) => setErr(e.message));
  }, [mc, loader]);

  const act = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); await ctx.refresh(); } catch (e: any) { setErr(e.message); } };

  return (
    <div className="page">
      <h1>Instances</h1>
      {err && <div className="banner error">{err}</div>}
      <div className="card">
        <h3>New instance</h3>
        <div className="form">
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Fabric 1.21.11 PvP" /></label>
          <label>Minecraft version<select value={mc} onChange={(e) => setMc(e.target.value)}>{versions.map((v) => <option key={v}>{v}</option>)}</select></label>
          <label>Mod loader<select value={loader} onChange={(e) => setLoader(e.target.value as any)}><option value="fabric">Fabric</option><option value="vanilla">Vanilla</option></select></label>
          {loader === 'fabric' && (
            <label>Fabric Loader<select value={loaderVer} onChange={(e) => setLoaderVer(e.target.value)}>
              {loaders.length === 0 && <option>No loader available for {mc}</option>}
              {loaders.map((l) => <option key={l.version} value={l.version}>{l.version}{l.stable ? '' : ' (beta)'}</option>)}
            </select></label>
          )}
        </div>
        <button className="btn primary" disabled={!name.trim() || !mc || (loader === 'fabric' && !loaderVer)}
          onClick={() => act(async () => { const i = await call('instances:create', { name, mcVersion: mc, loader, loaderVersion: loaderVer }); ctx.select(i.id); setName(''); })}>
          Create instance
        </button>
      </div>
      <div className="list">
        {ctx.instances.map((i) => (
          <div key={i.id} className={`card row-card ${ctx.selectedId === i.id ? 'selected' : ''}`}>
            <div>
              <b>{i.name}</b>
              <div className="muted small">Minecraft {i.mc_version} · {i.loader === 'fabric' ? `Fabric ${i.loader_version}` : 'Vanilla'} · {i.installed ? 'Installed' : 'Not installed'}</div>
            </div>
            <div className="actions">
              <button className="btn" onClick={() => { ctx.select(i.id); ctx.go('play'); }}>Select</button>
              <button className="btn" onClick={() => act(() => call('instances:openFolder', i.id))}>Folder</button>
              <button className="btn" onClick={() => act(() => call('instances:duplicate', i.id))}>Duplicate</button>
              <button className="btn danger" onClick={() => {
                if (confirm(`Delete "${i.name}" and all its worlds, mods and settings? This cannot be undone.`)) act(() => call('instances:delete', i.id));
              }}>Delete</button>
            </div>
          </div>
        ))}
        {ctx.instances.length === 0 && <div className="card empty"><p className="muted">No instances yet. Create your first one above.</p></div>}
      </div>
    </div>
  );
}
