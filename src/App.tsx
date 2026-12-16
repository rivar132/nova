import { useCallback, useEffect, useState } from 'react';
import { call, on, Account, Instance, Settings } from './api';
import Home from './pages/Home';
import Play from './pages/Play';
import Instances from './pages/Instances';
import SettingsPage from './pages/SettingsPage';
import Stub from './pages/Stub';
import Modrinth from './pages/Modrinth';
import Mods from './pages/Mods';
import Performance from './pages/Performance';
import Ai from './pages/Ai';

export interface Ctx {
  instances: Instance[]; selectedId: string | null; selected: Instance | null;
  select: (id: string) => void; refresh: () => Promise<void>;
  accounts: Account[]; account: Account | null; signIn: () => Promise<void>; signingIn: boolean; authError: string | null;
  settings: Settings; saveSettings: (p: Partial<Settings>) => Promise<void>;
  go: (page: string) => void;
}

const NAV: { id: string; label: string; ready: boolean; milestone?: string }[] = [
  { id: 'home', label: 'Home', ready: true },
  { id: 'play', label: 'Play', ready: true },
  { id: 'instances', label: 'Instances', ready: true },
  { id: 'modrinth', label: 'Modrinth', ready: true },
  { id: 'mods', label: 'Mods', ready: true },
  { id: 'performance', label: 'Performance', ready: true },
  { id: 'ai', label: 'NOVA AI', ready: true },
  { id: 'hud', label: 'PvP HUD', ready: false, milestone: 'Milestone 4' },
  { id: 'profiles', label: 'PvP Profiles', ready: false, milestone: 'Milestone 4' },
  { id: 'resourcepacks', label: 'Resource Packs', ready: false, milestone: 'Milestone 5' },
  { id: 'shaders', label: 'Shaders', ready: false, milestone: 'Milestone 5' },
  { id: 'screenshots', label: 'Screenshots', ready: false, milestone: 'Milestone 5' },
  { id: 'settings', label: 'Settings', ready: true }
];

export default function App() {
  const [page, setPage] = useState('home');
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(localStorage.getItem('selectedInstance'));
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [prompt, setPrompt] = useState<{ userCode: string; verificationUri: string } | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setInstances(await call<Instance[]>('instances:list'));
    setAccounts(await call<Account[]>('auth:list'));
  }, []);

  useEffect(() => {
    call<Settings>('settings:get').then(setSettings);
    refresh();
    return on('auth:prompt', setPrompt);
  }, [refresh]);

  useEffect(() => { if (settings) document.documentElement.dataset.theme = settings.theme; }, [settings?.theme]);

  if (!settings) return <div className="boot">Starting NOVA CLIENT…</div>;

  const selected = instances.find((i) => i.id === selectedId) ?? instances[0] ?? null;
  const ctx: Ctx = {
    instances, selectedId: selected?.id ?? null, selected,
    select: (id) => { setSelectedId(id); localStorage.setItem('selectedInstance', id); },
    refresh, accounts, account: accounts.find((a) => a.active) ?? null, signingIn, authError,
    signIn: async () => {
      setSigningIn(true); setAuthError(null);
      try { await call('auth:login'); await refresh(); } catch (e: any) { setAuthError(e.message); }
      finally { setSigningIn(false); setPrompt(null); }
    },
    settings, saveSettings: async (p) => setSettings(await call<Settings>('settings:set', p)),
    go: setPage
  };

  const current = NAV.find((n) => n.id === page)!;
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark" />NOVA CLIENT</div>
        <nav>
          {NAV.map((n) => (
            <button key={n.id} className={`nav ${page === n.id ? 'active' : ''} ${n.ready ? '' : 'dim'}`} onClick={() => setPage(n.id)}>
              {n.label}
            </button>
          ))}
        </nav>
        <div className="account">
          {ctx.account ? (
            <><div className="avatar">{ctx.account.name[0]}</div><div><div className="acc-name">{ctx.account.name}</div><div className="muted small">Microsoft account</div></div></>
          ) : (
            <button className="btn primary wide" onClick={ctx.signIn} disabled={signingIn}>{signingIn ? 'Waiting for sign-in…' : 'Sign in with Microsoft'}</button>
          )}
        </div>
      </aside>
      <main className="content">
        {page === 'home' && <Home ctx={ctx} />}
        {page === 'play' && <Play ctx={ctx} />}
        {page === 'instances' && <Instances ctx={ctx} />}
        {page === 'modrinth' && <Modrinth ctx={ctx} />}
        {page === 'mods' && <Mods ctx={ctx} />}
        {page === 'performance' && <Performance ctx={ctx} />}
        {page === 'ai' && <Ai ctx={ctx} />}
        {page === 'settings' && <SettingsPage ctx={ctx} />}
        {!current.ready && <Stub title={current.label} milestone={current.milestone!} />}
      </main>
      {prompt && signingIn && (
        <div className="overlay"><div className="modal">
          <h2>Finish signing in</h2>
          <p>A browser window opened at <b>{prompt.verificationUri}</b>. Enter this code there:</p>
          <div className="code">{prompt.userCode}</div>
          <p className="muted small">NOVA never sees your password. This window closes when sign-in completes.</p>
        </div></div>
      )}
      {authError && <div className="toast error" onClick={() => setAuthError(null)}>{authError}</div>}
    </div>
  );
}
