import { busDma } from './spi.js';
import db from './cube-routes.json' with { type: 'json' };
import type { DmaConfig, ProjectFile } from './types.js';

export interface Profile {
  vectors: Record<string, [string, string[]]>;
  slots: Record<string, string>;
  routes: Record<string, Record<string, number>>;
}
const data = db as unknown as { devices: Record<string, number>; profiles: Profile[] };
export function routing(id: string): Profile | undefined {
  const index = data.devices[id.split('/').pop()!];
  return index === undefined ? undefined : data.profiles[index];
}

export function requests(id: string, instance: string) {
  const profile = routing(id);
  const key = instance.replace(/^I2S(\d+)$/, 'SPI$1');
  return Object.entries(profile?.routes ?? {}).flatMap(([request, slots]) => {
    const owner = request.startsWith('DAC') ? 'DAC' : request.split('_')[0];
    if (owner !== key || request === 'SDIO' || (instance.startsWith('I2S') && !request.startsWith(key + '_')))
      return [];
    return [{ instance, request, slots, direction: /_RX$|^ADC|^DCMI/.test(request) ? 'p2m' : 'm2p' }];
  });
}

export function vectorNames(id: string, instance: string, dma: DmaConfig[]) {
  const profile = routing(id);
  if (!profile) return [];
  const key = instance.replace(/^I2S(\d+)$/, 'SPI$1');
  return Object.entries(profile.vectors)
    .filter(([irq, [, owners]]) =>
      /^DMA[12]_/.test(irq)
        ? dma.some((d) => profile.slots[d.stream] === irq)
        : key !== 'DMA' &&
          (owners.includes(key) ||
            (key === 'DAC' && owners.some((o) => /^DAC[12]$/.test(o))) ||
            (key === 'HDMI_CEC' && owners.includes('CEC'))),
    )
    .map(([irq, [name]]) => ({ irq, name }));
}

export function limits(id: string, group: number) {
  const f0 = id.includes('STM32F0');
  return { preempt: f0 ? 3 : 2 ** group - 1, sub: f0 ? 0 : 2 ** (4 - group) - 1 };
}

export function planDma(project: ProjectFile, instance: string, rows: DmaConfig[]) {
  const profile = routing(project.device.id);
  if (!profile) return rows;
  const occupied = new Map<string, string>();
  for (const [key, cfg] of Object.entries(project.peripherals ?? {})) {
    if (key === instance || !cfg.mode || cfg.mode === 'Disabled') continue;
    for (const row of cfg.dma ?? []) occupied.set(row.stream, row.request);
  }
  if (instance !== 'MEMTOMEM') for (const row of project.dmaMemory ?? []) occupied.set(row.stream, row.request);
  const used = new Set<string>();
  return rows.map((row) => {
    const alias = row.request.replace(/^I2S(\d+)_(TX|RX)$/, 'SPI$1_$2');
    const values =
      profile.routes[alias] ??
      Object.entries(profile.routes).find(
        ([key]) =>
          key.startsWith(alias.split('_')[0] + '_') &&
          key.split('_')[1]?.split('/').includes(alias.split('_')[1]!),
      )?.[1];
    const key = instance.replace(/^I2S(\d+)$/, 'SPI$1');
    if (!(alias === key || alias.startsWith(key + '_') || (key === 'DAC' && /^DAC[12]$/.test(alias))))
      throw new Error('DMA 请求冲突：' + row.request + ' 不属于 ' + instance);
    const channel = values?.[row.stream];
    if (channel === undefined) throw new Error('DMA 配置冲突：当前型号不支持 ' + row.request + ' → ' + row.stream);
    const owner = occupied.get(row.stream);
    if (owner) throw new Error('DMA 通道冲突：' + row.stream + ' 已分配给 ' + owner + '，请先释放该通道。');
    if (used.has(row.request) && instance !== 'MEMTOMEM') throw new Error('DMA 请求冲突：' + row.request);
    occupied.set(row.stream, row.request);
    used.add(row.request);
    if(instance==='SDIO'){
      const direction=row.request==='SDIO_TX'?'m2p':row.request==='SDIO_RX'?'p2m':row.direction;
      return {...row,channel,direction,periphDataWidth:'word',memDataWidth:'word',periphInc:false};
    }
    if (/^U(S)?ART\d+$/.test(instance)) {
      const dir = project.peripherals?.[instance]?.params?.dataDirection;
      if ((dir === 'tx' || dir === 'rx') && !alias.endsWith('_'+dir.toUpperCase()))
        throw new Error('DMA 请求冲突：当前传输方向不支持 ' + alias);
      return {...row,channel,direction:alias.endsWith('_RX')?'p2m':'m2p'};
    }
    if (/^(SPI|I2S)\d+$/.test(instance)) {
      const { suffix, width } = busDma(instance, project.peripherals?.[instance]?.params);
      if (!alias.endsWith(suffix)) throw new Error('DMA 请求冲突：当前传输方向不支持 ' + alias);
      const direction = alias.endsWith('_RX') ? 'p2m' : 'm2p';
      return { ...row, request: alias, channel, direction,
        periphDataWidth: row.periphDataWidth ?? width, memDataWidth: row.memDataWidth ?? width };
    }
    return { ...row, channel };
  });
}

// A shared hardware vector has one enable bit and one priority across all owners.
export function dmaVectors(project: ProjectFile, instance: string, dma: DmaConfig[]) {
  const cfg = project.peripherals?.[instance];
  const profile = routing(project.device.id);
  const previous = cfg?.irqs ?? [];
  if (!profile) return previous;
  const result = previous.filter(r => !/^DMA[12]_/.test(r.irq));
  for (const row of dma) {
    const irq = profile.slots[row.stream];
    if (!irq || result.some(entry => entry.irq === irq)) continue;
    const peer = Object.entries(project.peripherals ?? {}).find(([id, other]) =>
      id !== instance && other.mode && other.mode !== 'Disabled' &&
      other.dma?.some(d => profile.slots[d.stream] === irq) && other.irqs?.some(r => r.irq === irq)
    )?.[1].irqs?.find(r => r.irq === irq);
    const old = cfg?.dma?.find(d => d.request === row.request);
    const saved = peer ?? previous.find(r => r.irq === irq) ??
      (old && previous.find(r => r.irq === profile.slots[old.stream]));
    result.push({irq, name: profile.vectors[irq]?.[0] ?? irq, enabled: saved?.enabled ?? false,
      preempt: saved?.preempt ?? 0, sub: saved?.sub ?? 0});
  }
  return result;
}

// Keep CubeMX names in the editor. The SPL startup and CMSIS files group several
// lines even on parts which only implement one of the sources.
export function splVector(id: string, irq: string) {
  if (/STM32F10[12]/.test(id) && irq === 'ADC1_IRQn') return 'ADC1_2_IRQn';
  if (/STM32F101.[FG]/.test(id)) {
    const xl: Record<string,string> = {
      TIM9_IRQn:'TIM1_BRK_TIM9_IRQn', TIM10_IRQn:'TIM1_UP_TIM10_IRQn', TIM11_IRQn:'TIM1_TRG_COM_TIM11_IRQn',
      TIM12_IRQn:'TIM8_BRK_TIM12_IRQn', TIM13_IRQn:'TIM8_UP_TIM13_IRQn', TIM14_IRQn:'TIM8_TRG_COM_TIM14_IRQn',
    };
    return xl[irq] ?? irq;
  }
  if (/STM32F0(51|58)/.test(id) && irq === 'TSC_IRQn') return 'TS_IRQn';
  if (/STM32F0(51|58)/.test(id) && irq === 'CEC_CAN_IRQn') return 'CEC_IRQn';
  if (irq === 'VDDIO2_IRQn') return 'PVD_VDDIO2_IRQn';
  return irq;
}
