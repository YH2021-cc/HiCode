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
      devices.set(device.id, device);
    }
  }

  const ips = new Map<string, IpSpec>();
  for (const pattern of manifest.contributes.ip ?? []) {
    for (const file of await expand(dir, pattern)) {
      const ip = await readValidated<IpSpec>('ip', file);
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
