import { useEffect, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

type PType = 'mod' | 'resourcepack' | 'shader';
const TABS: [PType, string][] = [['mod', 'Mods'], ['resourcepack', 'Resource packs'], ['shader', 'Shaders']];
const SORTS: [string, string][] = [['relevance', 'Relevance'], ['downloads', 'Downloads'], ['updated', 'Recently updated'], ['newest', 'Newest']];
const plain = (md: string) => md.replace(/<[^>]*>/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_`>]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1800);
const fmt = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n));

export default function Modrinth({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [type, setType] = useState<PType>('mod');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [sort, setSort] = useState('downloads');
  const [onlyCompatible, setOnlyCompatible] = useState(true);
  const [hits, setHits] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(query), 350); return () => clearTimeout(t); }, [query]);
  const run = async (offset: number) => {
    setLoading(true); setErr(null);
    try {
      const r = await call('modrinth:search', { query: debounced, type, sort, offset, mc: onlyCompatible ? s?.mc_version : undefined, loader: onlyCompatible ? s?.loader : undefined });
      setHits(offset ? (h) => [...h, ...r.hits] : r.hits); setTotal(r.total);
    } catch (e: any) { setErr(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { run(0); }, [debounced, type, sort, onlyCompatible, s?.id]);

  return (
    <div className="page">
      <h1>Modrinth</h1>
      <div className="chips">{TABS.map(([id, l]) => <button key={id} className={`chip ${type === id ? 'on' : ''}`} onClick={() => setType(id)}>{l}</button>)}</div>
      <div className="inline">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${TABS.find((t) => t[0] === type)![1].toLowerCase()}`} />
        <select value={sort} onChange={(e) => setSort(e.target.value)}>{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      <label className="check"><input type="checkbox" checked={onlyCompatible} onChange={(e) => setOnlyCompatible(e.target.checked)} disabled={!s} />
        {s ? `Only show projects for Minecraft ${s.mc_version}${type === 'mod' ? ` on ${s.loader === 'fabric' ? 'Fabric' : 'Vanilla'}` : ''}` : 'Create an instance to filter by version'}</label>
      {err && <div className="banner error">{err}</div>}
      <div className="list">
        {hits.map((h) => (
          <button key={h.id} className="card proj" onClick={() => setOpen(h.id)}>
            {h.icon ? <img src={h.icon} alt="" loading="lazy" /> : <div className="ph" />}
            <div className="grow"><b>{h.title}</b> <span className="muted small">by {h.author}</span>
              <div className="muted small clamp">{h.description}</div></div>
            <div className="muted small right">{fmt(h.downloads)} downloads</div>
          </button>
        ))}
        {!loading && hits.length === 0 && !err && <div className="card empty"><p className="muted">No results. Try a different search or untick the version filter.</p></div>}
      </div>
      {hits.length < total && <button className="btn" disabled={loading} onClick={() => run(hits.length)}>{loading ? 'Loading…' : 'Load more'}</button>}
      {open && <Detail ctx={ctx} id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Detail({ ctx, id, onClose }: { ctx: Ctx; id: string; onClose: () => void }) {
  const s = ctx.selected;
  const [p, setP] = useState<any>(null);
  const [versions, setVersions] = useState<any[] | null>(null);
  const [vid, setVid] = useState('');
  const [plan, setPlan] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    call('modrinth:project', id).then((pr) => {
      setP(pr);
      if (s) call('modrinth:versions', s.id, id, pr.type).then((v) => { setVersions(v); setVid((v.find((x: any) => x.channel === 'release') ?? v[0])?.id ?? ''); }).catch((e) => setErr(e.message));
    }).catch((e) => setErr(e.message));
  }, [id]);

  const preview = async () => { setBusy(true); setErr(null); try { setPlan(await call('modrinth:plan', s!.id, id, vid)); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const install = async () => {
    setBusy(true); setErr(null);
    try { await call('modrinth:install', s!.id, id, vid); setMsg('Installed. A backup of your mods folder was saved first.'); setPlan(null); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="overlay" onClick={onClose}><div className="modal wide" onClick={(e) => e.stopPropagation()}>
      {!p ? <p className="muted">{err ?? 'Loading…'}</p> : (<>
        <div className="proj head">{p.icon && <img src={p.icon} alt="" />}<div className="grow"><h2>{p.title}</h2><div className="muted small">by {p.authors.join(', ') || 'unknown'} · {fmt(p.downloads)} downloads</div></div>
          <button className="btn" onClick={() => call('shell:open', `https://modrinth.com/${p.type}/${p.slug}`)}>Open on Modrinth</button></div>
        <p>{p.description}</p>
        {p.gallery.length > 0 && <div className="gallery">{p.gallery.map((g: string) => <img key={g} src={g} alt="" loading="lazy" />)}</div>}
        <pre className="body">{plain(p.body)}</pre>
        <div className="card">
          {!s ? <p className="muted">Create an instance first.</p> : versions === null ? <p className="muted">Checking versions for Minecraft {s.mc_version}…</p> :
            versions.length === 0 ? <p className="muted">No version of this project supports Minecraft {s.mc_version}{p.type === 'mod' ? ` on ${s.loader}` : ''}, so it cannot be installed into "{s.name}".</p> : (<>
              <label>Version for {s.name} (Minecraft {s.mc_version})
                <select value={vid} onChange={(e) => { setVid(e.target.value); setPlan(null); }}>{versions.map((v) => <option key={v.id} value={v.id}>{v.number} ({v.channel})</option>)}</select></label>
              {!plan && <button className="btn primary" disabled={busy} onClick={preview}>{busy ? 'Checking dependencies…' : 'Review install'}</button>}
              {plan && (<>
                <h3 style={{ marginTop: 12 }}>This will install</h3>
                {plan.items.map((i: any) => <div key={i.projectId} className="row"><span>{i.title} {i.versionNumber} <span className="muted small">{i.reason === 'dependency' ? '(required dependency)' : ''}</span></span><span className="muted small">{(i.size / 1024).toFixed(0)} KB</span></div>)}
                {plan.warnings.map((w: string) => <div key={w} className="banner error">{w}</div>)}
                <div className="actions"><button className="btn primary" disabled={busy} onClick={install}>{busy ? 'Installing…' : 'Install'}</button><button className="btn" onClick={() => setPlan(null)}>Cancel</button></div>
              </>)}
            </>)}
          {msg && <div className="banner">{msg}</div>}
          {err && <div className="banner error">{err}</div>}
        </div>
      </>)}
      <button className="btn" onClick={onClose}>Close</button>
    </div></div>
  );
}
