import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function Diagnostics({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [reports, setReports] = useState<any[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [d, setD] = useState<any>(null);
  const [raw, setRaw] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { setD(null); setRaw(null); setCur(null); if (s) call<any[]>('diag:list', s.id).then((r) => { setReports(r); if (r[0]) open(r[0].name); }).catch((e) => setErr(e.message)); }, [s?.id]);
  const open = async (name: string) => { setCur(name); setRaw(null); setErr(null); try { setD(await call('diag:run', s!.id, name)); } catch (e: any) { setErr(e.message); } };

  if (!s) return <div className="page"><h1>Diagnostics</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  const copy = () => navigator.clipboard.writeText(`NOVA diagnostics for ${s.name} (Minecraft ${s.mc_version}, ${s.loader})\n${d.label}\nLast error: ${d.lastError ?? 'n/a'}\nPossible suspects: ${d.suspects.join(', ') || 'none'}\n\n${d.excerpt}`);
  return (
    <div className="page">
      <h1>Diagnostics</h1>
      <div className="muted">{s.name} · crash reports and the latest game log</div>
      {err && <div className="banner error">{err}</div>}
      <div className="split" style={{ gridTemplateColumns: '260px 1fr' }}>
        <div className="card">
          <h3>Reports</h3>
          {reports.length === 0 && <p className="muted small">No crash reports or logs yet.</p>}
          {reports.map((r) => <button key={r.name} className={`row link ${cur === r.name ? 'on' : ''}`} onClick={() => open(r.name)}><span className="small">{r.kind === 'log' ? 'Latest log' : r.name.replace('crash-', '').replace('-client.txt', '')}</span><span className="muted small">{new Date(r.mtime).toLocaleDateString()}</span></button>)}
        </div>
        <div className="list">
          {d && (<>
            <div className="card">
              <h3>{d.label}</h3>
              <div className="small muted">{d.caveat}</div>
              {d.description && <div className="small">Description: {d.description}</div>}
              {d.lastError && <div className="small">Last error: <code>{d.lastError}</code></div>}
              {d.requirements.map((r: string) => <div key={r} className="small warn">{r}</div>)}
              {d.suspects.length > 0 && <div className="small">Mods mentioned in the report (possible suspects, not confirmed): <b>{d.suspects.join(', ')}</b></div>}
              <h4>Next steps</h4>
              <ol className="small">{d.steps.map((x: string) => <li key={x}>{x}</li>)}</ol>
              <div className="actions"><button className="btn" onClick={copy}>Copy report</button><button className="btn" onClick={async () => setRaw(raw === null ? await call('diag:raw', s.id, d.file) : null)}>{raw === null ? 'Show full text' : 'Hide full text'}</button></div>
            </div>
            <h3>Relevant excerpt</h3>
            <pre className="console">{d.excerpt}</pre>
            {raw !== null && <pre className="console" style={{ height: 420 }}>{raw}</pre>}
          </>)}
        </div>
      </div>
    </div>
  );
}
