import si from 'systeminformation';
import os from 'os';

export interface HardwareInfo {
  cpuModel: string; cores: number; threads: number;
  totalRamMb: number; freeRamMb: number;
  gpus: { model: string; vramMb: number | null }[];
  disks: { mount: string; sizeGb: number; freeGb: number }[];
  osName: string;
}

export async function getHardware(): Promise<HardwareInfo> {
  const [cpu, gfx, fs] = await Promise.all([si.cpu(), si.graphics(), si.fsSize()]);
  return {
    cpuModel: `${cpu.manufacturer} ${cpu.brand}`.trim(),
    cores: cpu.physicalCores, threads: cpu.cores,
    totalRamMb: Math.round(os.totalmem() / 1048576), freeRamMb: Math.round(os.freemem() / 1048576),
    gpus: gfx.controllers.map((c) => ({ model: c.model, vramMb: c.vram ?? null })),
    disks: fs.map((d) => ({ mount: d.mount, sizeGb: Math.round(d.size / 1e9), freeGb: Math.round((d.size - d.used) / 1e9) })),
    osName: `${os.type()} ${os.release()}`
  };
}

/** Recommends Minecraft heap size: about 40% of installed RAM, clamped, leaving room for the OS. */
export function recommendRamMb(totalRamMb: number): number {
  const target = Math.floor((totalRamMb * 0.4) / 512) * 512;
  return Math.max(2048, Math.min(8192, target));
}
