import { safeStorage } from 'electron';
import { getDb, getSettings } from './db';
import { getInstance } from './instances';
import { analyze, crashSummary, PROFILES, tierOf, recommendedRam } from './perf';
import { listLocalMods } from './modrinth';
import { getHardware } from './hardware';

export function setAiKey(key: string) {
  if (!key) { getDb().prepare("DELETE FROM secrets WHERE key='aiKey'").run(); return; }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is unavailable, so NOVA will not save the key.');
  getDb().prepare("INSERT INTO secrets(key,value) VALUES('aiKey',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(safeStorage.encryptString(key).toString('base64'));
}
const getAiKey = (): string | null => {
  const r = getDb().prepare("SELECT value FROM secrets WHERE key='aiKey'").get() as any;
  return r ? safeStorage.decryptString(Buffer.from(r.value, 'base64')) : null;
};
export const hasAiKey = () => !!getAiKey();

export const history = () => getDb().prepare('SELECT role, content FROM ai_messages ORDER BY id').all();
export const clearHistory = () => getDb().prepare('DELETE FROM ai_messages').run();
const store = (role: string, content: string) => getDb().prepare('INSERT INTO ai_messages(role,content,created_at) VALUES(?,?,?)').run(role, content, Date.now());

export interface Reply { text: string; source: 'ai' | 'local'; note?: string; profile?: string }

async function buildContext(instanceId: string, shareInstance: boolean): Promise<string> {
  const a = await analyze(instanceId);
  const hw = a.hardware;
  const inst = getInstance(instanceId);
  const lines = [
    `CPU: ${hw.cpuModel} (${hw.cores} cores / ${hw.threads} threads)`, `RAM: ${hw.totalRamMb} MB installed, ${hw.freeRamMb} MB free`,
    `GPU: ${hw.gpus.map((g) => g.model).join(', ') || 'unknown'}`, `Hardware tier (0 low, 2 high): ${hw.tier}`, `Recommended Minecraft heap: ${hw.recommendedRamMb} MB`
  ];
  if (shareInstance) {
    lines.push(`Instance: ${inst.name}, Minecraft ${inst.mc_version}, ${inst.loader}${inst.loader_version ? ' ' + inst.loader_version : ''}`,
      `Allocated RAM: ${inst.ram_mb ?? 'default'} MB`, `JVM args: ${inst.jvm_args || '(none)'}`);
    if (inst.loader === 'fabric') lines.push('Installed mods: ' + (listLocalMods(instanceId).map((m) => `${m.name} ${m.version}${m.enabled ? '' : ' (disabled)'}`).join(', ') || 'none'));
    lines.push('Findings:\n' + a.findings.map((f) => `- [${f.severity}/${f.evidence}] ${f.title}: ${f.detail}`).join('\n'));
  }
  return lines.join('\n');
}

const SYSTEM = `You are NOVA AI, the assistant inside the NOVA CLIENT Minecraft launcher. You help with FPS, stutter, mods, Fabric compatibility, JVM settings and PvP configuration.
Rules: base advice on the context given. Say "possible" unless the context shows direct evidence. Never invent mod versions or compatibility; tell the user to check Modrinth or use the Optimize flow, which verifies compatibility. Never recommend cheats, aim assist or auto-clickers. Keep answers short and concrete. The user applies changes with the "Optimize my Minecraft" button, which shows every change first and can restore the original settings.`;

async function askProvider(question: string, context: string): Promise<string> {
  const s = getSettings(); const key = getAiKey();
  if (s.aiProvider === 'none' || !key) throw new Error('No AI provider configured');
  const past = (history() as { role: string; content: string }[]).slice(-12);
  const messages = [...past, { role: 'user', content: question }];
  const system = `${SYSTEM}\n\nContext:\n${context}`;
  if (s.aiProvider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: s.aiModel, max_tokens: 900, system, messages })
    });
    const j: any = await res.json();
    if (!res.ok) throw new Error(j?.error?.message ?? `HTTP ${res.status}`);
    return j.content.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');
  }
  const base = s.aiBaseUrl.replace(/\/$/, '');
  if (!base.startsWith('https://')) throw new Error('The AI base URL must use HTTPS.');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: s.aiModel, max_tokens: 900, messages: [{ role: 'system', content: system }, ...messages] })
  });
  const j: any = await res.json();
  if (!res.ok) throw new Error(j?.error?.message ?? `HTTP ${res.status}`);
  return j.choices[0].message.content;
}

// ---------- Local rules engine (always available) ----------

async function localAnswer(q: string, instanceId: string, share: boolean): Promise<Reply> {
  const t = q.toLowerCase();
  const hw = await getHardware();
  const tier = tierOf(hw);
  const a = share ? await analyze(instanceId) : null;
  const top = (a?.findings ?? []).filter((f) => f.severity !== 'info').slice(0, 4);
  const findingsText = top.length ? '\n\nWhat I found in your setup:\n' + top.map((f) => `• ${f.title}. ${f.detail}`).join('\n') : '';
  const mk = (text: string, profile?: string): Reply => ({ text, source: 'local', profile });

  if (/crash|exception|won'?t (start|launch)|closes? (immediately|on)/.test(t)) {
    if (!share) return mk('Allow NOVA AI to read this instance and ask again. I will check the latest crash report.');
    const c = crashSummary(instanceId);
    if (!c) return mk('I found no crash report or log for this instance yet. Launch the game once, then ask again.');
    return mk(`From ${c.source}:\n• Description: ${c.description ?? 'not found'}\n• Last error: ${c.cause ?? 'not found'}\n• Mods mentioned in the report (possible suspects, not confirmed): ${c.suspects.join(', ') || 'none'}\n\nNext steps: update or temporarily disable the suspects one at a time, and check Java 21 is selected.`);
  }
  if (/\bram\b|memory|allocate/.test(t)) {
    const rec = recommendedRam(hw, 1);
    return mk(`For ${Math.round(hw.totalRamMb / 1024)} GB of installed RAM, about ${rec} MB is a good Minecraft heap. More than that rarely helps and can lengthen garbage-collection pauses. Keep at least 4 GB free for Windows.${findingsText}`);
  }
  if (/stutter|spike|freeze|micro/.test(t)) {
    return mk(`Common causes of stutter, from most to least likely:\n• Heap too small or too large, which makes garbage collection pause.\n• Render distance or simulation distance too high for the CPU.\n• Background programs using CPU or disk.\n• VSync or shader load on a weak GPU.\nI cannot confirm which applies without live frame-time data (that arrives with the Fabric HUD mod).${findingsText}`, 'balanced');
  }
  if (/pvp|crystal|sword|ffa/.test(t)) {
    return mk(`For PvP, use the Competitive PvP profile: Sodium, Lithium, FerriteCore, ImmediatelyFast, Entity Culling, Dynamic FPS, VSync off, uncapped FPS, minimal particles, and entity distance at 100%. Use the Optimize button to preview and apply it.${findingsText}`, 'competitive-pvp');
  }
  if (/mod|install|sodium|lithium|remove|conflict|compatible/.test(t)) {
    const list = PROFILES.find((p) => p.id === (tier === 0 ? 'potato' : 'balanced'))!.mods.join(', ');
    return mk(`A solid base for your hardware: ${list}. I cannot verify compatibility from here. The Optimize button checks every mod against your Minecraft version and Fabric, resolves dependencies, and skips anything without a compatible build.${findingsText}`, tier === 0 ? 'potato' : 'balanced');
  }
  if (/fps|faster|performance|lag|slow|best (config|setting)/.test(t)) {
    const p = tier === 0 ? 'potato' : tier === 1 ? 'balanced' : 'maximum-fps';
    return mk(`Based on your hardware (${hw.cpuModel}, ${Math.round(hw.totalRamMb / 1024)} GB RAM), I suggest the ${PROFILES.find((x) => x.id === p)!.name} profile. The biggest gains usually come from Sodium, a sensible render distance, and the right RAM amount.${findingsText}`, p);
  }
  return mk(`I can help with FPS, stutter, RAM, mods, crashes and PvP settings. Try one of the suggested questions, or press "Optimize my Minecraft" to analyze this instance.${findingsText}`);
}

export async function ask(question: string, instanceId: string, share: boolean): Promise<Reply> {
  store('user', question);
  let reply: Reply;
  try {
    const ctx = await buildContext(instanceId, share);
    reply = { text: await askProvider(question, ctx), source: 'ai' };
  } catch (e: any) {
    reply = await localAnswer(question, instanceId, share);
    if (getSettings().aiProvider !== 'none') reply.note = `AI provider unavailable (${e.message}). Answered with NOVA's built-in rules.`;
  }
  store('assistant', reply.text);
  return reply;
}
