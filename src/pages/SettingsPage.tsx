import { useEffect, useState } from 'react';
import { call, JavaInfo } from '../api';
import type { Ctx } from '../App';

const THEMES = [['liquid-glass', 'Liquid Glass'], ['nova-purple', 'Nova Purple'], ['midnight-blue', 'Midnight Blue'], ['crimson', 'Crimson'], ['emerald', 'Emerald'], ['monochrome', 'Monochrome'], ['amoled', 'AMOLED Black']];
const mb = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : (n / 1048576).toFixed(0) + ' MB');

export default function SettingsPage({ ctx }: { ctx: Ctx }) {
  const { settings: s, saveSettings } = ctx;
  const [javas, setJavas] = useState<JavaInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [clientId, setClientId] = useState(s.azureClientId);
  const [ram, setRam] = useState(String(s.defaultRamMb || ''));
  const [jvm, setJvm] = useState(s.defaultJvmArgs);
  const [usage, setUsage] = useState<any>(null);
  const [measuring, setMeasuring] = useState(false);
  const [builtin, setBuiltin] = useState(false);
  const [aiKey, setAiKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  useEffect(() => { call<boolean>('ai:hasKey').then(setHasKey); call<boolean>('auth:builtin').then(setBuiltin); }, []);

  const loadJava = () => call<JavaInfo[]>('java:list').then(setJavas);
  useEffect(() => { loadJava(); }, []);

  return (
    <div className="page">
      <h1>Settings</h1>
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}

      <div className="card">
        <h3>Appearance</h3>
        <div className="chips">{THEMES.map(([id, label]) => <button key={id} className={`chip ${s.theme === id ? 'on' : ''}`} onClick={() => saveSettings({ theme: id })}>{label}</button>)}</div>
        <div className="inline" style={{ alignItems: 'center', marginTop: 12 }}>
          <span className="small muted">Accent color</span>
          <input className="swatch" type="color" value={s.accent || '#8b5cf6'} onChange={(e) => saveSettings({ accent: e.target.value })} />
          {s.accent && <button className="btn small" onClick={() => saveSettings({ accent: '' })}>Reset</button>}
          <span className="small muted" style={{ marginLeft: 16 }}>Background</span>
          <button className="btn small" onClick={() => call('bg:pick').then(ctx.refreshBg).catch((e) => setMsg(e.message))}>Choose image</button>
          {ctx.hasBg && <button className="btn small" onClick={() => call('bg:clear').then(ctx.refreshBg)}>Remove</button>}
        </div>
      </div>

      <div className="card">
        <h3>Launcher behavior</h3>
        <div className="form">
          <label>When I close the window<select value={s.closeBehavior} onChange={(e) => saveSettings({ closeBehavior: e.target.value as any })}><option value="quit">Quit NOVA</option><option value="tray">Keep running in the system tray</option></select></label>
        </div>
        <label className="check"><input type="checkbox" checked={s.closeOnLaunch} onChange={(e) => saveSettings({ closeOnLaunch: e.target.checked })} />Minimize NOVA when the game starts</label>
      </div>

      <div className="card">
        <h3>Microsoft account</h3>
        {builtin ? <p className="muted small">Sign-in is built into this version of NOVA. Click the button and pick your Microsoft account in the browser.</p>
          : <p className="banner error small">This build has no Mojang-approved app ID, so Microsoft sign-in cannot finish yet. See the README, "Microsoft sign-in".</p>}
        {ctx.accounts.map((a) => (
          <div key={a.uuid} className="row"><span>{a.name}{a.active ? ' (active)' : ''}</span>
            <span className="actions">{!a.active && <button className="btn small" onClick={() => call('auth:select', a.uuid).then(ctx.refresh)}>Use</button>}
              <button className="btn small danger" onClick={() => call('auth:logout', a.uuid).then(ctx.refresh)}>Sign out</button></span></div>
        ))}
        <div className="actions"><button className="btn primary" onClick={() => ctx.signIn(ctx.accounts.length ? 'pick' : 'browser')} disabled={ctx.signingIn}>{ctx.accounts.length ? 'Add another account' : 'Sign in with Microsoft'}</button>
          <button className="btn" onClick={() => ctx.signIn('device')} disabled={ctx.signingIn}>Sign in with a code instead</button></div>
        <details style={{ marginTop: 10 }}><summary className="small muted">Advanced: use my own Azure app (client) ID</summary>
          <div className="inline"><input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" />
            <button className="btn" onClick={() => saveSettings({ azureClientId: clientId.trim() }).then(() => setMsg('Saved.'))}>Save</button></div></details>
      </div>

      <div className="card">
        <h3>Java</h3>
        {javas.length === 0 && <p className="muted">No Java found.</p>}
        {javas.map((j) => (
          <div key={j.path + j.version} className="row"><span>Java {j.major} <span className="muted small">({j.version}{j.managed ? ', managed by NOVA' : ''})</span><div className="muted small">{j.path}</div></span>
            <button className={`btn small ${s.defaultJavaPath === j.path ? 'primary' : ''}`} onClick={() => saveSettings({ defaultJavaPath: s.defaultJavaPath === j.path ? '' : j.path })}>{s.defaultJavaPath === j.path ? 'Default' : 'Set default'}</button></div>
        ))}
        <p className="muted small">Minecraft 1.21.x needs Java 21. NOVA picks a matching Java automatically.</p>
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await call('java:install', 21); await loadJava(); setMsg('Java 21 installed.'); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); } }}>
          {busy ? 'Downloading Java 21…' : 'Install Java 21'}
        </button>
      </div>

      <div className="card">
        <h3>NOVA AI provider</h3>
        <p className="muted small">Optional. Without it, NOVA AI answers with its built-in rules. Your key is encrypted on this PC and is never sent to the interface.</p>
        <div className="form">
          <label>Provider<select value={s.aiProvider} onChange={(e) => saveSettings({ aiProvider: e.target.value as any, aiModel: e.target.value === 'openai' ? 'gpt-4o-mini' : 'claude-sonnet-5-5' })}>
            <option value="none">None (built-in rules)</option><option value="anthropic">Anthropic</option><option value="openai">OpenAI-compatible</option></select></label>
          <label>Model<input value={s.aiModel} onChange={(e) => saveSettings({ aiModel: e.target.value })} /></label>
          {s.aiProvider === 'openai' && <label>Base URL (HTTPS)<input value={s.aiBaseUrl} onChange={(e) => saveSettings({ aiBaseUrl: e.target.value })} /></label>}
        </div>
        <div className="inline"><input type="password" value={aiKey} onChange={(e) => setAiKey(e.target.value)} placeholder={hasKey ? 'A key is saved. Paste a new one to replace it' : 'API key'} />
          <button className="btn" onClick={async () => { await call('ai:setKey', aiKey); setHasKey(!!aiKey); setAiKey(''); setMsg('Key saved.'); }}>Save key</button>
          {hasKey && <button className="btn danger" onClick={async () => { await call('ai:setKey', ''); setHasKey(false); setMsg('Key removed.'); }}>Remove</button>}</div>
      </div>

      <div className="card">
        <h3>Automatic backups</h3>
        <div className="form">
          <label>Back up every<select value={s.autoBackupHours} onChange={(e) => saveSettings({ autoBackupHours: Number(e.target.value) })}>
            <option value={0}>Never</option><option value={6}>6 hours</option><option value={24}>Day</option><option value={168}>Week</option></select></label>
          <label>Keep the latest<select value={s.backupKeep} onChange={(e) => saveSettings({ backupKeep: Number(e.target.value) })}>{[3, 5, 10, 20].map((n) => <option key={n} value={n}>{n} automatic backups</option>)}</select></label>
        </div>
        <label className="check"><input type="checkbox" checked={s.autoBackupSaves} onChange={(e) => saveSettings({ autoBackupSaves: e.target.checked })} />Include worlds (can use a lot of disk space)</label>
        <div className="muted small">Backups run while NOVA is open and skip instances that are running.</div>
      </div>

      <div className="card">
        <h3>Storage</h3>
        <button className="btn" disabled={measuring} onClick={() => { setMeasuring(true); call('storage:usage').then(setUsage).finally(() => setMeasuring(false)); }}>{measuring ? 'Measuring…' : usage ? 'Measure again' : 'Measure storage'}</button>
        {usage && (<div style={{ marginTop: 10 }}>
          <div className="stat"><span>Minecraft versions</span><span /><span>{mb(usage.versions)}</span></div>
          <div className="stat"><span>Libraries</span><span /><span>{mb(usage.libraries)}</span></div>
          <div className="stat"><span>Assets</span><span /><span>{mb(usage.assets)}</span></div>
          <div className="stat"><span>Java runtimes</span><span /><span>{mb(usage.java)}</span></div>
          {usage.instances.map((i: any) => (<div key={i.id} className="small" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}><b>{i.name}</b> · {mb(i.total)}
            <div className="muted">mods {mb(i.mods)} · worlds {mb(i.saves)} · screenshots {mb(i.screenshots)} · packs {mb(i.packs)} · backups {mb(i.backups)}</div></div>))}
        </div>)}
      </div>

      <div className="card">
        <h3>Minecraft defaults</h3>
        <div className="form">
          <label>Default RAM (MB, empty = recommended for this PC)<input value={ram} onChange={(e) => setRam(e.target.value.replace(/\D/g, ''))} /></label>
          <label>Extra JVM arguments<input value={jvm} onChange={(e) => setJvm(e.target.value)} placeholder="-XX:+UseG1GC" /></label>
        </div>
        <button className="btn" onClick={() => saveSettings({ defaultRamMb: Number(ram) || 0, defaultJvmArgs: jvm }).then(() => setMsg('Saved.'))}>Save</button>
      </div>
    </div>
  );
}
