import { useEffect, useRef, useState } from 'react';
import { call, on } from '../api';
import type { Ctx } from '../App';

export default function Play({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [progress, setProgress] = useState<{ stage: string; done: number; total: number } | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [exit, setExit] = useState<{ code: number | null; hint: string | null; crash: string | null } | null>(null);
  const [crashText, setCrashText] = useState<string | null>(null);
  const logRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!s) return;
    call<boolean>('game:running', s.id).then(setRunning);
    const offs = [
      on('install:progress', (d) => d.id === s.id && setProgress(d)),
      on('game:log', (d) => d.id === s.id && setLines((l) => [...l.slice(-1500), d.line])),
      on('game:started', (d) => d.id === s.id && setRunning(true)),
      on('game:exit', (d) => { if (d.id !== s.id) return; setRunning(false); setExit({ code: d.code, hint: d.hint, crash: d.crashReport }); ctx.refresh(); })
    ];
    return () => offs.forEach((o) => o());
  }, [s?.id]);
  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight); }, [lines]);

  if (!s) return <div className="page"><h1>Play</h1><div className="card empty"><p className="muted">Create an instance first.</p><button className="btn primary" onClick={() => ctx.go('instances')}>Go to Instances</button></div></div>;

  const run = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); } catch (e: any) { setErr(e.message); } };
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const installing = progress !== null && progress.stage !== 'Done';

  return (
    <div className="page">
      <h1>Play</h1>
      <div className="card hero">
        <div>
          <select value={s.id} onChange={(e) => { ctx.select(e.target.value); setLines([]); setExit(null); }}>
            {ctx.instances.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <div className="muted" style={{ marginTop: 8 }}>Minecraft {s.mc_version} · {s.loader === 'fabric' ? `Fabric ${s.loader_version}` : 'Vanilla'}</div>
          {!ctx.account && <div className="muted small">Sign in with Microsoft to launch.</div>}
        </div>
        <div className="actions">
          {!s.installed && !installing && <button className="btn primary big" onClick={() => run(async () => { setProgress({ stage: 'Starting', done: 0, total: 1 }); try { await call('instances:install', s.id); await ctx.refresh(); } finally { setProgress(null); } })}>Install</button>}
          {installing && <button className="btn big" onClick={() => call('instances:cancelInstall', s.id)}>Cancel</button>}
          {s.installed === 1 && !running && <button className="btn primary big" disabled={!ctx.account} onClick={() => run(async () => { setLines([]); setExit(null); setCrashText(null); await call('game:launch', s.id); })}>Launch</button>}
          {running && <button className="btn danger big" onClick={() => call('game:stop', s.id)}>Close game</button>}
          <button className="btn" onClick={() => call('instances:openFolder', s.id)}>Open folder</button>
        </div>
      </div>
      {installing && (
        <div className="card">
          <div className="small">{progress!.stage}{progress!.total > 1 ? ` · ${progress!.done}/${progress!.total}` : ''}</div>
          <div className="bar"><div style={{ width: `${pct}%` }} /></div>
        </div>
      )}
      {err && <div className="banner error">{err}</div>}
      {exit && exit.code !== 0 && (
        <div className="banner error">
          Minecraft exited with code {String(exit.code)}. {exit.hint}
          {exit.crash && <> <button className="btn small" onClick={() => call<string>('crash:read', exit.crash!).then(setCrashText).catch((e) => setErr(e.message))}>View crash report</button></>}
        </div>
      )}
      {crashText && <pre className="console">{crashText}</pre>}
      <h3>Game output</h3>
      <pre className="console" ref={logRef}>{lines.length ? lines.join('\n') : 'Game output appears here after launch.'}</pre>
    </div>
  );
}
