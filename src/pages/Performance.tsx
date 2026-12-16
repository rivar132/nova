import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function Performance({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [profiles, setProfiles] = useState<any[]>([]);
  const [profile, setProfile] = useState<string>(sessionStorage.getItem('novaProfile') ?? '');
  const [plan, setPlan] = useState<any>(null);
  const [sel, setSel] = useState<{ ram: boolean; jvm: boolean; options: string[]; mods: string[] }>({ ram: true, jvm: true, options: [], mods: [] });
  const [snaps, setSnaps] = useState<any[]>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadSnaps = () => s && call('perf:snapshots', s.id).then(setSnaps);
  useEffect(() => { call('perf:profiles').then(setProfiles); sessionStorage.removeItem('novaProfile'); }, []);
  useEffect(() => { setPlan(null); loadSnaps(); }, [s?.id]);

  const build = async (id: string) => {
    if (!s) return;
    setProfile(id); setBusy('Analyzing hardware and checking mod compatibility…'); setErr(null); setMsg(null);
    try {
      const p = await call('perf:plan', s.id, id); setPlan(p);
      setSel({ ram: true, jvm: true, options: p.options.map((o: any) => o.key), mods: p.mods.filter((m: any) => m.status === 'install').map((m: any) => m.slug) });
    } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };
  useEffect(() => { if (profile && s && !plan) build(profile); }, [s?.id, profiles.length]);

  const optimize = async () => {
    if (!s) return;
    setBusy('Analyzing…');
    try { const a = await call('ai:analyze', s.id); await build(a.hardware.tier === 0 ? 'potato' : a.hardware.tier === 1 ? 'balanced' : 'maximum-fps'); } catch (e: any) { setErr(e.message); setBusy(''); }
  };
  const apply = async () => {
    setBusy('Applying…'); setErr(null);
    try {
      const r = await call('perf:apply', s!.id, profile, sel);
      setMsg(`Applied: ${r.applied.join(', ') || 'nothing'}.${r.failed.length ? ' Failed: ' + r.failed.join(' | ') : ''} Your original settings were saved and can be restored below.`);
      setPlan(null); await loadSnaps(); await ctx.refresh();
    } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };
  const toggle = (k: 'options' | 'mods', v: string) => setSel((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));

  if (!s) return <div className="page"><h1>Performance</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  const nothing = plan && !sel.ram && !sel.jvm && !sel.options.length && !sel.mods.length;

  return (
    <div className="page">
      <h1>Performance</h1>
      <div className="card hero"><div><h3>Optimize my Minecraft</h3><div className="muted small">Analyzes this PC and "{s.name}", then shows every change before anything is applied.</div></div>
        <button className="btn primary big" disabled={!!busy} onClick={optimize}>OPTIMIZE MY MINECRAFT</button></div>
      {busy && <div className="banner">{busy}</div>}
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}
      {err && <div className="banner error">{err}</div>}

      <h3>Profiles</h3>
      <div className="grid">{profiles.map((p) => (
        <button key={p.id} className={`card pick ${profile === p.id ? 'selected' : ''}`} disabled={!!busy} onClick={() => build(p.id)}><b>{p.name}</b><div className="muted small">{p.description}</div></button>
      ))}</div>

      {plan && (
        <div className="card">
          <h3>Proposed changes for {profiles.find((p) => p.id === profile)?.name}</h3>
          {plan.notes.map((n: string) => <div key={n} className="muted small">{n}</div>)}
          <label className="check"><input type="checkbox" checked={sel.ram} onChange={() => setSel({ ...sel, ram: !sel.ram })} />Memory: {plan.ram.from ? `${plan.ram.from} MB` : 'default'} → <b>{plan.ram.to} MB</b></label>
          <label className="check"><input type="checkbox" checked={sel.jvm} onChange={() => setSel({ ...sel, jvm: !sel.jvm })} />JVM arguments: <code>{plan.jvm.to}</code></label>
          {plan.options.length > 0 && <h4>Game settings</h4>}
          {plan.options.map((o: any) => <label key={o.key} className="check"><input type="checkbox" checked={sel.options.includes(o.key)} onChange={() => toggle('options', o.key)} />{o.key}: {o.from ?? 'not set'} → <b>{o.to}</b></label>)}
          {plan.mods.length > 0 && <h4>Mods (checked against Minecraft {s.mc_version} and Fabric)</h4>}
          {plan.mods.map((m: any) => m.status === 'install'
            ? <label key={m.slug} className="check"><input type="checkbox" checked={sel.mods.includes(m.slug)} onChange={() => toggle('mods', m.slug)} />Install {m.title} {m.versionNumber}{m.extras?.length ? <span className="muted small"> + {m.extras.join(', ')}</span> : ''}</label>
            : <div key={m.slug} className="small muted" style={{ paddingLeft: 26 }}>{m.status === 'present' ? `${m.title}: already installed` : `Skipped ${m.slug}: ${m.reason}`}</div>)}
          {plan.warnings.map((w: string) => <div key={w} className="banner error">{w}</div>)}
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={!!busy || nothing} onClick={apply}>Apply selected changes</button>
            <button className="btn" onClick={() => setPlan(null)}>Cancel</button>
          </div>
          <div className="muted small">Original memory, JVM arguments, options.txt and mods are saved first. Close Minecraft before applying. Results depend on your PC; NOVA does not claim a specific FPS gain.</div>
        </div>
      )}

      {snaps.length > 0 && (<div className="card"><h3>Restore points</h3>
        {snaps.map((x) => <div key={x.id} className="row"><span>{x.label} · {new Date(x.created_at).toLocaleString()}</span>
          <button className="btn small" onClick={async () => { if (!confirm('Restore the settings and mods from before this change?')) return; try { await call('perf:restore', x.id); setMsg('Restored.'); await loadSnaps(); await ctx.refresh(); } catch (e: any) { setErr(e.message); } }}>Restore</button></div>)}
      </div>)}
    </div>
  );
}
