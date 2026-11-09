import { readFile } from 'node:fs/promises';
import type { DeviceMuxOption, DevicePin } from '../core/types.js';

export interface PinMuxEntry {
  number?: number;
  name: string;
  type?: DevicePin['type'];
  port?: string;
  index?: number;
  caps?: string[];
  mux?: DeviceMuxOption[];
}

export interface PinMuxFile {
  devices: Record<string, Record<string, PinMuxEntry[]>>;
}

export function parsePinMux(text: string): PinMuxFile {
  const parsed = JSON.parse(text) as Partial<PinMuxFile>;
  if (!parsed.devices || typeof parsed.devices !== 'object') {
    throw new Error('pinmux 文件缺少 devices 对象');
  }
  for (const [device, packages] of Object.entries(parsed.devices)) {
    if (!packages || typeof packages !== 'object') throw new Error(`pinmux ${device} 缺少封装`);
    for (const [pkg, pins] of Object.entries(packages)) {
      if (!Array.isArray(pins)) throw new Error(`pinmux ${device}/${pkg} 必须是数组`);
      for (const pin of pins) {
        if (!pin || typeof pin.name !== 'string') throw new Error(`pinmux ${device}/${pkg} 存在无名引脚`);
      }
    }
  }
  return { devices: parsed.devices as PinMuxFile['devices'] };
}

export async function readPinMux(file: string): Promise<PinMuxFile> {
  return parsePinMux(await readFile(file, 'utf8'));
}

export function normalizePin(entry: PinMuxEntry): DevicePin {
  const match = entry.name.match(/^P([A-Z])(\d+)$/i);
  const port = entry.port ?? match?.[1]?.toUpperCase();
  const index = entry.index ?? (match ? Number(match[2]) : undefined);
  return {
    number: entry.number,
    name: entry.name,
    type: entry.type ?? (port ? 'io' : 'other'),
    ...(port ? { port } : {}),
    ...(index !== undefined ? { index } : {}),
    ...(entry.caps ? { caps: entry.caps } : {}),
    ...(entry.mux ? { mux: entry.mux } : {}),
  };
}
