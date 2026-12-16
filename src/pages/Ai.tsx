import { useEffect, useRef, useState } from 'react';
import { call } from '../api';
import type { Ctx } from '../App';

const SUGGESTED = ['How do I get more FPS?', 'Why am I getting stutter?', 'How much RAM should I allocate?', 'Which mods should I install?', 'What settings should I use for PvP?', 'Why does Minecraft crash?'];
interface Msg { role: string; content: string; note?: string; profile?: string; pvpProfile?: string; source?: string }

export default function Ai({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<any>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { call<Msg[]>('ai:history').then(setMsgs); }, []);
  useEffect(() => { setAnalysis(null); if (s) call('ai:analyze', s.id).then(setAnalysis).catch(() => {}); }, [s?.id]);
  useEffect(() => { end.current?.scrollIntoView(); }, [msgs]);

  const send = async (q: string) => {
    if (!s || !q.trim() || busy) return;
    setText(''); setBusy(true); setMsgs((m) => [...m, { role: 'user', content: q }]);
    try { const r = await call('ai:ask', q, s.id, share); setMsgs((m) => [...m, { role: 'assistant', content: r.text, note: r.note, profile: r.profile, pvpProfile: r.pvpProfile, source: r.source }]); }
    catch (e: any) { setMsgs((m) => [...m, { role: 'assistant', content: e.message }]); } finally { setBusy(false); }
  };
  const sevClass = (v: string) => (v === 'issue' ? 'bad' : v === 'warn' ? 'warn' : 'muted');

  if (!s) return <div className="page"><h1>NOVA AI</h1><div className="card empty"><p className="muted">Create an instance first.</p></div></div>;
  return (
    <div className="page">
      <h1>NOVA AI</h1>
      <div className="split">
        <div className="card chat">
          <div className="msgs">
            {msgs.length === 0 && <p className="muted">Ask about FPS, stutter, RAM, mods, crashes or PvP settings. NOVA AI works without an internet AI provider using built-in rules. Add a provider in Settings for open-ended answers.</p>}
            {msgs.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
                {m.role === 'assistant' && (<div className="actions small-actions">
                  {m.source && <span className="muted small">{m.source === 'ai' ? 'AI provider' : 'Built-in rules'}</span>}
                  <button className="btn small" onClick={() => navigator.clipboard.writeText(m.content)}>Copy</button>
                  {m.pvpProfile && <button className="btn small primary" onClick={() => { sessionStorage.setItem('novaPvpProfile', m.pvpProfile!); ctx.go('profiles'); }}>Review recommended PvP profile</button>}
                  {m.profile && !m.pvpProfile && <button className="btn small primary" onClick={() => { sessionStorage.setItem('novaProfile', m.profile!); ctx.go('performance'); }}>Review recommended changes</button>}
                </div>)}
                {m.note && <div className="muted small">{m.note}</div>}
              </div>
            ))}
            {busy && <div className="muted small">Thinking…</div>}
            <div ref={end} />
          </div>
          <div className="chips">{SUGGESTED.map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>
          <div className="inline"><input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send(text)} placeholder="Ask NOVA AI" />
            <button className="btn primary" disabled={busy} onClick={() => send(text)}>Send</button>
            <button className="btn" onClick={async () => { await call('ai:clear'); setMsgs([]); }}>Clear</button></div>
          <label className="check"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />Let NOVA AI read this instance ({s.name}): settings, installed mods and logs. {ctx.settings.aiProvider !== 'none' && 'If on, this is sent to your AI provider.'}</label>
        </div>
        <div className="card">
          <h3>Analysis of {s.name}</h3>
          {!analysis ? <p className="muted">Analyzing…</p> : (<>
            <p className="small">{analysis.hardware.cpuModel} · {analysis.hardware.threads} threads · {Math.round(analysis.hardware.totalRamMb / 1024)} GB RAM · tier {analysis.hardware.tier + 1} of 3</p>
            {analysis.findings.map((f: any, i: number) => <div key={i} className="finding"><div className={`small ${sevClass(f.severity)}`}><b>{f.title}</b> <span className="muted">({f.evidence})</span></div><div className="muted small">{f.detail}</div></div>)}
            <p className="muted small">{analysis.note}</p>
            <button className="btn primary" onClick={() => ctx.go('performance')}>Optimize my Minecraft</button>
          </>)}
        </div>
      </div>
    </div>
  );
}
