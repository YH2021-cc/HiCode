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

// CubeMX groups events sharing a DMA slot. Old projects may contain the
// entire label, e.g. TIM3_CH1/TRIG. Resolve one register and one DIER bit.
export function timerDmaRequest(request: string, params: Record<string, unknown> = {}) {
  if (!/^TIM\d+_/.test(request) || !request.includes('/')) return request;
  const [owner, suffix] = request.split('_');
  const events = suffix!.split('/');
  const active = events.find(e => e.startsWith('CH') &&
    !['disable', 'disabled', ''].includes(String(params[e.toLowerCase() + 'Mode'] ?? '')));
  return owner + '_' + (active ?? events.find(e => !e.startsWith('CH')) ?? events[0]);
}

export function timerDmaRow(row: DmaConfig, params: Record<string, unknown> = {}) {
  const match = /_CH([1-4])$/.exec(row.request);
  if (!match) return row;
  const mode = params['ch' + match[1] + 'Mode'];
  if (!mode || mode === 'disable' || mode === 'disabled') return undefined;
  const direction = mode === 'input' || mode === 'pwmi' ? 'p2m' : 'm2p';
  return { ...row, direction } as DmaConfig;
}

// F4 has one ADC common block. Regular simultaneous and interleaved
// conversions use the master request and CDR when packed DMA is selected.
export function adcGroup(params: Record<string, unknown> = {}) {
  const mode = String(params.commonMode ?? 'independent');
  // F1 dual regular conversions pack ADC2:ADC1 in ADC1->DR.
  if (/^(reginjec|regsim_alter|injec_fast|injec_slow|injec|regsim|fast|slow|alter)$/.test(mode)) {
    const regular = !['injec', 'alter'].includes(mode);
    return { members: ['ADC1', 'ADC2'], regular, access: 'disabled', width: regular ? 'word' : undefined };
  }
  const members = mode.startsWith('triple_') ? ['ADC1', 'ADC2', 'ADC3'] :
    mode.startsWith('dual_') ? ['ADC1', 'ADC2'] : [];
  const regular = members.length > 0 && /_(regsim|interl)/.test(mode);
  const access = regular && /^mode[123]$/.test(String(params.dmaAccessMode))
    ? String(params.dmaAccessMode) : 'disabled';
  const width = access === 'mode2' ? 'word' : access !== 'disabled' ? 'halfword' : undefined;
  return { members, regular, access, width };
}

export function requests(id: string, instance: string) {
  const profile = routing(id);
  const key = instance.replace(/^I2S(\d+)$/, 'SPI$1');
  if (/^TIM\d+$/.test(instance)) {
    const events = new Map<string, Record<string, number>>();
    for (const [request, slots] of Object.entries(profile?.routes ?? {})) {
      if (!request.startsWith(instance + '_')) continue;
      for (const event of request.slice(instance.length + 1).split('/')) {
        const name = instance + '_' + event;
        // F4 may expose both a dedicated channel and a grouped channel on one stream.
        const direct = profile?.routes[name];
        events.set(name, { ...events.get(name), ...slots, ...direct });
      }
    }
    return Array.from(events, ([request, slots]) => ({instance, request, slots, direction:'m2p'}));
  }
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

// F07x uses one SYSCFG remap bit for both directions of each of these buses.
// F09x and F030xC have independent channel selectors instead.
export function checkSharedDmaRemap(id: string, rows: DmaConfig[]) {
  if (!/STM32F07[128]/.test(id)) return;
  const groups = new Map<string, DmaConfig>();
  for (const row of rows) {
    const bus = /^(SPI2|I2S2|I2C1|USART2|USART3)_(?:RX|TX)$/.exec(row.request)?.[1]?.replace('I2S2', 'SPI2');
    if (!bus) continue;
    const other = groups.get(bus);
    const high = (r: DmaConfig) => / Channel[67]$/.test(r.stream);
    if (other && high(other) !== high(row)) {
      throw new Error(`DMA 重映射冲突：${bus} 收发共用同一个 SYSCFG 开关，${other.stream} 和 ${row.stream} 不能同时使用。请将收发通道同时选择默认组或重映射组。`);
    }
    groups.set(bus, row);
  }
}

import {saiBlocks,saiRx} from './sai.js';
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
  const timer = /^TIM\d+$/.test(instance);
  const events = timer ? requests(project.device.id, instance) : [];
  const planned = rows.map((row) => {
    if (timer) row = {...row, request:timerDmaRequest(row.request, project.peripherals?.[instance]?.params)};
    const alias = row.request.replace(/^I2S(\d+)_(TX|RX)$/, 'SPI$1_$2');
    const values = timer ? events.find(e => e.request === alias)?.slots :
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
    const stream = / Stream\d+$/.test(row.stream);
    if (instance === 'MEMTOMEM') {
      if (row.request !== 'MEMTOMEM' || row.doubleBuffer || (stream && !row.stream.startsWith('DMA2 ')))
        throw new Error('无效的内存复制 DMA 配置');
      return { ...row, channel, direction:'m2m', mode:'normal', doubleBuffer:false, useFifo:stream };
    }
    if (row.doubleBuffer && !stream) throw new Error('该请求不支持双缓冲');
    if (stream) {
      const width = adcGroup(project.peripherals?.[instance]?.params).width ?? row.memDataWidth;
      const align = width === 'word' || ['DCMI','SDIO'].includes(instance) ? 4 : width === 'halfword' ? 2 : 1;
      function address(value: unknown) {
        const text = String(value ?? '').trim();
        if (!text) return undefined;
        // Existing projects can use an application-owned array as a target.
        if (/^[A-Za-z_]\w*$/.test(text) && !['SAI1','DCMI','SDIO'].includes(instance)) return text;
        const literal = text.replace(/u$/i,'');
        if (!/^(0x[\da-f]+|\d+)$/i.test(literal) || Number(literal) < 1 ||
            Number(literal) > 0xffffffff || Number(literal) % align !== 0)
          throw new Error('DMA 缓冲区地址无效或未按传输宽度对齐');
        return '0x' + Number(literal).toString(16);
      }
      const first = address(row.buffer);
      const second = row.doubleBuffer ? address(row.buffer2) : row.buffer2;
      if (row.doubleBuffer && first && first === second) throw new Error('两个缓冲区不能使用相同地址');
      row = { ...row, buffer:first, buffer2:second, mode:row.doubleBuffer ? 'circular' : row.mode };
    }
    if (timer) {
      const normalized = timerDmaRow(row, project.peripherals?.[instance]?.params);
      if (!normalized) throw new Error('请先启用对应定时器通道：' + row.request);
      return { ...normalized, channel };
    }
    if (/^ADC[123]$/.test(instance) && /STM32F[14]/.test(project.device.id)) {
      const group = adcGroup(project.peripherals?.[instance]?.params);
      if (group.width && group.members.includes(instance)) {
        if (instance !== 'ADC1') throw new Error('多重 ADC 的公共数据寄存器使用 ADC1 DMA 请求');
        return { ...row, channel, direction:'p2m', periphInc:false,
          periphDataWidth:group.width, memDataWidth:group.width };
      }
    }
    if(instance==='SAI1'){
      const p=project.peripherals?.SAI1?.params??{};
      if(!saiBlocks(p).some(b=>row.request==='SAI1_'+b))throw new Error('请先启用对应 SAI 音频块');
      return {...row,channel,direction:saiRx(p,row.request)?'p2m':'m2p',periphInc:false};
    }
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
  checkSharedDmaRemap(project.device.id, planned);
  return planned;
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
