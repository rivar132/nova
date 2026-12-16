import { useEffect, useRef, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

interface El { enabled: boolean; x: number; y: number; scale: number; color: string; bg: boolean; bgColor: string; bgOpacity: number; border: boolean; borderColor: string; shadow: boolean; padding: number }
interface Cfg { version: 1; theme: string; editorKey: number; lineSpacing: number; elements: Record<string, El>; crosshair: { enabled: boolean; style: string; size: number; gap: number; thickness: number; color: string; outline: boolean } }

const LABELS: Record<string, string> = { fps: 'FPS', avgfps: 'Average FPS', frametime: 'Frame time', ping: 'Ping', memory: 'Memory', cpu: 'CPU', cps: 'CPS', keystrokes: 'Keystrokes', sprint: 'Sprint', sneak: 'Sneak', armor: 'Armor', weapon: 'Weapon', potions: 'Potion effects', coords: 'Coordinates', direction: 'Direction', biome: 'Biome', dimension: 'Dimension', time: 'In-game time', speed: 'Speed', health: 'Health', hunger: 'Hunger', cooldown: 'Attack cooldown', target: 'Target info' };
const SAMPLE: Record<string, string[]> = { fps: ['FPS: 247'], avgfps: ['Avg FPS: 241'], frametime: ['Frame: 4.1 ms'], ping: ['Ping: 32 ms'], memory: ['Mem: 1840 / 4096 MB'], cpu: ['CPU: 23%'], cps: ['CPS: 8 | 3'], sprint: ['Sprinting'], sneak: ['Standing'], weapon: ['Diamond Sword 87%'],
  potions: ['Speed 2  1:12', 'Strength 1  0:45'], coords: ['XYZ: 124.3 / 64.0 / -88.7'], direction: ['North (-178)'], biome: ['Biome: plains'], dimension: ['Dim: overworld'], time: ['Time: 14:20'], speed: ['Speed: 5.6 b/s'], health: ['HP: 20.0 +4.0'], hunger: ['Food: 20'], target: ['Steve', '18.0 / 20.0 HP  3.2m'] };
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

function Body({ id, e }: { id: string; e: El }) {
  if (id === 'keystrokes') {
    const k = (l: string, w = 20, h = 20) => <div style={{ width: w, height: h, background: e.bg ? rgba(e.bgColor, e.bgOpacity) : 'transparent', border: e.border ? `1px solid ${e.borderColor}` : 'none', display: 'grid', placeItems: 'center', fontSize: 11 }}>{l}</div>;
    return <div style={{ display: 'grid', gap: 2, width: 64 }}><div style={{ display: 'flex', justifyContent: 'center' }}>{k('W')}</div><div style={{ display: 'flex', gap: 2 }}>{k('A')}{k('S')}{k('D')}</div><div style={{ display: 'flex', gap: 2 }}>{k('L 8', 31)}{k('R 3', 31)}</div>{k('—', 64, 12)}</div>;
  }
  if (id === 'armor') return <div style={{ display: 'grid', gap: 2 }}>{['H', 'C', 'L', 'B'].map((x) => <div key={x} style={{ display: 'flex', gap: 4, alignItems: 'center' }}><span style={{ width: 16, height: 16, background: '#7dd3fc', display: 'inline-block', borderRadius: 3 }} />94%</div>)}</div>;
  if (id === 'cooldown') return <div style={{ width: 38, height: 5, background: 'rgba(255,255,255,.2)' }}><div style={{ width: '70%', height: '100%', background: e.color }} /></div>;
  return <>{(SAMPLE[id] ?? [id]).join('\n')}</>;
}

export default function Hud({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [themes, setThemes] = useState<{ id: string; name: string }[]>([]);
  const [status, setStatus] = useState<any>(null);
  const [sel, setSel] = useState<string>('fps');
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const [w, setW] = useState(800);

  const load = async () => { if (!s) return; setCfg(await call('hud:get', s.id)); setStatus(await call('hud:status', s.id)); setDirty(false); };
  useEffect(() => { call('hud:themes').then(setThemes); }, []);
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [s?.id]);
  useEffect(() => { const ro = new ResizeObserver(() => box.current && setW(box.current.clientWidth)); if (box.current) ro.observe(box.current); return () => ro.disconnect(); }, [cfg !== null]);

  if (!s) return <div className="page"><h1>PvP HUD</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  if (!cfg) return <div className="page"><h1>PvP HUD</h1><p className="muted">{err ?? 'Loading…'}</p></div>;

  const upd = (id: string, patch: Partial<El>) => { setCfg({ ...cfg, elements: { ...cfg.elements, [id]: { ...cfg.elements[id], ...patch } } }); setDirty(true); };
  const run = async (fn: () => Promise<any>, ok?: string) => { setBusy(true); setErr(null); try { await fn(); if (ok) setMsg(ok); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const e = cfg.elements[sel];
  const font = 24 * (w / 1920);

  const onDown = (id: string) => (ev: React.PointerEvent) => { (ev.target as HTMLElement).setPointerCapture(ev.pointerId); setSel(id); drag.current = { id, sx: ev.clientX, sy: ev.clientY, ox: cfg.elements[id].x, oy: cfg.elements[id].y }; };
  const onMove = (ev: React.PointerEvent) => {
    const d = drag.current; if (!d || !box.current) return;
    const r = box.current.getBoundingClientRect();
    upd(d.id, { x: Math.min(1, Math.max(0, d.ox + (ev.clientX - d.sx) / r.width)), y: Math.min(1, Math.max(0, d.oy + (ev.clientY - d.sy) / r.height)) });
  };

  return (
    <div className="page">
      <h1>PvP HUD</h1>
      <div className="card hero">
        <div>
          <b>Companion mod</b>
          <div className="muted small">{!status?.fabric ? 'Needs a Fabric instance.' : status.installed ? `Installed: version ${status.installed.version}${status.upToDate ? ' (up to date)' : status.bundled ? ` · update to ${status.bundled} available` : ''}` : 'Not installed in this instance.'}
            {status && !status.bundled && status.fabric && ' · This NOVA build does not include the mod yet (see README: Building the HUD mod).'}</div>
        </div>
        <button className="btn primary" disabled={busy || !status?.fabric || !status?.bundled || (status.installed && status.upToDate)} onClick={() => run(async () => { const r = await call('hud:install', s.id); setStatus(await call('hud:status', s.id)); setMsg(`HUD mod ${r.version} installed in "${s.name}".`); })}>
          {status?.installed ? 'Update HUD mod' : 'Install HUD mod'}</button>
      </div>
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}
      {err && <div className="banner error">{err}</div>}

      <div className="inline">
        <select value={cfg.theme} onChange={async (ev) => { if (dirty && !confirm('Replace your unsaved changes with this theme?')) return; setCfg(await call('hud:theme', ev.target.value)); setDirty(true); }}>
          {!themes.some((t) => t.id === cfg.theme) && <option value={cfg.theme}>Custom</option>}
          {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="btn primary" disabled={busy || !dirty} onClick={() => run(async () => { setCfg(await call('hud:set', s.id, cfg)); setDirty(false); }, 'Saved. The game picks this up within a second, even while running.')}>Save to {s.name}</button>
        <button className="btn" disabled={!dirty} onClick={() => load()}>Discard</button>
        <button className="btn" onClick={() => run(async () => { const c = await call('hud:import'); if (c) { setCfg(c); setDirty(true); setMsg('Layout loaded. Review it, then Save.'); } })}>Import</button>
        <button className="btn" onClick={() => run(() => call('hud:export', cfg), 'Exported.')}>Export</button>
      </div>

      <div className="card">
        <div className="muted small" style={{ marginBottom: 8 }}>Drag elements to place them. Positions are relative to the screen, so the layout works at any resolution. Preview assumes GUI scale 3. In game, press Right Shift for the live editor.</div>
        <div className="preview" ref={box} onPointerMove={onMove} onPointerUp={() => { drag.current = null; }}>
          {Object.entries(cfg.elements).filter(([, v]) => v.enabled).map(([id, v]) => (
            <div key={id} className={`pv ${sel === id ? 'sel' : ''}`} onPointerDown={onDown(id)}
              style={{ left: `${v.x * 100}%`, top: `${v.y * 100}%`, fontSize: font * v.scale, color: v.color, padding: v.padding * (w / 1920) * 3 * v.scale,
                background: id === 'keystrokes' ? 'none' : v.bg ? rgba(v.bgColor, v.bgOpacity) : 'transparent', border: v.border && id !== 'keystrokes' ? `1px solid ${v.borderColor}` : '1px solid transparent', textShadow: v.shadow ? '1px 1px 0 rgba(0,0,0,.6)' : 'none' }}>
              <Body id={id} e={v} />
            </div>
          ))}
          {cfg.crosshair.enabled && <div className="xh" style={{ color: cfg.crosshair.color, fontSize: 14 * (w / 800) }}>{cfg.crosshair.style === 'dot' ? '•' : '+'}</div>}
        </div>
      </div>

      <div className="split">
        <div className="card">
          <h3>Elements</h3>
          <div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' }}>
            {Object.keys(LABELS).map((id) => (
              <label key={id} className="check" style={{ fontWeight: sel === id ? 700 : 400 }}>
                <input type="checkbox" checked={cfg.elements[id].enabled} onChange={(ev) => { upd(id, { enabled: ev.target.checked }); setSel(id); }} />
                <span onClick={() => setSel(id)}>{LABELS[id]}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>{LABELS[sel]}</h3>
          <div className="form">
            <label>Size {e.scale.toFixed(1)}×<input className="range" type="range" min="0.5" max="3" step="0.1" value={e.scale} onChange={(ev) => upd(sel, { scale: +ev.target.value })} /></label>
            <label>Text color<input className="swatch" type="color" value={e.color} onChange={(ev) => upd(sel, { color: ev.target.value })} /></label>
            <label>Background opacity {Math.round(e.bgOpacity * 100)}%<input className="range" type="range" min="0" max="1" step="0.05" value={e.bgOpacity} onChange={(ev) => upd(sel, { bgOpacity: +ev.target.value })} /></label>
            <label>Background color<input className="swatch" type="color" value={e.bgColor} onChange={(ev) => upd(sel, { bgColor: ev.target.value })} /></label>
            <label>Border color<input className="swatch" type="color" value={e.borderColor} onChange={(ev) => upd(sel, { borderColor: ev.target.value })} /></label>
            <label>Padding {e.padding}<input className="range" type="range" min="0" max="12" step="1" value={e.padding} onChange={(ev) => upd(sel, { padding: +ev.target.value })} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={e.bg} onChange={(ev) => upd(sel, { bg: ev.target.checked })} />Background</label>
          <label className="check"><input type="checkbox" checked={e.border} onChange={(ev) => upd(sel, { border: ev.target.checked })} />Border</label>
          <label className="check"><input type="checkbox" checked={e.shadow} onChange={(ev) => upd(sel, { shadow: ev.target.checked })} />Text shadow</label>
          <h3 style={{ marginTop: 14 }}>Crosshair</h3>
          <label className="check"><input type="checkbox" checked={cfg.crosshair.enabled} onChange={(ev) => { setCfg({ ...cfg, crosshair: { ...cfg.crosshair, enabled: ev.target.checked } }); setDirty(true); }} />Draw a custom crosshair on top of the vanilla one</label>
          {cfg.crosshair.enabled && <div className="form">
            <label>Style<select value={cfg.crosshair.style} onChange={(ev) => { setCfg({ ...cfg, crosshair: { ...cfg.crosshair, style: ev.target.value } }); setDirty(true); }}><option value="plus">Plus</option><option value="cross">T-shape</option><option value="dot">Dot</option></select></label>
            <label>Color<input className="swatch" type="color" value={cfg.crosshair.color} onChange={(ev) => { setCfg({ ...cfg, crosshair: { ...cfg.crosshair, color: ev.target.value } }); setDirty(true); }} /></label>
            <label>Size {cfg.crosshair.size}<input className="range" type="range" min="1" max="20" value={cfg.crosshair.size} onChange={(ev) => { setCfg({ ...cfg, crosshair: { ...cfg.crosshair, size: +ev.target.value } }); setDirty(true); }} /></label>
            <label>Gap {cfg.crosshair.gap}<input className="range" type="range" min="0" max="12" value={cfg.crosshair.gap} onChange={(ev) => { setCfg({ ...cfg, crosshair: { ...cfg.crosshair, gap: +ev.target.value } }); setDirty(true); }} /></label>
          </div>}
        </div>
      </div>
    </div>
  );
}
