export interface Instance {
  id: string; name: string; mc_version: string; loader: 'vanilla' | 'fabric'; loader_version: string | null;
  java_path: string | null; ram_mb: number | null; jvm_args: string | null; notes: string;
  installed: number; created_at: number; last_played: number | null;
}
export interface Account { uuid: string; name: string; active: boolean }
export interface JavaInfo { path: string; version: string; major: number; is64: boolean; managed: boolean }
export interface Hardware {
  cpuModel: string; cores: number; threads: number; totalRamMb: number; freeRamMb: number;
  gpus: { model: string; vramMb: number | null }[]; disks: { mount: string; sizeGb: number; freeGb: number }[];
  osName: string; recommendedRamMb: number;
}
export interface Settings {
  theme: string; defaultRamMb: number; defaultJavaPath: string; defaultJvmArgs: string; azureClientId: string; closeOnLaunch: boolean;
  aiProvider: 'none' | 'anthropic' | 'openai'; aiModel: string; aiBaseUrl: string; accent: string; bgImage: string; autoBackupHours: number; backupKeep: number; autoBackupSaves: boolean; closeBehavior: 'quit' | 'tray';
}

declare global {
  interface Window {
    nova: { invoke: (ch: string, ...a: unknown[]) => Promise<{ ok: boolean; data?: any; error?: string }>; on: (ch: string, cb: (d: any) => void) => () => void; pathForFile: (f: File) => string };
  }
}

export async function call<T = any>(channel: string, ...args: unknown[]): Promise<T> {
  const r = await window.nova.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error ?? 'Unknown error');
  return r.data as T;
}
export const on = (ch: string, cb: (d: any) => void) => window.nova.on(ch, cb);
