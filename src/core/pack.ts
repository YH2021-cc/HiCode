import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { readValidated, readJson } from './json.js';
import type {
  ClockSpec,
  DeviceDescriptor,
  Dialect,
  IpSpec,
  PackManifest,
} from './types.js';

export interface LoadedPack {
  dir: string;
  manifest: PackManifest;
  dialect: Dialect;
  devices: Map<string, DeviceDescriptor>;
  ips: Map<string, IpSpec>;
  clocks: Map<string, ClockSpec>;
  templatesRoot: string;
}

const packCache = new Map<string, { mtimeMs: number; promise: Promise<LoadedPack> }>();

export async function loadPack(dir: string): Promise<LoadedPack> {
  let mtimeMs = 0;
  try { mtimeMs = (await stat(join(dir, 'pack.json'))).mtimeMs; } catch { /* 让加载过程给出原始错误 */ }
  const cached = packCache.get(dir);
  if (cached && cached.mtimeMs === mtimeMs) return cached.promise;
  const promise = loadPackUncached(dir);
  packCache.set(dir, { mtimeMs, promise });
  return promise;
}

async function loadPackUncached(dir: string): Promise<LoadedPack> {
  const manifest = await readValidated<PackManifest>('pack', join(dir, 'pack.json'));

  const devices = new Map<string, DeviceDescriptor>();
  for (const pattern of manifest.contributes.devices) {
    for (const file of await expand(dir, pattern)) {
      const device = await readValidated<DeviceDescriptor>('device', file);
      const chip = device.id.split('/').pop()!;
      const f0 = chip.startsWith('STM32F0');
      // Some F0 packs preserve the oscillator/boot suffix in the pin name.
      // Keep the project key intact, but expose the real GPIO and EXTI index everywhere.
      if (f0) for (const pkg of device.packages) for (const pin of pkg.pins) {
        if (pin.type !== 'io' || !/^(PF11BOOT0|PC14OSC32_IN|PC15OSC32_OUT)$/.test(pin.name)) continue;
        pin.port ??= pin.name.charAt(1);
        pin.index ??= Number(pin.name.slice(2, 4));
      }
      const hasSignal = (name: string) => device.packages.some(pkg =>
        pkg.pins.some(pin => pin.mux?.some(m => m.signal === name)));
      if (chip.startsWith('STM32F100') && hasSignal('CEC') &&
          !device.peripherals.some(d => d.instance.endsWith('CEC'))) {
        device.peripherals.push({ instance: 'HDMI_CEC', ip: 'cec-f1', base: '0x40007800',
          bus: 'APB1', signals: ['CEC'], irq: ['CEC_IRQn'] });
      }
      for (const dev of device.peripherals) {
        const name = dev.instance;
        if (!/^U(S)?ART\d+$/.test(name)) continue;
        if (f0 && /^USART[678]$/.test(name)) dev.bus = 'APB2';
        if (/^UART[78]$/.test(name)) dev.ip = 'uart-f4';
        const exclude = new Set(dev.excludeModes);
        // F0 sci2_v2_0 lacks LIN, IrDA and smart card. SPL extended functions require USART1..3.
        const reduced = (name === 'USART2' && /^STM32F0(30.8|42|48|51|58|70.6)/.test(chip))
          || (name === 'USART3' && /^STM32F07[0128]/.test(chip));
        if (f0 && (reduced || /^USART[4-8]$/.test(name))) {
          for (const mode of ['LIN', 'IrDA', 'SmartCard', 'Modbus Communication']) exclude.add(mode);
        }
        if (!hasSignal(name + '_CK') || name.startsWith('UART')) {
          exclude.add('Synchronous');
          exclude.add('SmartCard');
        }
        dev.excludeModes = [...exclude];
      }
      devices.set(device.id, device);
    }
  }

  const ips = new Map<string, IpSpec>();
  for (const pattern of manifest.contributes.ip ?? []) {
    for (const file of await expand(dir, pattern)) {
      const ip = await readValidated<IpSpec>('ip', file);
      const asyncMode = ip.modes.find(m => m.id === 'Asynchronous');
      if (ip.kind === 'serial' && asyncMode) {
        if (!ip.modes.some(m => m.id === 'Synchronous'))
          ip.modes.splice(1, 0, { ...asyncMode, id: 'Synchronous', label: { en: 'Synchronous' },
            requires: ['TX', 'RX', 'CK'], optional: [] });
        if (manifest.id === 'st.stm32f0')
          ip.modes.push({ ...asyncMode, id: 'Modbus Communication', label: { en: 'Modbus Communication' } });
      }
      ips.set(ip.id, ip);
    }
  }

  const clocks = new Map<string, ClockSpec>();
  for (const pattern of manifest.contributes.clocks ?? []) {
    for (const file of await expand(dir, pattern)) {
      const clock = await readValidated<ClockSpec>('clock', file);
      clocks.set(relative(dir, file), clock);
    }
  }

  let dialect: Dialect = { id: 'none', types: {}, functions: {}, macros: {} };
  const dialectFiles = manifest.contributes.dialects ?? [];
  if (dialectFiles.length > 0) {
    dialect = await readJson<Dialect>(join(dir, dialectFiles[0]!));
  }

  return {
    dir,
    manifest,
    dialect,
    devices,
    ips,
    clocks,
    templatesRoot: join(dir, manifest.contributes.templates?.root ?? 'templates'),
  };
}

async function expand(dir: string, pattern: string): Promise<string[]> {
  if (!pattern.includes('*')) return [join(dir, pattern)];

  const slash = pattern.lastIndexOf('/');
  const subdir = slash >= 0 ? pattern.slice(0, slash) : '';
  const glob = slash >= 0 ? pattern.slice(slash + 1) : pattern;
  const suffix = glob.replace(/^\*/, '');
  const base = join(dir, subdir);
  const entries = await readdir(base);
  return entries
    .filter((name) => name.endsWith(suffix))
    .sort()
    .map((name) => join(base, name));
}

function relative(root: string, file: string): string {
  return file
    .slice(root.length + 1)
    .replaceAll('\\', '/');
}
