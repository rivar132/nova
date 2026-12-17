import { useCallback, useEffect, useState } from 'react';
import { call, on, Account, Instance, Settings } from './api';
import Home from './pages/Home';
import Play from './pages/Play';
import Instances from './pages/Instances';
import SettingsPage from './pages/SettingsPage';
import Modrinth from './pages/Modrinth';
import Mods from './pages/Mods';
import Performance from './pages/Performance';
import Ai from './pages/Ai';
import Hud from './pages/Hud';
import Profiles from './pages/Profiles';
import Packs from './pages/Packs';
import Screenshots from './pages/Screenshots';
import Servers from './pages/Servers';
import Backups from './pages/Backups';
import Diagnostics from './pages/Diagnostics';
import GameSettings from './pages/GameSettings';

export interface Notice { id: number; kind: string; title: string; body: string; created_at: number; read: number }
export interface Ctx {
  instances: Instance[]; selectedId: string | null; selected: Instance | null;
  select: (id: string) => void; refresh: () => Promise<void>;
  accounts: Account[]; account: Account | null; signIn: (mode?: 'browser' | 'device' | 'pick') => Promise<void>; signingIn: boolean; authError: string | null;
  settings: Settings; saveSettings: (p: Partial<Settings>) => Promise<void>;
  go: (page: string) => void; notices: Notice[]; refreshBg: () => Promise<void>; hasBg: boolean;
}

const NAV: [string, string][] = [
  ['home', 'Home'], ['play', 'Play'], ['instances', 'Instances'], ['modrinth', 'Modrinth'], ['mods', 'Mods'], ['performance', 'Performance'],
  ['ai', 'NOVA AI'], ['hud', 'PvP HUD'], ['profiles', 'PvP Profiles'], ['resourcepacks', 'Resource Packs'], ['shaders', 'Shaders'],
  ['gamesettings', 'Game Settings'], ['screenshots', 'Screenshots'], ['servers', 'Servers'], ['backups', 'Backups'], ['diagnostics', 'Diagnostics'], ['settings', 'Settings']
];

const Icon = ({ d }: { d: string }) => <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d={d} /></svg>;

export default function App() {
  const [page, setPage] = useState('home');
  const [instances, setInstances] = useState<Instance[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(localStorage.getItem('selectedInstance'));
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [prompt, setPrompt] = useState<{ userCode: string; verificationUri: string } | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [bell, setBell] = useState(false);
  const [bg, setBg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setInstances(await call<Instance[]>('instances:list'));
    setAccounts(await call<Account[]>('auth:list'));
  }, []);
  const loadNotices = useCallback(() => call<Notice[]>('notify:list').then(setNotices), []);
  const refreshBg = useCallback(async () => { setBg(await call<string | null>('bg:get')); }, []);

  useEffect(() => {
    call<Settings>('settings:get').then(setSettings);
    refresh(); loadNotices(); refreshBg();
    const offs = [on('auth:prompt', setPrompt), on('notify:new', loadNotices)];
    return () => offs.forEach((o) => o());
  }, [refresh, loadNotices, refreshBg]);

  useEffect(() => {
    if (!settings) return;
    const r = document.documentElement;
    r.dataset.theme = settings.theme;
    if (settings.accent) { r.style.setProperty('--a1', settings.accent); r.style.setProperty('--a2', `color-mix(in srgb, ${settings.accent}, white 35%)`); }
    else { r.style.removeProperty('--a1'); r.style.removeProperty('--a2'); }
  }, [settings?.theme, settings?.accent]);
  useEffect(() => { document.documentElement.style.setProperty('--bg-image', bg ? `url("${bg}")` : 'none'); }, [bg]);

  if (!settings) return <div className="boot">Starting NOVA CLIENT…</div>;

  const selected = instances.find((i) => i.id === selectedId) ?? instances[0] ?? null;
  const unread = notices.filter((n) => !n.read).length;
  const ctx: Ctx = {
    instances, selectedId: selected?.id ?? null, selected,
    select: (id) => { setSelectedId(id); localStorage.setItem('selectedInstance', id); },
    refresh, accounts, account: accounts.find((a) => a.active) ?? null, signingIn, authError,
    signIn: async (mode = 'browser') => {
      setSigningIn(true); setAuthError(null); setPrompt(null);
      try { await call('auth:login', mode); await refresh(); } catch (e: any) { if (!/cancelled/i.test(e.message)) setAuthError(e.message); }
      finally { setSigningIn(false); setPrompt(null); }
    },
    settings, saveSettings: async (p) => setSettings(await call<Settings>('settings:set', p)),
    go: setPage, notices, refreshBg, hasBg: !!bg
  };

  return (
    <div className={`app ${bg ? 'has-bg' : ''}`}>
      <aside className="sidebar">
        <div className="brand drag"><span className="brand-mark" />NOVA CLIENT</div>
        <nav>
          {NAV.map(([id, label]) => <button key={id} className={`nav ${page === id ? 'active' : ''}`} onClick={() => setPage(id)}>{label}</button>)}
        </nav>
        <div className="account">
          {ctx.account ? (
            <><div className="avatar">{ctx.account.name[0]}</div><div><div className="acc-name">{ctx.account.name}</div><div className="muted small">Microsoft account</div></div></>
          ) : (
            <button className="btn primary wide" onClick={() => ctx.signIn()} disabled={signingIn}>{signingIn ? 'Waiting for sign-in…' : 'Sign in with Microsoft'}</button>
          )}
        </div>
      </aside>
      <div className="right">
        <div className="titlebar drag">
          <div className="grow" />
          <button className="tb nodrag" title="Notifications" onClick={() => { setBell(!bell); if (!bell) call('notify:read').then(loadNotices); }}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M3 10V6.5a4 4 0 018 0V10l1 1.5H2L3 10zM5.5 12.5a1.5 1.5 0 003 0" /></svg>
            {unread > 0 && <span className="dot">{unread}</span>}
          </button>
          <button className="tb nodrag" title="Minimize" onClick={() => call('win:minimize')}><Icon d="M2 6h8" /></button>
          <button className="tb nodrag close" title="Close" onClick={() => call('win:close')}><Icon d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></button>
          {bell && (
            <div className="pop nodrag">
              <div className="row"><b>Notifications</b><button className="btn small" onClick={() => call('notify:clear').then(loadNotices)}>Clear</button></div>
              {notices.length === 0 && <p className="muted small">Nothing yet.</p>}
              {notices.slice(0, 12).map((n) => <div key={n.id} className="note"><div className="small"><b>{n.title}</b></div>{n.body && <div className="muted small">{n.body}</div>}</div>)}
            </div>
          )}
        </div>
        <main className="content">
          {page === 'home' && <Home ctx={ctx} />}
          {page === 'play' && <Play ctx={ctx} />}
          {page === 'instances' && <Instances ctx={ctx} />}
          {page === 'modrinth' && <Modrinth ctx={ctx} />}
          {page === 'mods' && <Mods ctx={ctx} />}
          {page === 'performance' && <Performance ctx={ctx} />}
          {page === 'ai' && <Ai ctx={ctx} />}
          {page === 'hud' && <Hud ctx={ctx} />}
          {page === 'profiles' && <Profiles ctx={ctx} />}
          {page === 'resourcepacks' && <Packs ctx={ctx} kind="resourcepack" />}
          {page === 'shaders' && <Packs ctx={ctx} kind="shader" />}
          {page === 'gamesettings' && <GameSettings ctx={ctx} />}
          {page === 'screenshots' && <Screenshots ctx={ctx} />}
          {page === 'servers' && <Servers ctx={ctx} />}
          {page === 'backups' && <Backups ctx={ctx} />}
          {page === 'diagnostics' && <Diagnostics ctx={ctx} />}
          {page === 'settings' && <SettingsPage ctx={ctx} />}
        </main>
      </div>
      {signingIn && (
        <div className="overlay"><div className="modal">
          {prompt ? (<>
            <h2>Finish signing in</h2>
            <p>A browser window opened at <b>{prompt.verificationUri}</b>. Enter this code there:</p>
            <div className="code">{prompt.userCode}</div>
            <p className="muted small">NOVA never sees your password. This window closes when sign-in completes.</p>
          </>) : (<>
            <h2>Sign in with Microsoft</h2>
            <p>Your browser just opened. Choose your Microsoft account there and NOVA continues on its own.</p>
            <p className="muted small">NOVA never sees your password.</p>
            <div className="actions" style={{ justifyContent: 'center' }}>
              <button className="btn" onClick={() => call('auth:cancel')}>Cancel</button>
              <button className="btn" onClick={async () => { await call('auth:cancel'); setTimeout(() => ctx.signIn('device'), 300); }}>Use a code instead</button>
            </div>
          </>)}
        </div></div>
      )}
      {authError && <div className="toast error" onClick={() => setAuthError(null)}>{authError}</div>}
    </div>
  );
}
