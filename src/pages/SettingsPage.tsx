import { useEffect, useState } from 'react';
import { call, JavaInfo } from '../api';
import type { Ctx } from '../App';

const THEMES = [['nova-purple', 'Nova Purple'], ['midnight-blue', 'Midnight Blue'], ['emerald', 'Emerald'], ['amoled', 'AMOLED Black']];

export default function SettingsPage({ ctx }: { ctx: Ctx }) {
  const { settings: s, saveSettings } = ctx;
  const [javas, setJavas] = useState<JavaInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [clientId, setClientId] = useState(s.azureClientId);
  const [ram, setRam] = useState(String(s.defaultRamMb || ''));
  const [jvm, setJvm] = useState(s.defaultJvmArgs);
  const [aiKey, setAiKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  useEffect(() => { call<boolean>('ai:hasKey').then(setHasKey); }, []);

  const loadJava = () => call<JavaInfo[]>('java:list').then(setJavas);
  useEffect(() => { loadJava(); }, []);

  return (
    <div className="page">
      <h1>Settings</h1>
      {msg && <div className="banner" onClick={() => setMsg(null)}>{msg}</div>}

      <div className="card">
        <h3>Appearance</h3>
        <div className="chips">{THEMES.map(([id, label]) => <button key={id} className={`chip ${s.theme === id ? 'on' : ''}`} onClick={() => saveSettings({ theme: id })}>{label}</button>)}</div>
      </div>

      <div className="card">
        <h3>Microsoft login</h3>
        <p className="muted small">Paste the Application (client) ID of your Azure app. See the README, section "Microsoft login setup".</p>
        <div className="inline"><input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" />
          <button className="btn" onClick={() => saveSettings({ azureClientId: clientId.trim() }).then(() => setMsg('Saved.'))}>Save</button></div>
        {ctx.accounts.map((a) => (
          <div key={a.uuid} className="row"><span>{a.name}{a.active ? ' (active)' : ''}</span>
            <span className="actions">{!a.active && <button className="btn small" onClick={() => call('auth:select', a.uuid).then(ctx.refresh)}>Use</button>}
              <button className="btn small danger" onClick={() => call('auth:logout', a.uuid).then(ctx.refresh)}>Sign out</button></span></div>
        ))}
        <button className="btn" onClick={ctx.signIn} disabled={ctx.signingIn}>Add account</button>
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
