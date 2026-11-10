import { readFile } from 'node:fs/promises';
import type { DeviceDescriptor, PackManifest } from '../core/types.js';
import type { ImportedDevice, VendorPackDraft } from './types.js';
import type { PinMuxFile } from './pinmux.js';
import { normalizePin } from './pinmux.js';
import type { SvdPeripheral } from './svd.js';

const CORE_MAP: Record<string, DeviceDescriptor['core']['arch']> = {
  'cortex-m0': 'cortex-m0',
  'cortex-m0+': 'cortex-m0plus',
  'cortex-m0plus': 'cortex-m0plus',
  'cortex-m3': 'cortex-m3',
  'cortex-m4': 'cortex-m4',
  'cortex-m7': 'cortex-m7',
  'cortex-m33': 'cortex-m33',
};

function decodeXml(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function attr(text: string, name: string): string | undefined {
  const match = text.match(new RegExp(`\\b${name}="([^"]*)"`));
  return match ? decodeXml(match[1]!) : undefined;
}

export function parseByteSize(value: string | undefined): number {
  if (!value) return 0;
  const match = value.trim().match(/^(0x[0-9a-f]+|\d+(?:\.\d+)?)\s*([kmgt]?)b?$/i);
  if (!match) return 0;
  const base = match[1]!.startsWith('0x') ? Number.parseInt(match[1]!.slice(2), 16) : Number(match[1]);
  const suffix = match[2]!.toLowerCase();
  return Math.round(base * ({ k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 }[suffix as 'k' | 'm' | 'g' | 't'] ?? 1));
}

const PACKAGE_CODES: Record<string, { name: string; pinCount: number }> = {
  T: { name: 'LQFP36', pinCount: 36 },
  C: { name: 'LQFP48', pinCount: 48 },
  R: { name: 'LQFP64', pinCount: 64 },
  V: { name: 'LQFP100', pinCount: 100 },
  Z: { name: 'LQFP144', pinCount: 144 },
  I: { name: 'BGA176', pinCount: 176 },
  B: { name: 'LQFP208', pinCount: 208 },
};

function gd32ExtraMux(pinName: string): string | undefined {
  if (pinName === 'PA4') return 'DAC0_OUT0';
  if (pinName === 'PA5') return 'DAC0_OUT1';
  return undefined;
}

function normalizeKvSignal(signal: string): string {
  return signal
    .replace(/USART([1-9])/g, (_, n) => `USART${Number(n) - 1}`)
    .replace(/SPI([1-9])/g, (_, n) => `SPI${Number(n) - 1}`)
    .replace(/I2C([1-9])/g, (_, n) => `I2C${Number(n) - 1}`)
    .replace(/ADC[0-9]+_IN(\d+)/g, 'ADC012_IN$1')
    .replace(/TIM([1-9])_CH([1-4])/g, (_, n, ch) => `TIMER${Number(n) - 1}_CH${Number(ch) - 1}`)
    .replace(/TIM([1-9])/g, (_, n) => `TIMER${Number(n) - 1}`);
}

function officialRam(name: string, fallback: number): number {
  const upper = name.toUpperCase();
  if (/^GD32F4(05|07)/.test(upper)) return 196_608;
  return fallback;
}

function officialMaxClock(name: string, fallback: number): number {
  const upper = name.toUpperCase();
  if (/^GD32F4(03|05|07)/.test(upper)) return 168_000_000;
  if (/^GD32F4(25|27|50)/.test(upper)) return 200_000_000;
  if (/^GD32F470/.test(upper)) return 240_000_000;
  return fallback;
}

export function parseCmsisPdsc(xml: string, source = 'package.pdsc'): ImportedDevice[] {
  const devices: ImportedDevice[] = [];
  for (const match of xml.matchAll(/<device\b([^>]*)>([\s\S]*?)<\/device>/g)) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const name = attr(attrs, 'Dname');
    if (!name) continue;
    const before = xml.slice(0, match.index);
    const familyStart = before.lastIndexOf('<family');
    const familyClose = before.lastIndexOf('</family>');
    const familyAttrs = familyStart > familyClose ? before.slice(familyStart).split('>')[0] ?? '' : '';
    const subStart = before.lastIndexOf('<subFamily');
    const subClose = before.lastIndexOf('</subFamily>');
    const subBlock = subStart > subClose ? xml.slice(subStart, xml.indexOf('</subFamily>', subStart)) : '';
    const familyBlock = familyStart > familyClose ? xml.slice(familyStart, xml.indexOf('</family>', familyStart)) : '';
    const processor = (familyBlock.match(/<processor\b([^>]*)\/?>(?!\s*<\/processor>)/)?.[1] ?? '')
      + (subBlock.match(/<processor\b([^>]*)\/?>(?!\s*<\/processor>)/)?.[1] ?? '');
    const coreName = (attr(attrs, 'Dcore') ?? attr(processor, 'Dcore') ?? attr(body, 'Dcore') ?? 'Cortex-M0').toLowerCase();
    const core = CORE_MAP[coreName] ?? 'cortex-m0';
    const clock = Number(attr(attrs, 'Dclock') ?? attr(processor, 'Dclock') ?? attr(attrs, 'DmaxClock') ?? 0);
    let flash = 0;
    let ram = 0;
    for (const memory of body.matchAll(/<memory\b([^>]*)\/?>/g)) {
      const memoryAttrs = memory[1] ?? '';
      const memoryName = (attr(memoryAttrs, 'name') ?? attr(memoryAttrs, 'id') ?? '').toUpperCase();
      const size = parseByteSize(attr(memoryAttrs, 'size'));
      if (/IROM|FLASH|ROM/.test(memoryName)) flash = Math.max(flash, size);
      if (/IRAM|RAM/.test(memoryName)) ram = Math.max(ram, size);
    }
    const packages: Array<{ name: string; pinCount?: number }> = [];
    for (const packageMatch of body.matchAll(/<package\b([^>]*)\/?>/g)) {
      const packageAttrs = packageMatch[1] ?? '';
      const packageName = attr(packageAttrs, 'name') ?? attr(packageAttrs, 'Dname');
      if (!packageName) continue;
      const pinCountMatch = packageName.match(/(\d+)/);
      packages.push({ name: packageName, pinCount: pinCountMatch ? Number(pinCountMatch[1]) : undefined });
    }
    if (packages.length === 0) {
      const code = (name.match(/([A-Z])([A-Z])$/i)?.[1] ?? name.match(/([A-Z])(\d+)$/i)?.[1] ?? name.match(/([A-Z])$/i)?.[1])?.toUpperCase();
      const known = code ? PACKAGE_CODES[code] : undefined;
      packages.push(known ? { name: known.name, pinCount: known.pinCount } : { name: 'Package', pinCount: undefined });
    }
    devices.push({
      name,
      family: attr(attrs, 'Dfamily') ?? attr(familyAttrs, 'Dfamily') ?? 'Unknown',
      subFamily: attr(attrs, 'DsubFamily') ?? attr(subBlock.split('>')[0] ?? '', 'DsubFamily'),
      vendor: attr(attrs, 'Dvendor') ?? attr(familyAttrs, 'Dvendor') ?? 'Unknown',
      core: {
        arch: core,
        maxClockHz: officialMaxClock(name, clock > 0 ? clock : 1),
        fpu: core === 'cortex-m4' || core === 'cortex-m7' ? true : false,
        nvicPrioBits: 4,
      },
      memory: { flash: Math.max(1, flash), ram: officialRam(name, Math.max(1, ram)) },
      packages,
      source,
    });
  }
  return devices;
}

export interface ImportOptions {
  packId: string;
  displayName?: string;
  version?: string;
  sdkAdapter?: string;
  outDir?: string;
  pinmux?: PinMuxFile;
  peripherals?: SvdPeripheral[];
}

export function toPackDraft(devices: ImportedDevice[], options: ImportOptions): VendorPackDraft {
  const warnings: string[] = [];
  const manifest: PackManifest = {
    schema: 'mgcode.pack/v1',
    id: options.packId,
    name: options.displayName ?? options.packId,
    displayName: options.displayName ?? options.packId,
    version: options.version ?? '0.1.0',
    coreApi: '^0.1.0',
    vendor: devices[0]?.vendor ?? 'Unknown',
    activationEvents: [],
    contributes: {
      devices: ['devices/*.json'],
      ip: ['ip/*.json'],
      clocks: ['clock/*.json'],
      dialects: [],
      templates: { root: 'templates', backends: [] },
    },
  };
  const out: DeviceDescriptor[] = devices.map((device) => {
    const pinPackages = options.pinmux?.devices[device.name];
    const packages = device.packages.map((pkg) => ({
      name: pkg.name,
      pinCount: pkg.pinCount,
      pins: (pinPackages?.[pkg.name] ?? []).map((pin) => normalizePin(options.packId.includes('gd32f10x')
        ? { ...pin, mux: [...(pin.mux ?? []).map((entry) => ({ ...entry, signal: normalizeKvSignal(entry.signal) })), ...(gd32ExtraMux(pin.name) && !(pin.mux ?? []).some((entry) => normalizeKvSignal(entry.signal) === gd32ExtraMux(pin.name)) ? [{ signal: gd32ExtraMux(pin.name)!, af: 'ANALOG' }] : [])] }
        : pin)),
    }));
    return ({
    schema: 'mgcode.device/v1',
    id: `${options.packId}/${device.name.replace(/[^A-Za-z0-9_]/g, '_')}`,
    displayName: device.name,
    vendor: device.vendor,
    family: device.family,
    series: device.subFamily ?? device.family,
    coverage: 'partial',
    core: device.core,
    memory: device.memory,
    voltage: { min: 1.8, max: 3.6 },
    packages,
    peripherals: (options.peripherals ?? []).map((peripheral) => ({
      instance: peripheral.name,
      ip: /^(USART|UART)/.test(peripheral.name) ? 'generic-uart' : 'svd',
      base: peripheral.baseAddress,
      bus: 'AHB1' as const,
      irq: peripheral.interrupts.map((interrupt) => interrupt.name),
    })),
    clock: 'clock/generic.json',
    sdk: { adapter: options.sdkAdapter ?? 'generic' },
    });
  });
  if (!options.pinmux) {
    warnings.push('未提供 pinmux；器件已导入但引脚复用为空。');
  }
  if (!options.peripherals?.length) {
    warnings.push('未提供 SVD；外设基地址和中断为空。');
  }
  if (devices.some((device) => device.packages.every((pkg) => !pkg.pinCount))) {
    warnings.push('部分器件封装无法从封装名推导引脚数，需要 vendor pin map 补齐。');
  }
  return { manifest, devices: out, warnings };
}

export async function readCmsisPdsc(file: string): Promise<ImportedDevice[]> {
  return parseCmsisPdsc(await readFile(file, 'utf8'), file);
}
