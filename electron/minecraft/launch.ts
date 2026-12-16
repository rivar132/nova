import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import { assetsDir, versionsDir, gameDir, isInside } from '../paths';
import { resolveVersion } from './versions';
import { collectLibraries, libAbsPath, rulesAllow } from './libraries';
import { nativesDir } from './install';
import { explainJavaError } from '../java';

export interface LaunchAccount { name: string; uuid: string; accessToken: string }
export interface LaunchInstance {
  id: string; mc_version: string; loader: string; loader_version: string | null;
  ramMb: number; javaPath: string; extraJvm: string[]; quickPlay?: string;
}

const running = new Map<string, ChildProcess>();
export const isRunning = (id: string) => running.has(id);
export function stop(id: string) { running.get(id)?.kill(); }

function expand(list: any[], vars: Record<string, string>): string[] {
  const sub = (s: string) => s.replace(/\$\{([^}]+)\}/g, (_, k) => vars[k] ?? '');
  const out: string[] = [];
  for (const a of list) {
    if (typeof a === 'string') out.push(sub(a));
    else if (rulesAllow(a.rules)) (Array.isArray(a.value) ? a.value : [a.value]).forEach((x: string) => out.push(sub(x)));
  }
  return out;
}

const redact = (s: string, token: string) => (token ? s.split(token).join('***') : s);

export async function launch(
  inst: LaunchInstance, acct: LaunchAccount,
  emit: { log: (line: string) => void; exit: (code: number | null, crashReport: string | null, hint: string | null) => void }
): Promise<void> {
  if (running.has(inst.id)) throw new Error('This instance is already running.');
  const v = await resolveVersion(inst.mc_version, inst.loader, inst.loader_version);
  const libs = collectLibraries(v);
  const jar = path.join(versionsDir(), v.jarId, `${v.jarId}.jar`);
  if (!fs.existsSync(jar)) throw new Error('Minecraft files are missing. Install the instance first.');
  const missing = libs.find((l) => !fs.existsSync(libAbsPath(l)));
  if (missing) throw new Error(`Missing library ${missing.relPath}. Reinstall the instance.`);

  const cp = [...libs.filter((l) => !l.extract).map(libAbsPath), jar].join(path.delimiter);
  const gd = gameDir(inst.id);
  const vars: Record<string, string> = {
    auth_player_name: acct.name, auth_uuid: acct.uuid, auth_access_token: acct.accessToken,
    auth_xuid: '', clientid: '', user_type: 'msa', user_properties: '{}',
    version_name: v.id, version_type: v.type ?? 'release',
    game_directory: gd, assets_root: assetsDir(), assets_index_name: v.assetIndex.id, game_assets: assetsDir(),
    natives_directory: nativesDir(inst.id), launcher_name: 'NOVA CLIENT', launcher_version: '0.1.0',
    classpath: cp, resolution_width: '854', resolution_height: '480'
  };

  let jvm: string[]; let game: string[];
  if (v.arguments) {
    jvm = expand(v.arguments.jvm ?? [], vars);
    game = expand(v.arguments.game ?? [], vars);
  } else { // pre-1.13 format
    jvm = ['-Djava.library.path=' + vars.natives_directory, '-cp', cp];
    game = String(v.minecraftArguments).split(' ').map((s) => s.replace(/\$\{([^}]+)\}/g, (_, k) => vars[k] ?? ''));
  }
  if (inst.quickPlay && JSON.stringify(v.arguments?.game ?? []).includes('quickPlayMultiplayer')) game.push('--quickPlayMultiplayer', inst.quickPlay);
  const args = [`-Xmx${inst.ramMb}M`, `-Xms${Math.min(1024, inst.ramMb)}M`, ...inst.extraJvm, ...jvm, v.mainClass, ...game];

  fs.mkdirSync(gd, { recursive: true });
  const child = spawn(inst.javaPath, args, { cwd: gd, windowsHide: true });
  running.set(inst.id, child);
  const startedAt = Date.now();
  let tail = '';
  const onData = (d: Buffer) => {
    for (const line of d.toString().split(/\r?\n/)) {
      if (!line) continue;
      const safe = redact(line, acct.accessToken);
      tail = (tail + '\n' + safe).slice(-6000);
      emit.log(safe);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', (e) => { running.delete(inst.id); reject(new Error(`Could not start Java: ${e.message}`)); });
  });
  child.once('exit', (code) => {
    running.delete(inst.id);
    let crash: string | null = null;
    const dir = path.join(gd, 'crash-reports');
    if (code !== 0 && fs.existsSync(dir)) {
      const newest = fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
        .filter((x) => x.t >= startedAt - 5000).sort((a, b) => b.t - a.t)[0];
      if (newest && isInside(gd, path.join(dir, newest.f))) crash = path.join(dir, newest.f);
    }
    emit.exit(code, crash, code !== 0 ? explainJavaError(tail) : null);
  });
}
