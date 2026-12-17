import { useEffect, useState } from 'react';
import { call, on, Instance } from '../api';
import type { Ctx } from '../App';

export default function Instances({ ctx }: { ctx: Ctx }) {
  const [versions, setVersions] = useState<string[]>([]);
  const [loaders, setLoaders] = useState<{ version: string; stable: boolean }[]>([]);
  const [name, setName] = useState('');
  const [mc, setMc] = useState('');
  const [loader, setLoader] = useState<'vanilla' | 'fabric'>('fabric');
  const [loaderVer, setLoaderVer] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<Instance | null>(null);
  const [imp, setImp] = useState<{ stage: string; done: number; total: number } | null>(null);
  useEffect(() => on('install:progress', (d) => { if (d.id === 'mrpack') setImp(d.stage === 'Done' ? null : d); }), []);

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
      <div className="actions">
        <button className="btn" disabled={!!imp} onClick={() => act(async () => { const i = await call('instances:importMrpack'); if (i) { ctx.select(i.id); setErr(null); } })}>Import modpack (.mrpack)</button>
        <button className="btn" onClick={() => act(async () => { const i = await call('instances:importZip'); if (i) ctx.select(i.id); })}>Import instance (.zip)</button>
      </div>
      {imp && <div className="card"><div className="small">{imp.stage}{imp.total > 1 ? ` · ${imp.done}/${imp.total}` : ''}</div><div className="bar"><div style={{ width: `${imp.total ? Math.round((imp.done / imp.total) * 100) : 0}%` }} /></div></div>}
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
      {edit && <EditModal inst={edit} versions={versions} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await ctx.refresh(); }} />}
      <div className="list">
        {ctx.instances.map((i) => (
          <div key={i.id} className={`card row-card ${ctx.selectedId === i.id ? 'selected' : ''}`}>
            <div>
              <b>{i.name}</b>
              <div className="muted small">Minecraft {i.mc_version} · {i.loader === 'fabric' ? `Fabric ${i.loader_version}` : 'Vanilla'} · {i.installed ? 'Installed' : 'Not installed'}</div>
            </div>
            <div className="actions">
              <button className="btn" onClick={() => { ctx.select(i.id); ctx.go('play'); }}>Select</button>
              <button className="btn" onClick={() => setEdit(i)}>Settings</button>
              <button className="btn" onClick={() => act(() => call('instances:openFolder', i.id))}>Folder</button>
              <button className="btn" onClick={() => act(() => call('instances:exportZip', i.id))}>Export</button>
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

function EditModal({ inst, versions, onClose, onSaved }: { inst: Instance; versions: string[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(inst.name); const [notes, setNotes] = useState(inst.notes ?? '');
  const [ram, setRam] = useState(inst.ram_mb ? String(inst.ram_mb) : ''); const [jvm, setJvm] = useState(inst.jvm_args ?? ''); const [java, setJava] = useState(inst.java_path ?? '');
  const [mc, setMc] = useState(inst.mc_version); const [loader, setLoader] = useState<'vanilla' | 'fabric'>(inst.loader); const [lv, setLv] = useState(inst.loader_version ?? '');
  const [loaders, setLoaders] = useState<{ version: string; stable: boolean }[]>([]); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (loader !== 'fabric') return;
    call<{ version: string; stable: boolean }[]>('mc:fabricLoaders', mc).then((l) => { setLoaders(l); if (!l.some((x) => x.version === lv)) setLv(l.find((x) => x.stable)?.version ?? l[0]?.version ?? ''); }).catch((e) => setErr(e.message));
  }, [mc, loader]);
  const versionChanged = mc !== inst.mc_version || loader !== inst.loader || (loader === 'fabric' && lv !== inst.loader_version);
  const save = async () => {
    setErr(null);
    try {
      if (versionChanged && !confirm('Changing the Minecraft version or loader means the game must be re-downloaded, and some mods may stop working. Your mods folder is backed up first. Continue?')) return;
      await call('instances:update', inst.id, { name, notes, ram_mb: ram ? Number(ram) : null, jvm_args: jvm.trim() || null, java_path: java.trim() || null });
      if (versionChanged) await call('instances:changeVersion', inst.id, { mcVersion: mc, loader, loaderVersion: lv });
      onSaved();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="overlay" onClick={onClose}><div className="modal wide" onClick={(e) => e.stopPropagation()}>
      <h2>Instance settings</h2>
      {err && <div className="banner error">{err}</div>}
      <div className="form">
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>RAM (MB, empty = recommended)<input value={ram} onChange={(e) => setRam(e.target.value.replace(/\D/g, ''))} /></label>
        <label>Minecraft version<select value={mc} onChange={(e) => setMc(e.target.value)}>{(versions.includes(mc) ? versions : [mc, ...versions]).map((v) => <option key={v}>{v}</option>)}</select></label>
        <label>Mod loader<select value={loader} onChange={(e) => setLoader(e.target.value as any)}><option value="fabric">Fabric</option><option value="vanilla">Vanilla</option></select></label>
        {loader === 'fabric' && <label>Fabric Loader<select value={lv} onChange={(e) => setLv(e.target.value)}>{loaders.map((l) => <option key={l.version} value={l.version}>{l.version}{l.stable ? '' : ' (beta)'}</option>)}</select></label>}
        <label>Java path (empty = automatic)<input value={java} onChange={(e) => setJava(e.target.value)} placeholder="C:\\Program Files\\Java\\jdk-21\\bin\\java.exe" /></label>
      </div>
      <label>Extra JVM arguments<input value={jvm} onChange={(e) => setJvm(e.target.value)} placeholder="-XX:+UseG1GC" /></label>
      <label>Notes<input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {versionChanged && <div className="banner">The game will need to be installed again after saving (Play, then Install).</div>}
      <div className="actions"><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </div></div>
  );
}
