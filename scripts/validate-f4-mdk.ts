import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';
import { writeFiles } from '../src/codegen/writer.js';
import { injectTestDmaBuffers } from './test-dma-buffers.js';
import type { ProjectFile } from '../src/core/types.js';

const root = process.cwd();
const pack = await loadPack(path.join(root, 'packs/st.stm32f4'));
const base = path.join(root, '.tmp-f4-mdk-validation');
await rm(base, { recursive: true, force: true });
await mkdir(base, { recursive: true });

const failures: { device: string; reason: string }[] = [];
let built = 0;
for (const device of [...pack.devices.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  const dir = path.join(base, device.id.split('/')[1]!);
  const usart = device.peripherals.find((p) => p.instance === 'USART1') ?? device.peripherals.find((p) => p.instance.startsWith('USART'));
  const timer = device.peripherals.find((p) => p.instance === 'TIM2') ?? device.peripherals.find((p) => /^TIM\d+$/.test(p.instance));
  if (!usart || !timer) {
    failures.push({ device: device.id, reason: `缺少外设 ${!usart ? 'USART ' : ''}${!timer ? 'TIM' : ''}`.trim() });
    continue;
  }
  const project: ProjectFile = {
    schema: 'mgcode.project/v1',
    name: `f4-mdk-${device.id.split('/')[1]}`,
    device: { id: device.id, package: device.packages[0]!.name, pack: `st.stm32f4@${pack.manifest.version}` },
    sdk: { adapter: 'st-spl-f4', path: path.join(root, 'packages/st.spl.f4'), mode: 'copy' },
    toolchain: { id: 'mdk', compiler: 'armcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' },
    clocks: { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: Math.min(168_000_000, device.core.maxClockHz) } },
    pins: {},
    peripherals: {
      [usart.instance]: {
        mode: 'Asynchronous',
        params: { baudRate: 115200, wordLength: '8b', parity: 'none', stopBits: '1', flowControl: 'none', dataDirection: 'rx_tx' },
        nvic: { enabled: true, preempt: 0, sub: 0 },
      },
      [timer.instance]: {
        mode: 'Enabled',
        params: { prescaler: 0, counterPeriod: 999, clockMode: 'up', clockDivision: '1', clockSource: 'internal', ch1Mode: 'pwm', ch1Pulse: 500 },
        nvic: { enabled: true, preempt: 0, sub: 0 },
      },
    },
    codegen: { outputDir: 'out', generateProject: true, structure: process.env.STRUCTURE === 'current' ? 'current' : 'legacy' },
  };
  let cleanupTestDma: (() => Promise<void>) | null = null;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${project.name}.mgproj`), JSON.stringify(project, null, 2));
    const resolved = await resolveProject(project, { packsRoot: path.join(root, 'packs') });
    const outDir = path.join(dir, 'out');
    const vendor = await planSdkFiles(resolved);
    await writeFiles(outDir, renderProject(resolved), { generatorVersion: '0.1.0', deviceId: resolved.device.id, vendor });
    cleanupTestDma = await injectTestDmaBuffers(outDir);
    const logPath = path.join(dir, 'uv4.log');
    const code = await new Promise<number>((resolve) => {
      execFile('F:\\KEIL\\UV4\\UV4.exe', ['-b', path.join(outDir, 'MDK-ARM', 'Project.uvprojx'), '-j0', '-o', logPath], { env: { ...process.env, __COMPAT_LAYER: 'RunAsInvoker' } }, (error) => resolve(error ? Number((error as NodeJS.ErrnoException).code ?? 1) : 0));
    });
    let log = '';
    try { log = await readFile(logPath, 'utf8'); } catch {}
    if (!log.includes('0 Error(s)')) {
      const errors = log.split(/\r?\n/).filter((line) => /error:|Error\(s\)/.test(line)).slice(0, 10).join('\n');
      failures.push({ device: device.id, reason: errors || log.slice(-900) || `UV4 exit ${code}` });
    } else {
      built += 1;
    }
  } catch (error) {
    failures.push({ device: device.id, reason: error instanceof Error ? error.message : String(error) });
  } finally {
    await cleanupTestDma?.();
    if (!process.env.F4_KEEP) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  if (process.env.F4_LIMIT && failures.length + built >= Number(process.env.F4_LIMIT)) break;
}
if (!process.env.F4_KEEP) await rm(base, { recursive: true, force: true }).catch(() => undefined);
console.log(JSON.stringify({ total: pack.devices.size, built, failed: failures.length, failures }, null, 2));
