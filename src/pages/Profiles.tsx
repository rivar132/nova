import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

interface Profile { id: string; name: string; description: string; builtin: boolean; perf: string | null; hudTheme: string | null; options: Record<string, string>; resourcePacks: string[]; enableMods: string[]; disableMods: string[]; installPerfMods: boolean; ramMb: number | null; jvmArgs: string | null; hud?: unknown }
const PERF = [['', 'No change'], ['maximum-fps', 'Maximum FPS'], ['competitive-pvp', 'Competitive PvP'], ['balanced', 'Balanced'], ['visual-quality', 'Visual Quality'], ['potato', 'Potato PC']];

export default function Profiles({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [list, setList] = useState<Profile[]>([]);
  const [themes, setThemes] = useState<{ id: string; name: string }[]>([]);
  const [state, setState] = useState<{ active: string | null; pending: string | null }>({ active: null, pending: null });
  const [chosen, setChosen] = useState<string | null>(sessionStorage.getItem('novaPvpProfile'));
  const [pv, setPv] = useState<any>(null);
  const [snaps, setSnaps] = useState<any[]>([]);
  const [edit, setEdit] = useState<Profile | null>(null);
  const [inspect, setInspect] = useState<Profile | null>(null);
  const [url, setUrl] = useState('');
  const [rec, setRec] = useState<{ profileId: string; text: string } | null>(null);
  const [mode, setMode] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setList(await call('profiles:list'));
    if (s) { setState(await call('profiles:state', s.id)); setSnaps((await call<any[]>('perf:snapshots', s.id)).filter((x) => x.label.startsWith('Profile:'))); }
  };
  useEffect(() => { call('hud:themes').then(setThemes); }, []);
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [s?.id]);
  useEffect(() => { sessionStorage.removeItem('novaPvpProfile'); if (chosen && s) review(chosen); }, [s?.id, list.length]);

  const run = async (label: string, fn: () => Promise<any>) => { setBusy(label); setErr(null); try { return await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(''); } };
  const review = (id: string) => run('Checking what would change…', async () => { setChosen(id); setPv(null); setPv(await call('profiles:preview', s!.id, id)); });
  const apply = () => run('Applying…', async () => {
    const r = await call('profiles:apply', s!.id, chosen);
    setMsg(r.queued ? 'Minecraft is running, so the profile is queued and will be applied at your next launch.' : `Applied: ${r.applied.join(', ')}.${r.failed.length ? ' Problems: ' + r.failed.join(' | ') : ''} You can restore the previous setup below.`);
    setPv(null); await load(); await ctx.refresh();
  });

  if (!s) return <div className="page"><h1>PvP Profiles</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  const name = (id: string | null) => list.find((p) => p.id === id)?.name;

  return (
    <div className="page">
      <h1>PvP Profiles</h1>
      <div className="muted">{s.name} · active: <b>{name(state.active) ?? 'none'}</b>{state.pending && <> · queued: <b>{name(state.pending)}</b></>}</div>
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}
      {err && <div className="banner error">{err}</div>}
      {busy && <div className="banner">{busy}</div>}

      <div className="card">
        <h3>Ask NOVA for a recommendation</h3>
        <div className="inline"><input value={mode} onChange={(e) => setMode(e.target.value)} placeholder="What do you play? e.g. crystal pvp, sword, smp, shaders" />
          <button className="btn" onClick={() => run('Thinking…', async () => setRec(await call('profiles:recommend', s.id, mode)))}>Recommend</button></div>
        {rec && <div><p>{rec.text}</p><button className="btn primary" onClick={() => review(rec.profileId)}>Review proposed changes</button></div>}
      </div>

      <div className="grid">
        {list.map((p) => (
          <div key={p.id} className={`card pick ${chosen === p.id ? 'selected' : ''}`}>
            <div className="row"><b>{p.name}</b>{state.active === p.id && <span className="tag">Active</span>}</div>
            <div className="muted small" style={{ minHeight: 40 }}>{p.description}</div>
            <div className="actions" style={{ marginTop: 8 }}>
              <button className="btn small primary" disabled={!!busy} onClick={() => review(p.id)}>Switch</button>
              {!p.builtin && <button className="btn small" onClick={() => setEdit(p)}>Edit</button>}
              <button className="btn small" onClick={() => run('', async () => { await call('profiles:duplicate', p.id); await load(); })}>Duplicate</button>
              <button className="btn small" onClick={() => run('', () => call('profiles:export', p.id))}>Export</button>
              {!p.builtin && <button className="btn small danger" onClick={() => confirm(`Delete "${p.name}"?`) && run('', async () => { await call('profiles:delete', p.id); if (chosen === p.id) setChosen(null); await load(); })}>Delete</button>}
            </div>
          </div>
        ))}
      </div>

      {chosen && pv && (
        <div className="card">
          <h3>Proposed changes: {pv.profile} on {pv.instance}</h3>
          {pv.running && <div className="banner error">Minecraft is running. If you continue, these changes are queued for your next launch.</div>}
          {pv.warnings.map((w: string) => <div key={w} className="banner error">{w}</div>)}
          <div className="small">HUD: {pv.hud.theme}{pv.hud.modInstalled ? '' : ' · HUD mod will be installed'}</div>
          {pv.ram && <div className="small">Memory: {pv.ram.from ?? 'default'} → <b>{pv.ram.to} MB</b></div>}
          {pv.jvm && <div className="small">JVM arguments: <code>{pv.jvm.to || '(none)'}</code></div>}
          {pv.options.map((o: any) => <div key={o.key} className="small">{o.key}: {o.from ?? 'not set'} → <b>{o.to}</b></div>)}
          {pv.packs && <div className="small">Resource packs: {pv.packs.entries.map((x: string) => x.replace('file/', '')).join(', ') || 'none matched'}{pv.packs.missing.length ? ` · not installed: ${pv.packs.missing.join(', ')}` : ''}</div>}
          {pv.mods && pv.mods.map((m: any) => <div key={m.slug} className="small muted">{m.status === 'install' ? `Install ${m.title} ${m.versionNumber}` : m.status === 'present' ? `${m.title}: already installed` : `Skipped ${m.slug}: ${m.reason}`}</div>)}
          {pv.toggles.map((t: any) => <div key={t.name} className="small">{t.enable ? 'Enable' : 'Disable'} {t.name}</div>)}
          <div className="actions" style={{ marginTop: 10 }}>
            <button className="btn primary" disabled={!!busy} onClick={apply}>{pv.running ? 'Queue for next launch' : 'Apply profile'}</button>
            <button className="btn" onClick={() => { setChosen(null); setPv(null); }}>Cancel</button>
          </div>
          <div className="muted small">Your previous memory, settings, HUD, packs and mod states are saved first.</div>
        </div>
      )}

      <div className="card">
        <h3>Create, import and share</h3>
        <div className="actions">
          <button className="btn" onClick={() => { const n = prompt('Name for the new profile (saved from this instance\'s current setup):'); if (n) run('', async () => { await call('profiles:fromCurrent', s.id, n); await load(); }); }}>Create from current settings</button>
          <button className="btn" onClick={() => setEdit({ id: '', name: '', description: '', builtin: false, perf: null, hudTheme: 'modern-purple', options: {}, resourcePacks: [], enableMods: [], disableMods: [], installPerfMods: false, ramMb: null, jvmArgs: null })}>New blank profile</button>
          <button className="btn" onClick={() => run('', async () => setInspect(await call('profiles:inspectFile')))}>Import from file</button>
        </div>
        <div className="inline"><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https:// link to a shared profile (.json)" />
          <button className="btn" onClick={() => run('Downloading to inspect…', async () => setInspect(await call('profiles:inspectUrl', url)))}>Inspect</button></div>
        <div className="muted small">Imported profiles are only read and shown to you first. Nothing is installed or applied until you apply it yourself, and imported files can never run code.</div>
        {inspect && (
          <div className="card" style={{ marginTop: 10 }}>
            <b>{inspect.name}</b> <span className="muted small">{inspect.description}</span>
            <div className="small">Settings overrides: {Object.keys(inspect.options).length} · Resource packs: {inspect.resourcePacks.join(', ') || 'none'} · Mods to enable: {inspect.enableMods.length} · Mods to disable: {inspect.disableMods.length} · Installs performance mods: {inspect.installPerfMods ? 'yes' : 'no'}{inspect.ramMb ? ` · RAM ${inspect.ramMb} MB` : ''}{inspect.jvmArgs ? ` · JVM: ${inspect.jvmArgs}` : ''}</div>
            <div className="actions"><button className="btn primary" onClick={() => run('', async () => { const p = await call('profiles:save', inspect); setInspect(null); setUrl(''); await load(); setMsg(`Saved "${p.name}" to your profiles. It has not been applied.`); })}>Save to my profiles</button>
              <button className="btn" onClick={() => setInspect(null)}>Discard</button></div>
          </div>
        )}
      </div>

      {snaps.length > 0 && (
        <div className="card"><h3>Restore points</h3>
          {snaps.map((x) => <div key={x.id} className="row"><span>{x.label} · {new Date(x.created_at).toLocaleString()}</span>
            <button className="btn small" onClick={() => confirm('Restore the setup from before this profile was applied?') && run('', async () => { await call('perf:restore', x.id); setMsg('Restored.'); await load(); await ctx.refresh(); })}>Restore</button></div>)}
        </div>
      )}

      {edit && (
        <div className="overlay" onClick={() => setEdit(null)}><div className="modal wide" onClick={(e) => e.stopPropagation()}>
          <h2>{edit.id ? 'Edit profile' : 'New profile'}</h2>
          <div className="form">
            <label>Name<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label>Performance preset<select value={edit.perf ?? ''} onChange={(e) => setEdit({ ...edit, perf: e.target.value || null })}>{PERF.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>HUD theme<select value={edit.hud ? '__custom' : edit.hudTheme ?? ''} onChange={(e) => setEdit({ ...edit, hudTheme: e.target.value || null, hud: undefined })}>
              <option value="">No change</option>{edit.hud ? <option value="__custom">Custom layout (saved)</option> : null}{themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label>RAM override (MB, empty = preset)<input value={edit.ramMb ?? ''} onChange={(e) => setEdit({ ...edit, ramMb: Number(e.target.value.replace(/\D/g, '')) || null })} /></label>
          </div>
          <label>Description<input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
          <label>Resource packs to enable (names or parts of names, comma separated)<input value={edit.resourcePacks.join(', ')} onChange={(e) => setEdit({ ...edit, resourcePacks: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></label>
          <label>Mod ids to disable (comma separated)<input value={edit.disableMods.join(', ')} onChange={(e) => setEdit({ ...edit, disableMods: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></label>
          <label>Mod ids to enable (comma separated)<input value={edit.enableMods.join(', ')} onChange={(e) => setEdit({ ...edit, enableMods: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></label>
          <label className="check"><input type="checkbox" checked={edit.installPerfMods} onChange={(e) => setEdit({ ...edit, installPerfMods: e.target.checked })} />Install the compatible performance mods for the preset</label>
          <div className="actions"><button className="btn primary" disabled={!edit.name.trim()} onClick={() => run('', async () => { await call('profiles:save', edit.id ? edit : { ...edit, id: undefined }); setEdit(null); await load(); })}>Save</button><button className="btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </div></div>
      )}
    </div>
  );
}
