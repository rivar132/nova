import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function Packs({ ctx, kind }: { ctx: Ctx; kind: 'resourcepack' | 'shader' }) {
  const s = ctx.selected;
  const [packs, setPacks] = useState<any[]>([]);
  const [shader, setShader] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const isRes = kind === 'resourcepack';

  const load = async () => { if (!s) return; if (isRes) setPacks(await call('packs:list', s.id)); else setShader(await call('shaders:list', s.id)); };
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [s?.id, kind]);
  const act = async (fn: () => Promise<any>, ok?: string) => { setErr(null); try { await fn(); if (ok) setMsg(ok); await load(); } catch (e: any) { setErr(e.message); } };

  if (!s) return <div className="page"><h1>{isRes ? 'Resource Packs' : 'Shaders'}</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  const items: any[] = isRes ? packs : shader?.packs ?? [];
  const importPacks = () => act(async () => { const r = await call('packs:import', s.id, kind); setMsg(`${r.added.length ? 'Added ' + r.added.join(', ') + '. ' : ''}${r.errors.join(' ')}`); });

  return (
    <div className="page">
      <h1>{isRes ? 'Resource Packs' : 'Shaders'}</h1>
      <div className="muted">{s.name} · Minecraft {s.mc_version}</div>
      {!isRes && shader?.irisNote && <div className="banner error">{shader.irisNote} {s.loader === 'fabric' && <button className="btn small" onClick={() => ctx.go('modrinth')}>Browse Modrinth</button>}</div>}
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}
      {err && <div className="banner error">{err}</div>}
      <div className="actions">
        <button className="btn primary" onClick={importPacks}>Import .zip</button>
        <button className="btn" onClick={() => call('packs:openFolder', s.id, kind)}>Open folder</button>
        <button className="btn" onClick={() => ctx.go('modrinth')}>Find more on Modrinth</button>
        {!isRes && shader?.packs.some((p: any) => p.enabled) && <button className="btn" onClick={() => act(() => call('shaders:set', s.id, null), 'Shaders turned off.')}>Turn shaders off</button>}
      </div>
      {isRes && <div className="muted small">Enabled packs are listed first. The top one has the highest priority.</div>}
      <div className="list">
        {items.map((p, i) => (
          <div key={p.file} className="card row-card">
            <div className="grow">
              <b>{p.file}</b> {p.enabled && <span className="tag">{isRes ? `Enabled · priority ${items.filter((x) => x.enabled).length - items.filter((x) => x.enabled).findIndex((x) => x.file === p.file)}` : 'In use'}</span>}
              {isRes && p.description && <div className="muted small">{p.description}</div>}
              <div className="muted small">{p.size ? `${(p.size / 1048576).toFixed(1)} MB` : 'folder'}</div>
              {p.warnings.map((w: string) => <div key={w} className="small warn">{w}</div>)}
            </div>
            <div className="actions">
              {isRes ? (<>
                {p.enabled && <><button className="btn small" disabled={i === 0 || !items[i - 1].enabled} onClick={() => act(() => call('packs:move', s.id, p.file, 1))}>Up</button>
                  <button className="btn small" disabled={i + 1 >= items.length || !items[i + 1].enabled} onClick={() => act(() => call('packs:move', s.id, p.file, -1))}>Down</button></>}
                <button className="btn small" onClick={() => act(() => call('packs:enable', s.id, p.file, !p.enabled))}>{p.enabled ? 'Disable' : 'Enable'}</button>
              </>) : <button className="btn small" disabled={!shader?.iris} onClick={() => act(() => call('shaders:set', s.id, p.file), `Using ${p.file}.`)}>{p.enabled ? 'In use' : 'Use'}</button>}
              <button className="btn small danger" onClick={() => confirm(`Delete ${p.file} from this instance?`) && act(() => call('packs:delete', s.id, kind, p.file))}>Delete</button>
            </div>
          </div>
        ))}
        {items.length === 0 && <div className="card empty"><p className="muted">Nothing here yet. Import a .zip or find packs on Modrinth.</p></div>}
      </div>
    </div>
  );
}
