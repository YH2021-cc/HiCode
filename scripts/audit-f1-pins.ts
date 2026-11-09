import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';

const root = process.cwd();
const pack = await loadPack(path.join(root, 'packs/st.stm32f1'));
const failures: { device: string; instance: string; reason: string }[] = [];
let checked = 0;

const pinless = /^(RTC|IWDG|WWDG|CRC|DMA|NVIC|BKP|PWR|FLASH|SYSCFG|DBGMCU|GPIO|RCC|TIM6|TIM7)$/;

for (const device of [...pack.devices.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  const project = {
    schema: 'mgcode.project/v1',
    name: 'audit',
    device: {
      id: device.id,
      package: device.packages[0]!.name,
      pack: `st.stm32f1@${pack.manifest.version}`,
    },
    sdk: { adapter: 'st-spl-f1', path: path.join(root, 'packages/st.spl.f1'), mode: 'reference' },
    toolchain: {
      id: 'cmake-gcc',
      compiler: 'gcc',
      generateUnderRoot: false,
      heapSize: '0x200',
      stackSize: '0x400',
    },
    clocks: { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 72_000_000 } },
    pins: {},
    peripherals: {},
    codegen: { outputDir: 'out', generateProject: true },
  } as any;
  let resolved: Awaited<ReturnType<typeof resolveProject>>;
  try {
    resolved = await resolveProject(project, { packsRoot: path.join(root, 'packs') });
  } catch {
    continue;
  }
  const candidates = new Set(
    resolved.pkg.pins.flatMap((pin) => (pin.mux ?? []).map((mux) => mux.signal)),
  );
  for (const peripheral of device.peripherals) {
    if (pinless.test(peripheral.instance)) continue;
    checked += 1;
    const prefix = peripheral.instance === 'CAN' ? 'CAN' : peripheral.instance;
    const hasPin = [...candidates].some(
      (signal) => signal.startsWith(`${prefix}_`) || signal.startsWith(`${prefix}1_`),
    );
    if (!hasPin) {
      failures.push({
        device: device.id,
        instance: peripheral.instance,
        reason: '器件外设存在，但当前封装没有任何对应信号引脚',
      });
    }
  }
}

console.log(JSON.stringify({ checked, failures: failures.length, list: failures }, null, 2));
