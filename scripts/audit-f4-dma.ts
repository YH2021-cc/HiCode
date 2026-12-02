import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { DMA_REQUEST_SPECS as REQUESTS } from '../app/shared/dma.js';

interface DevicePeripheral {
  instance: string;
  irq?: string[];
}

interface Device {
  id: string;
  displayName: string;
  peripherals: DevicePeripheral[];
}

const startupDir = join(
  repoRoot,
  'packages/st.spl.f4/Libraries/CMSIS/Device/ST/STM32F4xx/Source/Templates/arm',
);

function startupFor(device: Device): string {
  if (device.id.includes('F401')) return 'startup_stm32f401xx.s';
  if (/F427|F437/.test(device.id)) return 'startup_stm32f427_437xx.s';
  if (/F429|F439/.test(device.id)) return 'startup_stm32f429_439xx.s';
  return 'startup_stm32f40_41xxx.s';
}

const vectors = new Map<string, Set<string>>();
for (const file of [
  'startup_stm32f401xx.s',
  'startup_stm32f40_41xxx.s',
  'startup_stm32f427_437xx.s',
  'startup_stm32f429_439xx.s',
]) {
  const text = readFileSync(join(startupDir, file), 'utf8');
  vectors.set(
    file,
    new Set([...text.matchAll(/\b([A-Za-z0-9_]+)_IRQHandler\b/g)].map((match) => `${match[1]}_IRQn`)),
  );
}

const deviceDir = join(repoRoot, 'packs/st.stm32f4/devices');
const devices = readdirSync(deviceDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(join(deviceDir, file), 'utf8')) as Device);

const requestNames = new Set<string>();
const duplicateRequests = new Set<string>();
for (const request of REQUESTS) {
  if (requestNames.has(request.request)) duplicateRequests.add(request.request);
  requestNames.add(request.request);
}

const errors: string[] = [];
let checked = 0;
const lines = [
  '# STM32F4 104 型号 × 全外设 DMA 组合检查',
  '',
  `型号数：${devices.length}`,
  `DMA 请求条目：${REQUESTS.length}`,
  '',
  '| 型号 | 可用 DMA | DMA 请求数 | 校验组合数 |',
  '|---|---:|---:|---:|',
];

for (const device of devices) {
  const instances = new Set(device.peripherals.map((item) => item.instance));
  const controllers = ['DMA1', 'DMA2'];
  const vectorSet = vectors.get(startupFor(device))!;
  const applicable = REQUESTS.filter((request) => instances.has(request.instance));
  let modelChecked = 0;

  for (const request of applicable) {
    const streams = request.streams.filter((stream) => {
      const controller = stream.split(' ')[0]!;
      return controllers.includes(controller);
    });
    if (streams.length === 0) {
      errors.push(
        `${device.displayName}/${request.request}: 没有可用 DMA 控制器（${request.streams.join(', ')}）`,
      );
      continue;
    }
    if (request.channel < 0 || request.channel > 7) {
      errors.push(`${device.displayName}/${request.request}: Channel ${request.channel} 越界`);
    }
    for (const stream of streams) {
      const match = /^(DMA[12]) Stream([0-7])$/.exec(stream);
      if (!match) {
        errors.push(`${device.displayName}/${request.request}: 非法 Stream ${stream}`);
        continue;
      }
      const irq = `${match[1]}_Stream${match[2]}_IRQn`;
      if (!vectorSet.has(irq)) {
        errors.push(`${device.displayName}/${request.request}: 启动文件缺少 ${irq}`);
      }
      modelChecked += 1;
    }
  }
  checked += modelChecked;
  lines.push(
    `| ${device.displayName} | ${controllers.join('/') || '-'} | ${applicable.length} | ${modelChecked} |`,
  );
}

lines.push(
  '',
  `总校验组合：${checked}`,
  `错误：${errors.length}`,
  `重复请求名：${duplicateRequests.size}`,
  '',
  ...errors.map((error) => `- ${error}`),
);
writeFileSync(join(repoRoot, '.audit/f4-dma-combination-audit.md'), `${lines.join('\n')}\n`);

console.log(
  JSON.stringify(
    {
      models: devices.length,
      requests: REQUESTS.length,
      checked,
      errors: errors.length,
      duplicateRequests: [...duplicateRequests],
    },
    null,
    2,
  ),
);
