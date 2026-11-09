import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';
import { writeFiles } from '../src/codegen/writer.js';

const root = process.cwd();
const pack = await loadPack(path.join(root, 'packs/st.stm32f1'));
const device = pack.devices.get('st.stm32f1/STM32F103C8Tx');
if (!device) throw new Error('STM32F103C8Tx not found');

const dir = path.join(root, '.tmp-f1-mdk');
await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });

const project = {
  schema: 'mgcode.project/v1',
  name: 'mdk-test',
  device: {
    id: device.id,
    package: device.packages[0]!.name,
    pack: `st.stm32f1@${pack.manifest.version}`,
  },
  sdk: { adapter: 'st-spl-f1', path: path.join(root, 'packages/st.spl.f1'), mode: 'copy' },
  toolchain: {
    id: 'mdk',
    compiler: 'armcc',
    generateUnderRoot: false,
    heapSize: '0x200',
    stackSize: '0x400',
  },
  clocks: { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 72_000_000 } },
  pins: {
    PA9: { signal: 'USART1_TX' },
    PA10: { signal: 'USART1_RX' },
    PA0: { signal: 'TIM2_CH1' },
  },
  peripherals: {
    USART1: { mode: 'Asynchronous', params: { baudRate: 115200 } },
    TIM2: { mode: 'Enabled', params: { prescaler: 0, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 } },
  },
  nvic: { priorityGroup: 4 },
  codegen: { outputDir: 'out', generateProject: true },
} as any;

const resolved = await resolveProject(project, { packsRoot: path.join(root, 'packs') });
const vendor = await planSdkFiles(resolved);
const outDir = path.join(dir, 'out');
await writeFiles(outDir, renderProject(resolved), {
  generatorVersion: '0.1.0',
  deviceId: resolved.device.id,
  vendor,
});
await writeFile(path.join(dir, 'mdk-test.mgproj'), JSON.stringify(project, null, 2));

const uv4 = 'F:\\KEIL\\UV4\\UV4.exe';
const result = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
  execFile(uv4, ['-b', path.join(outDir, 'Project.uvprojx'), '-j0', '-o', path.join(dir, 'build.log')], (error, stdout, stderr) => {
    resolve({ code: error ? Number((error as any).code ?? 1) : 0, stdout, stderr });
  });
});
console.log(JSON.stringify({ code: result.code, stdout: result.stdout, stderr: result.stderr }, null, 2));
try {
  const log = await readFile(path.join(dir, 'build.log'), 'utf16le');
  console.log(log);
  if (log.includes('0 Error(s)')) process.exitCode = 0;
} catch {}
