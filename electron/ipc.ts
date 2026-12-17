import { ipcMain, BrowserWindow, shell, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import { getSettings, setSettings } from './db';
import { getHardware, recommendRamMb } from './hardware';
import { detectJavas, findJavaFor, installManagedJava } from './java';
import { getManifest, getFabricLoaders, getVersionJson } from './minecraft/versions';
import { installInstance } from './minecraft/install';
import { launch, stop, isRunning } from './minecraft/launch';
import * as inst from './instances';
import * as auth from './auth';
import * as mr from './modrinth';
import * as perf from './perf';
import * as ai from './ai';
import * as hud from './hud';
import * as profiles from './profiles';
import * as packs from './packs';
import * as shots from './screenshots';
import * as servers from './servers';
import * as backups from './backups';
import { importMrpack } from './mrpack';
import { exportInstance, importInstance } from './portability';
import * as gs from './gamesettings';
import * as diag from './diagnostics';
import { usage } from './storage';
import { notify, listNotifications, markAllRead, clearNotifications, setNotifier } from './notifications';
import { dataRoot, ensureDir } from './paths';

export function registerIpc(getWin: () => BrowserWindow | null) {
  const send = (ch: string, data: unknown) => getWin()?.webContents.send(ch, data);
  const installs = new Map<string, AbortController>();
  setNotifier((n) => send('notify:new', n));
  const bgDataUrl = (file: string) => {
    const f = path.join(dataRoot(), file);
    if (!file || !fs.existsSync(f)) return null;
    const ext = path.extname(f).slice(1).toLowerCase().replace('jpg', 'jpeg');
    return `data:image/${ext};base64,${fs.readFileSync(f).toString('base64')}`;
  };

  const handlers: Record<string, (...a: any[]) => any> = {
    'settings:get': () => getSettings(),
    'settings:set': (patch) => setSettings(patch),
    'hw:get': async () => { const hw = await getHardware(); return { ...hw, recommendedRamMb: recommendRamMb(hw.totalRamMb) }; },
    'java:list': () => detectJavas(),
    'java:install': (major: number) => installManagedJava(major),

    'mc:versions': async () => (await getManifest()).versions.filter((v) => v.type === 'release').map((v) => v.id),
    'mc:fabricLoaders': (mc: string) => getFabricLoaders(mc),

    'instances:list': () => inst.listInstances(),
    'instances:create': (p) => inst.createInstance(p),
    'instances:update': (id, patch) => inst.updateInstance(id, patch),
    'instances:delete': (id) => { if (isRunning(id)) throw new Error('Close the game first.'); inst.deleteInstance(id); },
    'instances:duplicate': (id) => inst.duplicateInstance(id),
    'instances:openFolder': (id) => inst.openInstanceFolder(id),

    'instances:install': async (id: string) => {
      if (installs.has(id)) throw new Error('Already installing.');
      const i = inst.getInstance(id);
      const ctl = new AbortController();
      installs.set(id, ctl);
      try {
        await installInstance(i, (stage, done, total) => send('install:progress', { id, stage, done, total }), ctl.signal);
        inst.markInstalled(id);
      } catch (e: any) { notify('install', 'Installation failed', e.message, true); throw e; } finally { installs.delete(id); }
    },
    'instances:cancelInstall': (id: string) => installs.get(id)?.abort(),

    'game:launch': async (id: string, quickPlay?: string) => {
      const i = inst.getInstance(id);
      if (!i.installed) throw new Error('Install this instance first.');
      const pend = await profiles.applyPending(id);
      if (pend) send('profile:applied', { id });
      const settings = getSettings();
      const v = await getVersionJson(i.mc_version);
      const needMajor: number = v.javaVersion?.majorVersion ?? 8;
      const java = await findJavaFor(needMajor, i.java_path || settings.defaultJavaPath || undefined);
      if (!java) throw new Error(`Java ${needMajor} was not found. Install it from Settings > Java.`);
      const hw = await getHardware();
      const ramMb = i.ram_mb || settings.defaultRamMb || recommendRamMb(hw.totalRamMb);
      const creds = await auth.getActiveCredentials();
      const extra = `${settings.defaultJvmArgs} ${i.jvm_args ?? ''}`.split(/\s+/).filter(Boolean);
      await launch(
        { id, mc_version: i.mc_version, loader: i.loader, loader_version: i.loader_version, ramMb: (inst.getInstance(id).ram_mb || ramMb), javaPath: java.path, extraJvm: extra, quickPlay: typeof quickPlay === 'string' && /^[a-z0-9.\-_:]{1,130}$/i.test(quickPlay) ? quickPlay : undefined },
        creds,
        {
          log: (line) => send('game:log', { id, line }),
          exit: (code, crashReport, hint) => {
            send('game:exit', { id, code, crashReport, hint });
            if (code !== 0) notify('crash', `Minecraft closed unexpectedly (${inst.getInstance(id).name})`, hint ?? 'Open Diagnostics to see possible causes.', true);
          }
        }
      );
      inst.markPlayed(id);
      send('game:started', { id });
      if (settings.closeOnLaunch) getWin()?.minimize();
    },
    'game:stop': (id: string) => stop(id),
    'game:running': (id: string) => isRunning(id),
    'crash:read': (file: string) => {
      const i = inst.listInstances().find((x) => file.includes(x.id));
      if (!i || !file.endsWith('.txt')) throw new Error('Not a crash report from an instance.');
      return fs.readFileSync(file, 'utf8');
    },

    'auth:list': () => auth.listAccounts(),
    'auth:login': (mode?: string) => (mode === 'device' ? auth.login((p) => send('auth:prompt', p)) : auth.loginBrowser(mode === 'pick')),
    'auth:cancel': () => auth.cancelLogin(),
    'auth:builtin': () => auth.hasBuiltInClientId(),
    'auth:select': (uuid) => auth.selectAccount(uuid),
    'auth:logout': (uuid) => auth.logout(uuid),
    'modrinth:search': (q) => mr.search(q),
    'modrinth:project': (id: string) => mr.project(id),
    'modrinth:versions': async (instanceId: string, projectId: string, type: mr.ProjectType) => {
      const i = inst.getInstance(instanceId); return mr.versionsFor(projectId, type, i.mc_version, i.loader);
    },
    'modrinth:plan': (instanceId: string, projectId: string, versionId?: string) => mr.planInstall(instanceId, projectId, versionId),
    'modrinth:install': async (instanceId: string, projectId: string, versionId?: string) => {
      if (isRunning(instanceId)) throw new Error('Close Minecraft before changing mods.');
      const plan = await mr.planInstall(instanceId, projectId, versionId);   // re-resolved here; the renderer's plan is never trusted
      mr.backupMods(instanceId, 'before-install');
      await mr.installPlan(instanceId, plan, (done, total, title) => send('mods:progress', { done, total, title }));
      return plan;
    },
    'mods:list': (id: string) => mr.listLocalMods(id),
    'mods:toggle': (id: string, file: string, on: boolean) => { if (isRunning(id)) throw new Error('Close Minecraft first.'); mr.toggleMod(id, file, on); },
    'mods:remove': (id: string, file: string) => { if (isRunning(id)) throw new Error('Close Minecraft first.'); mr.removeMod(id, file); },
    'mods:import': (id: string, paths: string[]) => mr.importJars(id, paths),
    'mods:checkUpdates': (id: string) => mr.checkUpdates(id),
    'mods:update': async (id: string, projectId: string) => {
      if (isRunning(id)) throw new Error('Close Minecraft first.');
      mr.backupMods(id, 'before-update');
      const plan = await mr.planInstall(id, projectId, undefined, true);
      await mr.installPlan(id, plan);
    },
    'mods:backups': (id: string) => mr.listBackups(id),
    'mods:restoreBackup': (id: string, name: string) => { if (isRunning(id)) throw new Error('Close Minecraft first.'); mr.restoreBackup(id, name); },

    'perf:profiles': () => perf.PROFILES.map(({ id, name, description, mods }) => ({ id, name, description, mods })),
    'perf:plan': (id: string, profile: perf.ProfileId) => perf.buildPlan(id, profile),
    'perf:apply': (id: string, profile: perf.ProfileId, sel: perf.Selection) => perf.applyPlan(id, profile, sel, (m) => send('perf:progress', m)),
    'perf:snapshots': (id: string) => perf.listSnapshots(id),
    'perf:restore': (snapshotId: number) => perf.restoreSnapshot(snapshotId),
    'ai:analyze': (id: string) => perf.analyze(id),
    'ai:ask': (q: string, id: string, share: boolean) => ai.ask(q, id, share),
    'ai:history': () => ai.history(),
    'ai:clear': () => ai.clearHistory(),
    'ai:setKey': (key: string) => ai.setAiKey(key.trim()),
    'ai:hasKey': () => ai.hasAiKey(),
    'instances:changeVersion': (id: string, p: any) => { if (isRunning(id)) throw new Error('Close the game first.'); mr.backupMods(id, 'before-version-change'); return inst.changeVersion(id, p); },
    'instances:importMrpack': async () => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Modrinth modpack', extensions: ['mrpack', 'zip'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      try { return await importMrpack(r.filePaths[0], (stage, done, total) => send('install:progress', { id: 'mrpack', stage, done, total })); }
      catch (e: any) { notify('install', 'Modpack import failed', e.message, true); throw e; }
    },
    'instances:exportZip': async (id: string) => {
      const r = await dialog.showSaveDialog({ defaultPath: `${inst.getInstance(id).name}.nova-instance.zip`, filters: [{ name: 'Zip', extensions: ['zip'] }] });
      if (r.canceled || !r.filePath) return false;
      await exportInstance(id, r.filePath); return true;
    },
    'instances:importZip': async () => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'NOVA instance', extensions: ['zip'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      return importInstance(r.filePaths[0]);
    },
    'gamesettings:get': (id: string) => gs.getGameSettings(id),
    'gamesettings:set': (id: string, v: Record<string, string | number | boolean>) => gs.setGameSettings(id, v),
    'win:minimize': () => getWin()?.minimize(),
    'win:close': () => getWin()?.close(),

    'hud:get': (id: string) => hud.readHud(id),
    'hud:set': (id: string, cfg: unknown) => hud.writeHud(id, cfg),
    'hud:themes': () => hud.THEMES.map((t) => ({ id: t.id, name: t.name })),
    'hud:theme': (id: string) => hud.buildTheme(id),
    'hud:status': (id: string) => hud.modStatus(id),
    'hud:install': async (id: string) => { if (isRunning(id)) throw new Error('Close Minecraft first.'); return hud.installHudMod(id); },
    'hud:export': async (cfg: unknown) => {
      const r = await dialog.showSaveDialog({ defaultPath: 'nova-hud-layout.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return false;
      fs.writeFileSync(r.filePath, JSON.stringify(hud.sanitizeHud(cfg), null, 2)); return true;
    },
    'hud:import': async () => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      if (fs.statSync(r.filePaths[0]).size > 262144) throw new Error('File is too large to be a HUD layout.');
      return hud.sanitizeHud(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')));
    },

    'profiles:list': () => profiles.listProfiles(),
    'profiles:state': (id: string) => ({ active: profiles.activeProfile(id), pending: profiles.pendingProfile(id) }),
    'profiles:preview': (id: string, profileId: string) => profiles.preview(id, profileId),
    'profiles:apply': (id: string, profileId: string) => profiles.apply(id, profileId),
    'profiles:save': (p: unknown) => profiles.saveCustom(p),
    'profiles:delete': (id: string) => profiles.deleteCustom(id),
    'profiles:duplicate': (id: string) => profiles.duplicate(id),
    'profiles:fromCurrent': (instanceId: string, name: string) => profiles.fromCurrent(instanceId, name),
    'profiles:recommend': (instanceId: string, mode?: string) => profiles.recommend(instanceId, mode),
    'profiles:export': async (id: string) => {
      const r = await dialog.showSaveDialog({ defaultPath: 'nova-profile.json', filters: [{ name: 'NOVA profile', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return false;
      fs.writeFileSync(r.filePath, profiles.exportProfile(id)); return true;
    },
    'profiles:inspectFile': async () => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'NOVA profile', extensions: ['json'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      return profiles.parseImport(fs.readFileSync(r.filePaths[0], 'utf8'));  // inspected only; nothing is applied or installed
    },
    'profiles:inspectUrl': (url: string) => profiles.importFromUrl(url),

    'packs:list': (id: string) => packs.listResourcePacks(id),
    'packs:enable': (id: string, file: string, on: boolean) => packs.setPackEnabled(id, file, on),
    'packs:move': (id: string, file: string, delta: -1 | 1) => packs.movePack(id, file, delta),
    'packs:import': async (id: string, kind: packs.PackKind) => {
      const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Zip', extensions: ['zip'] }] });
      const res = { added: [] as string[], errors: [] as string[] };
      for (const f of r.filePaths ?? []) { try { res.added.push(packs.importPack(id, kind, f)); } catch (e: any) { res.errors.push(e.message); } }
      return res;
    },
    'packs:delete': (id: string, kind: packs.PackKind, file: string) => packs.deletePack(id, kind, file),
    'packs:openFolder': (id: string, kind: packs.PackKind) => shell.openPath(path.join(dataRoot(), 'instances', id, 'minecraft', kind === 'resourcepack' ? 'resourcepacks' : 'shaderpacks')),
    'shaders:list': (id: string) => packs.listShaders(id),
    'shaders:set': (id: string, file: string | null) => packs.setShader(id, file),

    'shots:list': (id: string, page: number) => shots.listScreenshots(id, page),
    'shots:full': (id: string, name: string) => shots.screenshotFull(id, name),
    'shots:open': (id: string, name: string) => shots.openScreenshot(id, name),
    'shots:reveal': (id: string, name: string) => shots.revealScreenshot(id, name),
    'shots:delete': (id: string, name: string) => shots.trashScreenshot(id, name),

    'servers:list': () => servers.listServers(),
    'servers:save': (s: any) => servers.saveServer(s),
    'servers:delete': (id: number) => servers.deleteServer(id),
    'servers:ping': (address: string) => servers.pingServer(address),

    'backups:list': (id: string) => backups.listBackups(id),
    'backups:create': (id: string, name: string, comps: backups.Component[]) => backups.createBackup(id, name, comps),
    'backups:restore': (backupId: number) => backups.restoreBackup(backupId),
    'backups:delete': (backupId: number) => backups.deleteBackup(backupId),
    'backups:rename': (backupId: number, name: string) => backups.renameBackup(backupId, name),

    'diag:list': (id: string) => diag.listReports(id),
    'diag:run': (id: string, name: string) => diag.diagnose(id, name),
    'diag:raw': (id: string, name: string) => diag.rawReport(id, name),
    'storage:usage': () => usage(),

    'notify:list': () => listNotifications(),
    'notify:read': () => markAllRead(),
    'notify:clear': () => clearNotifications(),

    'bg:get': () => bgDataUrl(getSettings().bgImage),
    'bg:pick': async () => {
      const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      if (fs.statSync(r.filePaths[0]).size > 12 * 1024 * 1024) throw new Error('Pick an image under 12 MB.');
      const name = 'background' + path.extname(r.filePaths[0]).toLowerCase();
      ensureDir(dataRoot()); fs.copyFileSync(r.filePaths[0], path.join(dataRoot(), name));
      setSettings({ bgImage: name }); return bgDataUrl(name);
    },
    'bg:clear': () => { const s = getSettings(); if (s.bgImage) fs.rmSync(path.join(dataRoot(), path.basename(s.bgImage)), { force: true }); setSettings({ bgImage: '' }); },
    'shell:open': (url: string) => { if (url.startsWith('https://')) return shell.openExternal(url); }
  };

  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, async (_e, ...args) => {
      try { return { ok: true, data: await fn(...args) }; }
      catch (e: any) { return { ok: false, error: e?.message ?? String(e) }; }
    });
  }
}
