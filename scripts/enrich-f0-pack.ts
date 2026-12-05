import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

type Json = Record<string, any>;

const root = process.cwd();
const packDir = path.join(root, 'packs/st.stm32f0');
const tempDir = path.join(root, '.tmp-cubemx-db');
const apply = process.env.F0_APPLY === '1';

function findCubeMxZip(): string {
  if (process.env.STM32CUBEMX_DB) return process.env.STM32CUBEMX_DB;
  const base = path.join(os.homedir(), '.stm32cubemx', 'databases');
  if (existsSync(base)) {
    const dirs = readdirSync(base, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('DB.'))
      .map((entry) => entry.name)
      .sort()
      .reverse();
    for (const dir of dirs) {
      const zipName = readdirSyncSafe(path.join(base, dir)).find((name) => /^stm32cube_db_.*\.zip$/.test(name));
      if (zipName) return path.join(base, dir, zipName);
    }
  }
  throw new Error('閺堫亝澹橀崚?STM32CubeMX 閺佺増宓佹惔?ZIP閿涘矁顕拋鍓х枂 STM32CUBEMX_DB');
}

function readdirSyncSafe(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function attrs(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of text.matchAll(/([A-Za-z_][\w.-]*)="([^"]*)"/g)) result[match[1]!] = match[2]!;
  return result;
}

function normalizePin(name: string): string {
  return name.split('-')[0]!.trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function flashCapacityKB(deviceName: string): number | null {
  // STM32F0 part numbering: the character before the package suffix selects
  // flash density (4=16 KB, 6=32 KB, 8=64 KB, B=128 KB, C=256 KB).
  const match = /^STM32F\d{3}[A-Z]([0-9A-Z])(?:T|U|H|Y|P)x$/.exec(deviceName);
  if (!match) return null;
  return ({ '4': 16, '6': 32, '8': 64, B: 128, C: 256 } as Record<string, number>)[match[1]!] ?? null;
}

function mcuNameRegex(stem: string): RegExp {
  let output = '^';
  let index = 0;
  for (;;) {
    const open = stem.indexOf('(', index);
    if (open < 0) {
      output += escapeRegExp(stem.slice(index));
      break;
    }
    output += escapeRegExp(stem.slice(index, open));
    const close = stem.indexOf(')', open);
    const body = stem.slice(open + 1, close).replace(/-/g, '');
    output += `[${body}]`;
    index = close + 1;
  }
  return new RegExp(`${output}$`);
}

async function main(): Promise<void> {
  const zip = findCubeMxZip();
  console.log(`CubeMX DB: ${zip}`);
  await rm(tempDir, { recursive: true, force: true });
  await mkdir(tempDir, { recursive: true });
  const listing = execFileSync('tar', ['-tf', zip], { encoding: 'utf8' }).split(/\r?\n/);
  const wanted = listing.filter(
    (name) =>
      /^db\/mcu\/STM32F0.*\.xml$/.test(name) ||
      /^db\/mcu\/IP\/(GPIO|DMA|NVIC)-STM32F0.*_Modes\.xml$/.test(name),
  );
  const listFile = path.join(root, '.tmp-cubemx-db-files.txt');
  await writeFile(listFile, wanted.join('\n'), 'utf8');
  execFileSync('tar', ['-xf', zip, '-C', tempDir, '-T', listFile], { stdio: 'inherit' });
  await rm(listFile, { force: true });

  const mcuDir = path.join(tempDir, 'db/mcu');
  const ipDir = path.join(tempDir, 'db/mcu/IP');
  const mcuFiles = (await readdir(mcuDir)).filter((name) => /^STM32F0.*\.xml$/.test(name));
  const gpioFiles = new Map<string, string>();
  const dmaFiles = new Map<string, string>();
  const nvicFiles = new Map<string, string>();
  for (const name of await readdir(ipDir)) {
    let match = /^GPIO-(STM32F0[^_]+)_gpio_v[\d_]+_Modes\.xml$/.exec(name);
    if (match) gpioFiles.set(match[1]!, path.join(ipDir, name));
    match = /^DMA-(STM32F0[^_]+)_dma_v[\d_]+_Modes\.xml$/.exec(name);
    if (match) dmaFiles.set(match[1]!, path.join(ipDir, name));
    match = /^NVIC-(STM32F0[^_]+)_Modes\.xml$/.exec(name);
    if (match) nvicFiles.set(match[1]!, path.join(ipDir, name));
  }

  const mcuByName = new Map<string, { file: string; refName: string; gpio: string; dma: string; nvic: string }>();
  const mcuPatterns: { pattern: RegExp; entry: any }[] = [];
  for (const name of mcuFiles) {
    const file = path.join(mcuDir, name);
    const xml = await readFile(file, 'utf8');
    const mcuMatch = /<Mcu\b([^>]*)>/.exec(xml);
    if (!mcuMatch) continue;
    const mcuAttrs = attrs(mcuMatch[1]!);
    const gpio = /<IP\b([^>]*InstanceName="GPIO"[^>]*)\/>/.exec(xml)?.[1] ?? '';
    const dma = /<IP\b([^>]*InstanceName="DMA"[^>]*)\/>/.exec(xml)?.[1] ?? '';
    const nvic = /<IP\b([^>]*InstanceName="NVIC"[^>]*)\/>/.exec(xml)?.[1] ?? '';
    const entry = {
      file,
      refName: mcuAttrs.RefName ?? '',
      gpio: attrs(gpio).Version ?? '',
      dma: attrs(dma).Version ?? '',
      nvic: attrs(nvic).Version ?? '',
      flashKB: Number(/<Flash>(\d+)<\/Flash>/.exec(xml)?.[1] ?? NaN),
      ramKB: Number(/<Ram>(\d+)<\/Ram>/.exec(xml)?.[1] ?? NaN),
      ioNb: Number(/<IONb>(\d+)<\/IONb>/.exec(xml)?.[1] ?? NaN),
      ipInstances: [...xml.matchAll(/<IP\b[^>]*InstanceName="([^"]+)"/g)].map((match) => match[1]!),
    };
    mcuByName.set(name.replace(/\.xml$/, ''), entry);
    mcuPatterns.push({ pattern: mcuNameRegex(name.replace(/\.xml$/, '')), entry });
  }

  const gpioCache = new Map<string, Map<string, Map<string, string>>>();
  const loadGpio = async (family: string) => {
    const cached = gpioCache.get(family);
    if (cached) return cached;
    const file = gpioFiles.get(family);
    const result = new Map<string, Map<string, string>>();
    if (file) {
      const xml = await readFile(file, 'utf8');
      for (const pinMatch of xml.matchAll(/<GPIO_Pin\b([^>]*)>([\s\S]*?)<\/GPIO_Pin>/g)) {
        const pinName = normalizePin(attrs(pinMatch[1]!).Name ?? '');
        if (!pinName) continue;
        const signals = new Map<string, string>();
        for (const signalMatch of pinMatch[2]!.matchAll(/<PinSignal\b([^>]*)>([\s\S]*?)<\/PinSignal>/g)) {
          const signal = attrs(signalMatch[1]!).Name ?? '';
          const af = /GPIO_AF(\d+)_/.exec(signalMatch[2]!);
          if (signal && af) signals.set(signal, af[1]!);
        }
        result.set(pinName, signals);
      }
    }
    gpioCache.set(family, result);
    return result;
  };

  const nvicCache = new Map<string, Map<string, string[]>>();
  const loadNvic = async (family: string) => {
    const cached = nvicCache.get(family);
    if (cached) return cached;
    const file = nvicFiles.get(family);
    const result = new Map<string, string[]>();
    if (file) {
      const xml = await readFile(file, 'utf8');
      for (const match of xml.matchAll(/<PossibleValue\b([^>]*)\/>/g)) {
        const value = attrs(match[1]!).Value ?? '';
        const parts = value.split(':');
        const irq = parts[0]?.replace(/&.*$/, '') ?? '';
        if (!/_IRQn$/.test(irq)) continue;
        const owners = (parts[2] ?? '').split(',').map((owner) => owner.trim()).filter(Boolean);
        for (const owner of owners) {
          const list = result.get(owner) ?? [];
          if (!list.includes(irq)) list.push(irq);
          result.set(owner, list);
        }
      }
    }
    nvicCache.set(family, result);
    return result;
  };

  const dmaCache = new Map<string, Map<string, { channel: number; direction: string }>>();
  const loadDma = async (family: string) => {
    const cached = dmaCache.get(family);
    if (cached) return cached;
    const file = dmaFiles.get(family);
    const directions = new Map<string, string>();
    const result = new Map<string, { channel: number; direction: string }>();
    if (file) {
      const xml = await readFile(file, 'utf8');
      for (const match of xml.matchAll(/<RefMode\b([^>]*)>([\s\S]*?)<\/RefMode>/g)) {
        const comment = attrs(match[1]!).Comment ?? '';
        if (!comment || comment === 'DMA_Request') continue;
        const directionMatch = /<Parameter Name="Direction">[\s\S]*?<PossibleValue>([^<]+)<\/PossibleValue>/.exec(match[2]!);
        const raw = directionMatch?.[1] ?? '';
        const direction =
          raw === 'DMA_PERIPH_TO_MEMORY'
            ? 'p2m'
            : raw === 'DMA_MEMORY_TO_PERIPH'
              ? 'm2p'
              : /_(RX|UP)$/.test(comment)
                ? 'p2m'
                : 'm2p';
        directions.set(comment, direction);
      }
      for (const match of xml.matchAll(/<Mode Name="DMA1_Channel(\d+)">([\s\S]*?)<\/ModeLogicOperator>\s*<\/Mode>/g)) {
        const channel = Number(match[1]);
        const block = match[2]!;
        for (const mode of block.matchAll(/<Mode Name="([^"]+)">/g)) {
          const request = mode[1]!;
          if (request === 'MEMTOMEM' || request === 'DMA1' || request.startsWith('DMA1_Channel')) continue;
          if (!result.has(request)) {
            result.set(request, { channel, direction: directions.get(request) ?? (/_(RX|UP)$/.test(request) ? 'p2m' : 'm2p') });
          }
        }
      }
    }
    dmaCache.set(family, result);
    return result;
  };

  const baseMap: Record<string, string> = {
    TIM2: '0x40000000', TIM3: '0x40000400', TIM6: '0x40001000', TIM7: '0x40001400',
    TIM14: '0x40002000', SPI2: '0x40003800', USART2: '0x40004400', USART3: '0x40004800',
    USART4: '0x40004C00', USART5: '0x40005000', USART6: '0x40011400', USART7: '0x40011800', USART8: '0x40011C00',
    I2C1: '0x40005400', I2C2: '0x40005800', CAN: '0x40006400',
    CRC: '0x40023000', IWDG: '0x40003000', WWDG: '0x40002C00', RTC: '0x40002800',
    DMA: '0x40020000', DMA1: '0x40020000', NVIC: '0xE000E100',
    I2S1: '0x40013000', I2S2: '0x40003800',
    COMP1: '0x4001001C', COMP2: '0x4001001C',
    DAC: '0x40007400', DAC1: '0x40007400', ADC: '0x40012400', ADC1: '0x40012400',
    HDMI_CEC: '0x40007800', CEC: '0x40007800', USB: '0x40005C00', TSC: '0x40024000',
    TIM1: '0x40012C00', SPI1: '0x40013000', USART1: '0x40013800', TIM15: '0x40014000',
    TIM16: '0x40014400', TIM17: '0x40014800', DMA1: '0x40020000', RCC: '0x40021000',
    GPIO: '0x48000000', GPIOA: '0x48000000', GPIOB: '0x48000400', GPIOC: '0x48000800',
    GPIOD: '0x48000C00', GPIOE: '0x48001000', GPIOF: '0x48001400',
  };
  const busMap: Record<string, string> = {
    TIM1: 'APB2', TIM15: 'APB2', TIM16: 'APB2', TIM17: 'APB2', SPI1: 'APB2', USART1: 'APB2',
    ADC: 'APB2', ADC1: 'APB2',
    TIM2: 'APB1', TIM3: 'APB1', TIM6: 'APB1', TIM7: 'APB1', TIM14: 'APB1', SPI2: 'APB1',
    USART2: 'APB1', USART3: 'APB1', USART4: 'APB1', USART5: 'APB1', USART6: 'APB1', USART7: 'APB1', USART8: 'APB1',
    I2C1: 'APB1', I2C2: 'APB1', CAN: 'APB1', CRC: 'AHB1', IWDG: 'APB1', WWDG: 'APB1', RTC: 'APB1', DMA: 'AHB1', NVIC: 'AHB1',
    DAC: 'APB1', DAC1: 'APB1', HDMI_CEC: 'APB1', CEC: 'APB1', USB: 'APB1', TSC: 'AHB1',
    I2S1: 'APB2', I2S2: 'APB1', COMP1: 'APB2', COMP2: 'APB2',
    RCC: 'AHB1', GPIO: 'AHB2',
  };

  const devices = (await readdir(path.join(packDir, 'devices'))).filter((name) => name.endsWith('.json')).sort();
  const unmatched: string[] = [];
  let afUpdated = 0;
  let afMissing = 0;
  let irqUpdated = 0;
  let dmaUpdated = 0;
  const missingSignals = new Map<string, number>();
  const missingDetails: string[] = [];
  const audit = process.env.F0_AUDIT === '1';
  const auditDetails: string[] = [];
  let afMismatch = 0;
  let irqMismatch = 0;
  let dmaMismatch = 0;
  let baseMismatch = 0;
  let busMismatch = 0;
  let coreMismatch = 0;
  let memoryMismatch = 0;
  let flashMismatch = 0;
  let pinCountMismatch = 0;
  let peripheralCountMismatch = 0;
  let clockMaxMismatch = 0;

  for (const name of devices) {
    const deviceFile = path.join(packDir, 'devices', name);
    const device = JSON.parse(await readFile(deviceFile, 'utf8')) as Json;
    const display = String(device.displayName ?? name.replace(/\.json$/, ''));
    const mcu = mcuByName.get(display) ?? mcuPatterns.find((item) => item.pattern.test(display))?.entry;
    if (!mcu) {
      unmatched.push(display);
      continue;
    }
    const mcuXml = await readFile(mcu.file, 'utf8');
    const xmlFlashValues = [...mcuXml.matchAll(/<Flash>(\d+)<\/Flash>/g)].map((match) => Number(match[1]));
    const xmlRamValues = [...mcuXml.matchAll(/<Ram>(\d+)<\/Ram>/g)].map((match) => Number(match[1]));
    const expectedFlashKB = flashCapacityKB(display);
    if (expectedFlashKB !== null) {
      if (!xmlFlashValues.includes(expectedFlashKB)) {
        flashMismatch += 1;
        auditDetails.push(`FLASH ${display}: part code=${expectedFlashKB}KB not in CubeMX list ${xmlFlashValues.join('/')}`);
      } else if (Number(device.memory?.flash) !== expectedFlashKB * 1024) {
        flashMismatch += 1;
        auditDetails.push(`FLASH ${display}: pack=${device.memory?.flash} part code=${expectedFlashKB * 1024}`);
        device.memory = { ...(device.memory ?? {}), flash: expectedFlashKB * 1024 };
      }
    }
    if (xmlRamValues.length > 0 && !xmlRamValues.includes(Math.round(Number(device.memory?.ram) / 1024))) {
      memoryMismatch += 1;
      auditDetails.push(`RAM ${display}: pack=${device.memory?.ram} cube list=${xmlRamValues.join('/')}KB`);
    }
    if (audit) {
      const cubePinCount = [...mcuXml.matchAll(/<Pin\s+Name="/g)].length;
      const packPinCount = Number((device.packages ?? [])[0]?.pinCount ?? 0);
      if (cubePinCount > 0 && packPinCount !== cubePinCount) {
        pinCountMismatch += 1;
        auditDetails.push(`PINS ${display}: pack=${packPinCount} cube=${cubePinCount}`);
      }
      const cubeMaxClock = Number(/<Frequency>(\d+)<\/Frequency>/.exec(mcuXml)?.[1] ?? NaN) * 1_000_000;
      if (Number.isFinite(cubeMaxClock) && Number(device.core?.maxClockHz) !== cubeMaxClock) {
        clockMaxMismatch += 1;
        auditDetails.push(`MAXCLOCK ${display}: pack=${device.core?.maxClockHz} cube=${cubeMaxClock}`);
      }
      const cubeInstances = Array.isArray((mcu as any).ipInstances) ? (mcu as any).ipInstances : [];
      if (cubeInstances.length > 0) {
        const ignored = new Set(['GPIO', 'DMA', 'NVIC', 'SYS', 'RCC', 'IRTIM', 'I2S1', 'I2S2', 'FATFS', 'FREERTOS', 'USB_DEVICE']);
        const actual = (device.peripherals ?? [])
          .map((peripheral: Json) => String(peripheral.instance))
          .map((name: string) => (name === 'TOUCHSENSING' ? 'TSC' : name))
          .filter((name: string) => !ignored.has(name));
        const expected = cubeInstances
          .filter((name: string) => !ignored.has(name))
          .map((name: string) => (name === 'TOUCHSENSING' ? 'TSC' : name));
        const actualSet = [...new Set(actual)].sort().join(',');
        const expectedSet = [...new Set(expected)].sort().join(',');
        if (actualSet !== expectedSet) {
          peripheralCountMismatch += 1;
          auditDetails.push(`PERIPH ${display}: pack=${actualSet} cube=${expectedSet}`);
        }
      }
    }
    const gpioFamily = mcu.gpio.replace(/_gpio_.*$/, '');
    const dmaFamily = mcu.dma.replace(/_dma_.*$/, '');
    const nvicFamily = mcu.nvic;
    const gpio = await loadGpio(gpioFamily);
    const nvic = await loadNvic(nvicFamily);
    const dma = await loadDma(dmaFamily);

    for (const pkg of device.packages ?? []) {
      for (const pin of pkg.pins ?? []) {
        const signals = gpio.get(normalizePin(String(pin.name ?? '')));
        for (const mux of pin.mux ?? []) {
          const signal = String(mux.signal);
          let af = signals?.get(signal);
          if (!af && signal.startsWith('I2C1_') && signals?.get(signal.replace('I2C1_', 'I2C2_'))) {
            af = signals.get(signal.replace('I2C1_', 'I2C2_'));
          }
          if (!af && signal.startsWith('I2C2_') && signals?.get(signal.replace('I2C2_', 'I2C1_'))) {
            af = signals.get(signal.replace('I2C2_', 'I2C1_'));
          }
          if (!af && /^P[Ff][67]$/.test(normalizePin(String(pin.name))) && signal.startsWith('I2C')) af = '1';
          // CubeMX GPIO mode XML omits these signals in some F0 family files; values are
          // from STM32F051/F091 datasheet AF tables (TSC_G3_IO1=AF0, USARTx_DE=AF2).
          if (!af && signal === 'TSC_G3_IO1') af = '0';
          if (!af && ['USART6_DE', 'USART7_DE', 'USART8_DE'].includes(signal)) af = '2';
          if (!af && (signal.startsWith('USB_') || signal.startsWith('SYS_') || signal.startsWith('RTC_'))) af = '';
          if (!af && (signal.startsWith('COMP') || signal.startsWith('RCC_OSC'))) af = 'ANALOG';
          if (af !== undefined) {
            if (audit && String(mux.af ?? '') !== String(af)) {
              afMismatch += 1;
              if (auditDetails.length < 200) auditDetails.push(`AF ${display} ${pin.name} ${signal}: pack=${mux.af} db=${af}`);
            }
            mux.af = af;
            afUpdated += 1;
          } else if (mux.af === 'AF') {
            afMissing += 1;
            missingSignals.set(signal, (missingSignals.get(signal) ?? 0) + 1);
            if (['I2C1_SCL', 'I2C1_SDA', 'I2C2_SCL', 'I2C2_SDA', 'USB_DM', 'USB_DP'].includes(signal)) {
              missingDetails.push(`${display} ${pin.name} ${signal} af=${mux.af}`);
            }
          }
        }
      }
    }

    for (const peripheral of device.peripherals ?? []) {
      const instance = String(peripheral.instance);
      const owner = instance.startsWith('DAC') ? instance : instance.startsWith('ADC') ? 'ADC' : instance;
      const irqs = nvic.get(owner) ?? nvic.get(instance) ?? [];
      if (irqs.length > 0) {
        if (audit) {
          const expected = [...new Set(irqs)].sort().join(',');
          const actual = [...new Set(peripheral.irq ?? [])].sort().join(',');
          if (expected !== actual) {
            irqMismatch += 1;
            if (auditDetails.length < 200) auditDetails.push(`IRQ ${display} ${instance}: pack=${actual} db=${expected}`);
          }
        }
        peripheral.irq = [...new Set([...(peripheral.irq ?? []), ...irqs])];
        irqUpdated += 1;
      }
      const requests = [...dma.entries()].filter(([request]) => {
        const requestOwner = request.split('_')[0]!;
        return requestOwner === instance || (requestOwner === 'DAC1' && instance.startsWith('DAC')) || (requestOwner === 'ADC' && instance.startsWith('ADC'));
      });
      if (requests.length > 0) {
        const rows = requests.map(([request, spec]) => ({
          request,
          stream: `DMA1 Channel${spec.channel}`,
          channel: spec.channel,
          direction: spec.direction,
          priority: 'low',
        }));
        if (audit) {
          const expected = rows.map((row) => `${row.request}:${row.channel}:${row.direction}`).sort().join(',');
          const actual = (peripheral.dma ?? []).map((row: Json) => `${row.request}:${row.channel}:${row.direction}`).sort().join(',');
          if (expected !== actual) {
            dmaMismatch += 1;
            if (auditDetails.length < 200) auditDetails.push(`DMA ${display} ${instance}: pack=${actual} db=${expected}`);
          }
        }
        peripheral.dma = rows;
        dmaUpdated += 1;
      }
      if (baseMap[instance]) {
        if (audit && peripheral.base !== baseMap[instance]) {
          baseMismatch += 1;
          if (auditDetails.length < 200) auditDetails.push(`BASE ${display} ${instance}: pack=${peripheral.base} db=${baseMap[instance]}`);
        }
        peripheral.base = baseMap[instance]!;
      }
      if (busMap[instance]) {
        if (audit && peripheral.bus !== busMap[instance]) {
          busMismatch += 1;
          if (auditDetails.length < 200) auditDetails.push(`BUS ${display} ${instance}: pack=${peripheral.bus} db=${busMap[instance]}`);
        }
        peripheral.bus = busMap[instance]!;
      }
    }

    const peripheralNames = new Set((device.peripherals ?? []).map((peripheral: Json) => String(peripheral.instance)));
    if (peripheralNames.has('TSC') && peripheralNames.has('TOUCHSENSING')) {
      device.peripherals = (device.peripherals ?? []).filter(
        (peripheral: Json) => String(peripheral.instance) !== 'TOUCHSENSING',
      );
    }
    if (audit && Number(device.core?.nvicPrioBits) !== 2) {
      coreMismatch += 1;
      if (auditDetails.length < 200) auditDetails.push(`CORE ${display}: nvicPrioBits=${device.core?.nvicPrioBits}`);
    }
    device.core = { ...(device.core ?? {}), nvicPrioBits: 2 };
    if (apply) await writeFile(deviceFile, `${JSON.stringify(device, null, 2)}\n`, 'utf8');
  }

  console.log(JSON.stringify({
    devices: devices.length,
    unmatched,
    afUpdated,
    afMissing,
    irqUpdated,
    dmaUpdated,
    families: { gpio: [...gpioFiles.keys()], dma: [...dmaFiles.keys()], nvic: [...nvicFiles.keys()] },
    missingSignals: [...missingSignals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40),
    missingDetails: missingDetails.slice(0, 60),
    audit: { afMismatch, irqMismatch, dmaMismatch, baseMismatch, busMismatch, coreMismatch, flashMismatch, memoryMismatch, pinCountMismatch, peripheralCountMismatch, clockMaxMismatch, details: auditDetails.slice(0, 160) },
    applied: apply,
  }, null, 2));
}

await main();





