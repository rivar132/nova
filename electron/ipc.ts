import { ipcMain, BrowserWindow, shell } from 'electron';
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

export function registerIpc(getWin: () => BrowserWindow | null) {
  const send = (ch: string, data: unknown) => getWin()?.webContents.send(ch, data);
  const installs = new Map<string, AbortController>();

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
      } finally { installs.delete(id); }
    },
    'instances:cancelInstall': (id: string) => installs.get(id)?.abort(),

    'game:launch': async (id: string) => {
      const i = inst.getInstance(id);
      if (!i.installed) throw new Error('Install this instance first.');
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
        { id, mc_version: i.mc_version, loader: i.loader, loader_version: i.loader_version, ramMb, javaPath: java.path, extraJvm: extra },
        creds,
        {
          log: (line) => send('game:log', { id, line }),
          exit: (code, crashReport, hint) => send('game:exit', { id, code, crashReport, hint })
        }
      );
      inst.markPlayed(id);
      send('game:started', { id });
    },
    'game:stop': (id: string) => stop(id),
    'game:running': (id: string) => isRunning(id),
    'crash:read': (file: string) => {
      const i = inst.listInstances().find((x) => file.includes(x.id));
      if (!i || !file.endsWith('.txt')) throw new Error('Not a crash report from an instance.');
      return fs.readFileSync(file, 'utf8');
    },

    'auth:list': () => auth.listAccounts(),
    'auth:login': () => auth.login((p) => send('auth:prompt', p)),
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
    'shell:open': (url: string) => { if (url.startsWith('https://')) return shell.openExternal(url); }
  };

  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, async (_e, ...args) => {
      try { return { ok: true, data: await fn(...args) }; }
      catch (e: any) { return { ok: false, error: e?.message ?? String(e) }; }
    });
  }
}
