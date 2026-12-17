import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function GameSettings({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [items, setItems] = useState<any[]>([]);
  const [vals, setVals] = useState<Record<string, string | number | boolean>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => { if (!s) return; const l = await call<any[]>('gamesettings:get', s.id); setItems(l); setVals(Object.fromEntries(l.map((i) => [i.key, i.value]))); };
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [s?.id]);

  if (!s) return <div className="page"><h1>Game Settings</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  const changed = items.filter((i) => vals[i.key] !== i.value);
  const save = async () => { setErr(null); try { await call('gamesettings:set', s.id, Object.fromEntries(changed.map((i) => [i.key, vals[i.key]]))); setMsg(`Saved ${changed.length} setting(s) to ${s.name}.`); await load(); } catch (e: any) { setErr(e.message); } };

  return (
    <div className="page">
      <h1>Game Settings</h1>
      <div className="muted">{s.name}. Edit Minecraft's options without opening the game. Close Minecraft before saving.</div>
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}
      {err && <div className="banner error">{err}</div>}
      <div className="card">
        <div className="form">
          {items.map((i) => (
            <label key={i.key}>{i.label}{i.type === 'number' ? `: ${vals[i.key]}` : ''}
              {i.type === 'number' && <input className="range" type="range" min={i.min} max={i.max} step={i.step} value={Number(vals[i.key])} onChange={(e) => setVals({ ...vals, [i.key]: Number(e.target.value) })} />}
              {i.type === 'enum' && <select value={String(vals[i.key])} onChange={(e) => setVals({ ...vals, [i.key]: e.target.value })}>{i.options.map(([v, l]: string[]) => <option key={v} value={v}>{l}</option>)}</select>}
              {i.type === 'bool' && <input type="checkbox" style={{ width: 20, height: 20 }} checked={!!vals[i.key]} onChange={(e) => setVals({ ...vals, [i.key]: e.target.checked })} />}
            </label>
          ))}
        </div>
        <div className="actions"><button className="btn primary" disabled={!changed.length} onClick={save}>Save {changed.length ? `(${changed.length} changed)` : ''}</button>
          <button className="btn" disabled={!changed.length} onClick={load}>Discard</button></div>
        <div className="muted small" style={{ marginTop: 8 }}>For presets that change many settings at once, use Performance or PvP Profiles. They save a restore point first.</div>
      </div>
    </div>
  );
}
