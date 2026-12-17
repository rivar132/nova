import { app, safeStorage, shell } from 'electron';
import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { AddressInfo } from 'net';
import { getDb, getSettings } from './db';

const TENANT = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';

export interface AccountView { uuid: string; name: string; active: boolean }
export interface DeviceCodePrompt { userCode: string; verificationUri: string }

function enc(s: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is unavailable on this system, so NOVA will not save login tokens.');
  return safeStorage.encryptString(s).toString('base64');
}
const dec = (s: string) => safeStorage.decryptString(Buffer.from(s, 'base64'));

function builtInClientId(): string {
  try {
    const f = app.isPackaged ? path.join(process.resourcesPath, 'auth.json') : path.join(app.getAppPath(), 'resources', 'auth.json');
    return String(JSON.parse(fs.readFileSync(f, 'utf8')).clientId ?? '').trim();
  } catch { return ''; }
}
export const hasBuiltInClientId = () => /^[0-9a-f-]{36}$/i.test(builtInClientId());

function clientId(): string {
  const id = getSettings().azureClientId || builtInClientId() || process.env.NOVA_AZURE_CLIENT_ID || '';
  if (!id) throw new Error('Microsoft sign-in is not set up in this build yet. The person who builds NOVA needs to add a Mojang-approved client ID (README: "Microsoft sign-in").');
  return id;
}

async function post(url: string, body: any, form = false): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: form ? new URLSearchParams(body).toString() : JSON.stringify(body)
  });
  const text = await res.text();
  let json: any = {};
  try { json = JSON.parse(text); } catch { /* non-json */ }
  if (!res.ok && !json.error) throw new Error(`HTTP ${res.status} from ${url}`);
  return json;
}

async function minecraftFromMsToken(msAccess: string) {
  const xbl = await post('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccess}` },
    RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT'
  });
  if (!xbl.Token) throw new Error('Xbox Live sign-in failed.');
  const xsts = await post('https://xsts.auth.xboxlive.com/xsts/authorize', {
    Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
    RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT'
  });
  if (!xsts.Token) {
    if (xsts.XErr === 2148916233) throw new Error('This Microsoft account has no Xbox profile. Sign in at xbox.com once to create one.');
    if (xsts.XErr === 2148916238) throw new Error('This is a child account. An adult must add it to a Microsoft family first.');
    throw new Error(`Xbox security token failed (code ${xsts.XErr ?? 'unknown'}).`);
  }
  const uhs = xsts.DisplayClaims.xui[0].uhs;
  const mcRes = await fetch('https://api.minecraftservices.com/authentication/login_with_xbox', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ identityToken: `XBL3.0 x=${uhs};${xsts.Token}` })
  });
  if (mcRes.status === 403) {
    let id = ''; try { id = clientId(); } catch { /* ignore */ }
    throw new Error(`Microsoft sign-in worked, but Mojang is rejecting this app ID${id ? ` (${id})` : ''}. It must be exactly the Application (client) ID you submitted at aka.ms/mce-reviewappid, and approvals can take many hours to start working. If your approval email is less than a day old, wait and try again.`);
  }
  const mc: any = await mcRes.json().catch(() => ({}));
  if (!mc.access_token) throw new Error('Minecraft services rejected the login. Your Azure app may not be approved for Minecraft yet (see README).');

  const auth = { Authorization: `Bearer ${mc.access_token}` };
  const ent = await (await fetch('https://api.minecraftservices.com/entitlements/mcstore', { headers: auth })).json() as any;
  const owns = Array.isArray(ent.items) && ent.items.some((i: any) => /game_minecraft|product_minecraft/.test(i.name));
  const profRes = await fetch('https://api.minecraftservices.com/minecraft/profile', { headers: auth });
  if (!owns || !profRes.ok) throw new Error('This account does not own Minecraft: Java Edition.');
  const prof = await profRes.json() as any;
  return { token: mc.access_token as string, expiresAt: Date.now() + (mc.expires_in - 60) * 1000, uuid: prof.id as string, name: prof.name as string };
}

function save(uuid: string, name: string, refresh: string, mcToken: string, exp: number) {
  const db = getDb();
  db.transaction(() => {
    db.prepare('UPDATE accounts SET active = 0').run();
    db.prepare(`INSERT INTO accounts(uuid,name,refresh_enc,mc_token_enc,mc_expires,active) VALUES(?,?,?,?,?,1)
      ON CONFLICT(uuid) DO UPDATE SET name=excluded.name, refresh_enc=excluded.refresh_enc, mc_token_enc=excluded.mc_token_enc, mc_expires=excluded.mc_expires, active=1`)
      .run(uuid, name, enc(refresh), enc(mcToken), exp);
  })();
}

/** Device-code sign-in: the user enters a code on microsoft.com. NOVA never sees the password. */
export async function login(onPrompt: (p: DeviceCodePrompt) => void): Promise<AccountView> {
  const cid = clientId();
  const dc = await post(`${TENANT}/devicecode`, { client_id: cid, scope: SCOPE }, true);
  if (!dc.device_code) throw new Error(dc.error_description ?? 'Could not start Microsoft sign-in.');
  onPrompt({ userCode: dc.user_code, verificationUri: dc.verification_uri });
  shell.openExternal(dc.verification_uri);
  const deadline = Date.now() + dc.expires_in * 1000;
  let interval = (dc.interval ?? 5) * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval));
    const t = await post(`${TENANT}/token`, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: cid, device_code: dc.device_code }, true);
    if (t.access_token) {
      const mc = await minecraftFromMsToken(t.access_token);
      save(mc.uuid, mc.name, t.refresh_token, mc.token, mc.expiresAt);
      return { uuid: mc.uuid, name: mc.name, active: true };
    }
    if (t.error === 'authorization_pending') continue;
    if (t.error === 'slow_down') { interval += 5000; continue; }
    throw new Error(t.error_description ?? 'Microsoft sign-in failed.');
  }
  throw new Error('Sign-in timed out. Try again.');
}

export function listAccounts(): AccountView[] {
  return (getDb().prepare('SELECT uuid,name,active FROM accounts').all() as any[]).map((r) => ({ uuid: r.uuid, name: r.name, active: !!r.active }));
}
export function selectAccount(uuid: string) {
  const db = getDb();
  db.transaction(() => { db.prepare('UPDATE accounts SET active=0').run(); db.prepare('UPDATE accounts SET active=1 WHERE uuid=?').run(uuid); })();
}
export function logout(uuid: string) { getDb().prepare('DELETE FROM accounts WHERE uuid=?').run(uuid); }

/** Returns a valid Minecraft token for the active account, refreshing through Microsoft if needed. */
export async function getActiveCredentials(): Promise<{ name: string; uuid: string; accessToken: string }> {
  const row = getDb().prepare('SELECT * FROM accounts WHERE active=1').get() as any;
  if (!row) throw new Error('Sign in with your Microsoft account first.');
  if (row.mc_token_enc && row.mc_expires > Date.now()) return { name: row.name, uuid: row.uuid, accessToken: dec(row.mc_token_enc) };
  const t = await post(`${TENANT}/token`, { grant_type: 'refresh_token', client_id: clientId(), refresh_token: dec(row.refresh_enc), scope: SCOPE }, true);
  if (!t.access_token) throw new Error('Your Microsoft session expired. Sign in again.');
  const mc = await minecraftFromMsToken(t.access_token);
  save(mc.uuid, mc.name, t.refresh_token ?? dec(row.refresh_enc), mc.token, mc.expiresAt);
  return { name: mc.name, uuid: mc.uuid, accessToken: mc.token };
}

// ---------- Browser sign-in (PKCE + loopback). No code to type. ----------
let cancelBrowser: (() => void) | null = null;
export const cancelLogin = () => cancelBrowser?.();

const DONE_PAGE = (ok: boolean, msg: string) => `<!doctype html><meta charset="utf-8"><title>NOVA CLIENT</title>
<body style="margin:0;display:grid;place-items:center;height:100vh;background:#14131a;color:#ecebf3;font:16px Segoe UI,system-ui,sans-serif">
<div style="text-align:center;padding:40px;border-radius:20px;background:#1c1b25;border:1px solid #2e2c3b"><div style="font-size:42px">${ok ? '&#10003;' : '&#9888;'}</div>
<h2 style="margin:8px 0">${ok ? 'Signed in' : 'Sign-in problem'}</h2><div style="color:#8c8aa0">${msg}</div></div></body>`;

export async function loginBrowser(pickAccount = false): Promise<AccountView> {
  const cid = clientId();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(16).toString('hex');
  let redirect = '';
  const code = await new Promise<string>((resolve, reject) => {
    let timer: NodeJS.Timeout;
    const server = http.createServer((req, res) => {
      const u = new URL(req.url ?? '/', 'http://localhost');
      if (u.pathname !== '/') { res.writeHead(404).end(); return; }
      if (u.searchParams.get('state') !== state) { res.writeHead(400).end('Invalid state'); return; }
      const err = u.searchParams.get('error');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(err ? DONE_PAGE(false, 'You can close this tab and try again in NOVA.') : DONE_PAGE(true, 'You can close this tab and go back to NOVA CLIENT.'));
      clearTimeout(timer); cancelBrowser = null; server.close();
      if (err) reject(new Error(u.searchParams.get('error_description')?.split('\r')[0] ?? err));
      else resolve(u.searchParams.get('code') ?? '');
    });
    cancelBrowser = () => { clearTimeout(timer); cancelBrowser = null; server.close(); reject(new Error('Sign-in cancelled.')); };
    timer = setTimeout(() => { cancelBrowser = null; server.close(); reject(new Error('Sign-in timed out. Try again.')); }, 5 * 60_000);
    server.on('error', (e) => { clearTimeout(timer); reject(e); });
    server.listen(0, 'localhost', () => {
      redirect = `http://localhost:${(server.address() as AddressInfo).port}`;
      shell.openExternal(`${TENANT}/authorize?` + new URLSearchParams({
        client_id: cid, response_type: 'code', redirect_uri: redirect, response_mode: 'query', scope: SCOPE,
        state, code_challenge: challenge, code_challenge_method: 'S256', ...(pickAccount ? { prompt: 'select_account' } : {})
      }).toString());
    });
  });
  if (!code) throw new Error('Microsoft did not return a sign-in code.');
  const t = await post(`${TENANT}/token`, { grant_type: 'authorization_code', client_id: cid, code, redirect_uri: redirect, code_verifier: verifier, scope: SCOPE }, true);
  if (!t.access_token) throw new Error(t.error_description?.split('\r')[0] ?? 'Microsoft sign-in failed.');
  const mc = await minecraftFromMsToken(t.access_token);
  save(mc.uuid, mc.name, t.refresh_token, mc.token, mc.expiresAt);
  return { uuid: mc.uuid, name: mc.name, active: true };
}
