import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

export default function Screenshots({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; items: any[] }>({ total: 0, items: [] });
  const [open, setOpen] = useState<{ name: string; src: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = async (p = page) => { if (!s) return; setLoading(true); try { setData(await call('shots:list', s.id, p)); } catch (e: any) { setErr(e.message); } finally { setLoading(false); } };
  useEffect(() => { setPage(0); load(0); }, [s?.id]);
  useEffect(() => { load(page); }, [page]);

  if (!s) return <div className="page"><h1>Screenshots</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  const pages = Math.max(1, Math.ceil(data.total / 24));
  return (
    <div className="page">
      <h1>Screenshots</h1>
      <div className="muted">{s.name} · {data.total} screenshot(s). Take them in game with F2.</div>
      {err && <div className="banner error">{err}</div>}
      {loading && <p className="muted">Loading…</p>}
      <div className="tiles">
        {data.items.map((i) => (
          <button key={i.name} className="card shot" onClick={async () => setOpen({ name: i.name, src: await call('shots:full', s.id, i.name) })}>
            {i.thumb ? <img src={i.thumb} alt="" /> : <div style={{ aspectRatio: '16/9' }} />}
            <div className="small">{new Date(i.mtime).toLocaleString()}</div>
          </button>
        ))}
      </div>
      {data.total === 0 && !loading && <div className="card empty"><p className="muted">No screenshots yet.</p></div>}
      {pages > 1 && <div className="actions"><button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span className="muted small" style={{ alignSelf: 'center' }}>Page {page + 1} of {pages}</span><button className="btn" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
      {open && (
        <div className="overlay" onClick={() => setOpen(null)}><div className="modal wide" onClick={(e) => e.stopPropagation()}>
          <img className="big" src={open.src} alt="" />
          <div className="muted small">{open.name}</div>
          <div className="actions">
            <button className="btn" onClick={() => call('shots:open', s.id, open.name)}>Open</button>
            <button className="btn" onClick={() => call('shots:reveal', s.id, open.name)}>Show in folder</button>
            <button className="btn danger" onClick={() => confirm('Move this screenshot to the Recycle Bin?') && call('shots:delete', s.id, open.name).then(() => { setOpen(null); load(); })}>Delete</button>
            <button className="btn" onClick={() => setOpen(null)}>Close</button>
          </div>
        </div></div>
      )}
    </div>
  );
}
