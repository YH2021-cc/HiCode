import {saiBlocks,saiRx} from '../core/sai.js';
import { dmaStorage } from './dmaStorage.js';
import { dmaInterrupts } from './dmaInterrupts.js';
import { routing } from '../core/routes.js';
﻿import type { ResolvedProject } from '../core/types.js';

function pinsByPort(r: ResolvedProject, prefix: string): Map<string, number[]> {
  const result = new Map<string, number[]>();
  for (const pin of r.pins.filter((item) => item.signal.startsWith(prefix))) {
    const match = /^P([A-Z])(\d+)$/.exec(pin.name);
    if (!match) continue;
    const list = result.get(match[1]!) ?? [];
    list.push(Number(match[2]));
    result.set(match[1]!, list);
  }
  return result;
}

function gpioSetup(r: ResolvedProject, prefix: string, af: string): { clocks: string; setup: string } {
  const ports = pinsByPort(r, prefix);
  const clocks = [...ports.keys()].map((port) => `RCC_AHB1Periph_GPIO${port}`).join(' | ') || 'RCC_AHB1Periph_GPIOA';
  const lines: string[] = [];
  for (const [port, numbers] of ports) {
    for (const number of numbers) {
      const pin = r.pins.find(p => p.port === port && p.index === number);
      const mux = prefix === 'LTDC_' && ( /^(AF)?9$/.test(String(pin?.af)) || ['PB0','PB1','PG10','PG12'].includes(pin?.name ?? '') ) ? 'GPIO_AF9_LTDC' : af;
      lines.push(`    GPIO_PinAFConfig(GPIO${port}, GPIO_PinSource${number}, ${mux});`);
      const speed = {low:2, medium:25, high:50, veryhigh:100}[pin?.speed ?? 'veryhigh'];
      lines.push(`    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_${speed}MHz;`);
      lines.push(`    GPIO_InitStructure.GPIO_OType = GPIO_OType_${pin?.otype === 'opendrain' ? 'OD' : 'PP'};`);
      lines.push(`    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_${pin?.pull === 'up' ? 'UP' : pin?.pull === 'down' ? 'DOWN' : 'NOPULL'};`);
      lines.push(`    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${number};`);
      lines.push(`    GPIO_Init(GPIO${port}, &GPIO_InitStructure);`);
    }
  }
  return { clocks, setup: lines.join('\n') };
}

export function renderF4Dma2d(r: ResolvedProject): string {
  const p = r.file.peripherals?.DMA2D?.params ?? {};
  const bounded = (value: unknown, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.trunc(Number(value)) || min));
  const mode = String(p.mode ?? 'm2m') === 'm2m-pfc'
    ? 'DMA2D_M2M_PFC'
    : String(p.mode) === 'm2m-blend'
      ? 'DMA2D_M2M_BLEND'
      : 'DMA2D_M2M';
  const color = String(p.colorMode ?? 'argb8888') === 'rgb888'
    ? 'DMA2D_RGB888'
    : String(p.colorMode) === 'rgb565'
      ? 'DMA2D_RGB565'
      : 'DMA2D_ARGB8888';
  return `/* HiCode generated STM32F4 DMA2D initialization */
#include "stm32f4xx.h"
#include "stm32f4xx_dma2d.h"

void STL_DMA2D_Init(void)
{
    DMA2D_InitTypeDef init;
    RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_DMA2D, ENABLE);
    DMA2D_DeInit();
    DMA2D_StructInit(&init);
    init.DMA2D_Mode = ${mode};
    init.DMA2D_CMode = ${color};
    init.DMA2D_OutputMemoryAdd = ${Number(p.outputAddress ?? 0x20000000)}U;
    init.DMA2D_OutputOffset = ${bounded(p.outputOffset, 0, 16383)}U;
    init.DMA2D_NumberOfLine = ${Number(p.lines ?? 1)}U;
    init.DMA2D_PixelPerLine = ${Number(p.pixels ?? 1)}U;
    init.DMA2D_OutputAlpha = ${Number(p.alpha ?? 255)}U;
    DMA2D_Init(&init);
    {
        DMA2D_FG_InitTypeDef fg;
        DMA2D_BG_InitTypeDef bg;
        DMA2D_FG_StructInit(&fg);
        fg.DMA2D_FGMA = ${Number(p.foregroundAddress ?? 0x20000000)}U;
        fg.DMA2D_FGCM = ${String(p.fgColorMode ?? 'rgb565') === 'argb8888' ? 'DMA2D_ARGB8888' : String(p.fgColorMode) === 'rgb888' ? 'DMA2D_RGB888' : 'DMA2D_RGB565'};
        fg.DMA2D_FGPFC_ALPHA_VALUE = ${Number(p.fgAlpha ?? 255)}U;
        if (${p.clutEnable ? '1' : '0'}) {
            fg.DMA2D_FGCMAR = ${Number(p.clutAddress ?? 0x20000000)}U;
            /* CS stores the number of palette entries minus one. */
            fg.DMA2D_FG_CLUT_SIZE = ${bounded(p.clutSize ?? 16, 1, 256) - 1}U;
        }
        if (fg.DMA2D_FGPFC_ALPHA_VALUE != 255U) fg.DMA2D_FGPFC_ALPHA_MODE = COMBINE_ALPHA_VALUE;
        DMA2D_FGConfig(&fg);
        DMA2D_BG_StructInit(&bg);
        bg.DMA2D_BGMA = ${Number(p.backgroundAddress ?? 0x20000000)}U;
        bg.DMA2D_BGCM = ${String(p.bgColorMode ?? 'rgb565') === 'argb8888' ? 'DMA2D_ARGB8888' : String(p.bgColorMode) === 'rgb888' ? 'DMA2D_RGB888' : 'DMA2D_RGB565'};
        bg.DMA2D_BGPFC_ALPHA_VALUE = ${Number(p.bgAlpha ?? 255)}U;
        if (${p.bgClutEnable ? '1' : '0'}) {
            bg.DMA2D_BGCMAR = ${Number(p.bgClutAddress ?? 0x20000000)}U;
            bg.DMA2D_BG_CLUT_SIZE = ${bounded(p.bgClutSize ?? 16, 1, 256) - 1}U;
        }
        if (bg.DMA2D_BGPFC_ALPHA_VALUE != 255U) bg.DMA2D_BGPFC_ALPHA_MODE = COMBINE_ALPHA_VALUE;
        DMA2D_BGConfig(&bg);
    }
    /* Call DMA2D_StartTransfer() after configuring valid application buffers. */
}
`;
}

export function renderF4Sai(r: ResolvedProject): string {
  const p = r.file.peripherals?.SAI1?.params ?? {};
  const gpio = gpioSetup(r, 'SAI1_', 'GPIO_AF_SAI1');
  const cfg = r.file.peripherals?.SAI1;
  const blocks=saiBlocks(p);
  const i2s = (p.protocol ?? 'i2s') === 'i2s';
  const dataSize = Number(p.dataSize ?? 16);
  const slotSize = p.slotSize === 'datasize' ? dataSize : Number(p.slotSize ?? 32);
  const slots = Number(p.slotCount ?? 2);
  const mask = Number(p.slotActive ?? 3);
  const frame = Number(p.frameLength ?? 64);
  if (i2s || p.protocol === 'free') {
    if (slotSize < dataSize + Number(p.firstBitOffset ?? 0)) throw Error('SAI1 数据宽度加偏移不能超过时隙宽度');
    if (frame !== slots * slotSize || Number(p.activeFrameLength ?? 32) > frame)
      throw Error('SAI1 帧长应等于时隙宽度乘以时隙数，且不能小于有效帧长');
    if (!Number.isInteger(mask) || mask < 1 || mask >= 2 ** slots) throw Error('SAI1 有效时隙掩码超出时隙范围');
    if (i2s && slots % 2) throw Error('SAI1 I2S 模式需要偶数个时隙');
  }
  const targets=[...blocks].reverse().map(block=>{
    const request='SAI1_'+block;
    const d=cfg?.dma?.find(x=>x.request===request);
    const channel=d && routing(r.device.id)?.routes[request]?.[d.stream];
    if(d && channel===undefined)throw new Error('Invalid '+request+' DMA stream');
    const storage=dmaStorage({...d,buffer:d?.buffer??(blocks.length===1?Number(p.dmaBuffer)||undefined:undefined)},'STL_'+request+'_DMA_BUFFER',64);
    return {block,d,channel,storage,stream:d?.stream.replace(' ','_'),events:d&&dmaInterrupts(r.file).events[d.stream],rx:saiRx(p,request)};
  });
  const useDma=targets.some(t=>t.d);
  const nvic = (cfg?.irqs ?? []).filter(x => x.enabled && r.file.nvic?.initEnabled?.[x.irq] !== false &&
    !r.file.nvic?.order?.includes(x.irq) && /^(SAI1|DMA2_Stream[0-7])_IRQn$/.test(x.irq))
    .map(x => '    NVIC_SetPriority(' + x.irq + ', NVIC_EncodePriority(NVIC_GetPriorityGrouping(), ' + x.preempt + ', ' + x.sub + '));\n    NVIC_EnableIRQ(' + x.irq + ');').join('\n');
  const width = (s?: string) => s === 'byte' ? 'Byte' : s === 'word' ? 'Word' : 'HalfWord';
  const burst = (s?: string) => s && /^inc(4|8|16)$/.test(s) ? s.toUpperCase() : 'Single';
  const protocol = String(p.protocol ?? 'i2s') === 'ac97'
    ? 'SAI_AC97_Protocol'
    : String(p.protocol) === 'spdif'
      ? 'SAI_SPDIF_Protocol'
      : 'SAI_Free_Protocol';
  return `/* HiCode generated STM32F4 SAI1 initialization */
#include "stm32f4xx.h"
#include "stm32f4xx_sai.h"
${useDma ? '#include "stm32f4xx_dma.h"\n' + targets.filter(t=>t.d).map(t=>t.storage.storage).join('\n') : ''}

void STL_SAI1_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    SAI_InitTypeDef SAI_InitStructure;
    SAI_FrameInitTypeDef SAI_FrameInitStructure;
    SAI_SlotInitTypeDef SAI_SlotInitStructure;

    RCC_AHB1PeriphClockCmd(${gpio.clocks}, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SAI1, ENABLE);
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
${gpio.setup}
    SAI_StructInit(&SAI_InitStructure);
    SAI_FrameStructInit(&SAI_FrameInitStructure);
    SAI_SlotStructInit(&SAI_SlotInitStructure);
    SAI_InitStructure.SAI_Protocol = ${protocol};
    SAI_InitStructure.SAI_DataSize = ${String(p.dataSize ?? '16') === '8' ? 'SAI_DataSize_8b' : String(p.dataSize) === '24' ? 'SAI_DataSize_24b' : String(p.dataSize) === '32' ? 'SAI_DataSize_32b' : 'SAI_DataSize_16b'};
    SAI_FrameInitStructure.SAI_FrameLength = ${Number(p.frameLength ?? 64)}U;
    SAI_FrameInitStructure.SAI_ActiveFrameLength = ${Number(p.activeFrameLength ?? 32)}U;
    SAI_FrameInitStructure.SAI_FSDefinition = ${i2s ? 'I2S_FS_ChannelIdentification' : 'SAI_FS_StartFrame'};
    SAI_FrameInitStructure.SAI_FSPolarity = ${String(p.fsPolarity ?? 'low') === 'high' ? 'SAI_FS_ActiveHigh' : 'SAI_FS_ActiveLow'};
    SAI_FrameInitStructure.SAI_FSOffset = ${String(p.fsOffset ?? 'before') === 'on' ? 'SAI_FS_FirstBit' : 'SAI_FS_BeforeFirstBit'};
    SAI_SlotInitStructure.SAI_FirstBitOffset = ${Number(p.firstBitOffset ?? 0)}U;
    SAI_SlotInitStructure.SAI_SlotSize = ${String(p.slotSize) === '16' ? 'SAI_SlotSize_16b' : String(p.slotSize ?? '32') === '32' ? 'SAI_SlotSize_32b' : 'SAI_SlotSize_DataSize'};
    SAI_SlotInitStructure.SAI_SlotNumber = ${Number(p.slotCount ?? 2)}U;
    SAI_SlotInitStructure.SAI_SlotActive = ${Number(p.slotActive??3)}U << 16;
    SAI_InitStructure.SAI_MasterDivider = ${Number(p.mclkDiv ?? 1)}U;
    SAI_InitStructure.SAI_NoDivider = SAI_MasterDivider_Enabled;
    /* PLLI2S and PLLSAI are shared and configured in STL_System_Init. */
${nvic}
${targets.map(({block,d,stream,storage,channel,events,rx})=>{
    const sync=blocks.length===2 && block==='B';
    return `    SAI_InitStructure.SAI_Synchro = ${sync?'SAI_Synchronous':'SAI_Asynchronous'};
    SAI_InitStructure.SAI_AudioMode = SAI_Mode_${sync||p.master===false?'Slave':'Master'}${rx?'Rx':'Tx'};
    SAI_Init(SAI1_Block_${block}, &SAI_InitStructure);
    SAI_FrameInit(SAI1_Block_${block}, &SAI_FrameInitStructure);
    SAI_SlotInit(SAI1_Block_${block}, &SAI_SlotInitStructure);
${d ? `    {
        DMA_InitTypeDef DMA_InitStructure;
        RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_DMA2, ENABLE);
        DMA_StructInit(&DMA_InitStructure);
        DMA_InitStructure.DMA_Channel = DMA_Channel_${channel ?? 0};
        DMA_InitStructure.DMA_PeripheralBaseAddr = (uint32_t)&SAI1_Block_${block}->DR;
        DMA_InitStructure.DMA_Memory0BaseAddr = (uint32_t)(${storage.buffer});
        DMA_InitStructure.DMA_DIR = ${rx ? 'DMA_DIR_PeripheralToMemory' : 'DMA_DIR_MemoryToPeripheral'};
        DMA_InitStructure.DMA_BufferSize = ${Number(d?.bufferSize ?? (d ? 64 : 1))}U;
        DMA_InitStructure.DMA_PeripheralInc = DMA_PeripheralInc_${d?.periphInc?'Enable':'Disable'};
        DMA_InitStructure.DMA_MemoryInc = DMA_MemoryInc_${d?.memInc===false?'Disable':'Enable'};
        DMA_InitStructure.DMA_PeripheralDataSize = DMA_PeripheralDataSize_${width(d?.periphDataWidth)};
        DMA_InitStructure.DMA_MemoryDataSize = DMA_MemoryDataSize_${width(d?.memDataWidth)};
        DMA_InitStructure.DMA_Mode = DMA_Mode_${!d || d.mode==='circular'?'Circular':'Normal'};
        DMA_InitStructure.DMA_Priority = DMA_Priority_${d?.priority==='veryhigh'?'VeryHigh':d?.priority==='medium'?'Medium':d?.priority==='low'?'Low':'High'};
        DMA_InitStructure.DMA_FIFOMode = DMA_FIFOMode_${d?.useFifo?'Enable':'Disable'};
        DMA_InitStructure.DMA_FIFOThreshold = DMA_FIFOThreshold_${d?.fifoThreshold==='quarter'?'1QuarterFull':d?.fifoThreshold==='half'?'HalfFull':d?.fifoThreshold==='threeQuarter'?'3QuartersFull':'Full'};
        DMA_InitStructure.DMA_PeripheralBurst = DMA_PeripheralBurst_${burst(d?.periphBurst)};
        DMA_InitStructure.DMA_MemoryBurst = DMA_MemoryBurst_${burst(d?.memBurst)};
        DMA_Init(${stream}, &DMA_InitStructure);
        ${d?.doubleBuffer ? 'DMA_DoubleBufferModeConfig('+stream+', (uint32_t)('+storage.buffer2+'), DMA_Memory_0); DMA_DoubleBufferModeCmd('+stream+', ENABLE);' : ''}
        ${events ? 'DMA_ITConfig('+stream+', '+events+', ENABLE);' : ''}
        DMA_Cmd(${stream}, ENABLE);
        SAI_DMACmd(SAI1_Block_${block}, ENABLE);
    }` : ''}
    SAI_Cmd(SAI1_Block_${block}, ENABLE);`;
}).join('\n')}
}
`;
}

export function renderF4Ltdc(r: ResolvedProject): string {
  const p = r.file.peripherals?.LTDC?.params ?? {};
  const width = Number(p.width ?? 800);
  const height = Number(p.height ?? 480);
  const hsync = Number(p.hsync ?? 48);
  const hbp = Number(p.hbp ?? 88);
  const hfp = Number(p.hfp ?? 40);
  const vsync = Number(p.vsync ?? 3);
  const vbp = Number(p.vbp ?? 32);
  const vfp = Number(p.vfp ?? 13);
  // CFBLR stores the byte pitch and the active line length including a 3-byte offset.
  const pitch = width * (p.layer1Format === 'argb8888' ? 4 : p.layer1Format === 'rgb888' ? 3 : 2);
  const format = p.layer1Format === 'argb8888' ? 'ARGB8888' : p.layer1Format === 'rgb888' ? 'RGB888' : 'RGB565';
  const pitch2 = width * (p.layer2Format === 'argb8888' ? 4 : p.layer2Format === 'rgb888' ? 3 : 2);
  if (pitch + 3 > 0x1fff || (p.layer2Enable && pitch2 + 3 > 0x1fff)) {
    throw new Error('LTDC 行长度超出 13 位寄存器范围，请减小宽度或调整图层格式');
  }
  const gpio = gpioSetup(r, 'LTDC_', 'GPIO_AF_LTDC');
  return `/* HiCode generated STM32F4 LTDC initialization */
#include "stm32f4xx.h"
#include "stm32f4xx_ltdc.h"

void STL_LTDC_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    LTDC_InitTypeDef LTDC_InitStructure;
    LTDC_Layer_InitTypeDef LTDC_Layer_InitStructure;

    RCC_AHB1PeriphClockCmd(${gpio.clocks}, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_LTDC, ENABLE);
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
${gpio.setup}
    LTDC_StructInit(&LTDC_InitStructure);
    LTDC_InitStructure.LTDC_HorizontalSync = ${hsync - 1}U;
    LTDC_InitStructure.LTDC_VerticalSync = ${vsync - 1}U;
    LTDC_InitStructure.LTDC_AccumulatedHBP = ${hsync + hbp - 1}U;
    LTDC_InitStructure.LTDC_AccumulatedVBP = ${vsync + vbp - 1}U;
    LTDC_InitStructure.LTDC_AccumulatedActiveW = ${hsync + hbp + width - 1}U;
    LTDC_InitStructure.LTDC_AccumulatedActiveH = ${vsync + vbp + height - 1}U;
    LTDC_InitStructure.LTDC_TotalWidth = ${hsync + hbp + width + hfp - 1}U;
    LTDC_InitStructure.LTDC_TotalHeigh = ${vsync + vbp + height + vfp - 1}U;
    LTDC_Init(&LTDC_InitStructure);

    LTDC_LayerStructInit(&LTDC_Layer_InitStructure);
    LTDC_Layer_InitStructure.LTDC_HorizontalStart = ${hsync + hbp}U;
    LTDC_Layer_InitStructure.LTDC_HorizontalStop = ${hsync + hbp + width - 1}U;
    LTDC_Layer_InitStructure.LTDC_VerticalStart = ${vsync + vbp}U;
    LTDC_Layer_InitStructure.LTDC_VerticalStop = ${vsync + vbp + height - 1}U;
    LTDC_Layer_InitStructure.LTDC_PixelFormat = LTDC_Pixelformat_${format};
    LTDC_Layer_InitStructure.LTDC_ConstantAlpha = ${Number(p.layer1Alpha ?? 255)}U;
    LTDC_Layer_InitStructure.LTDC_BlendingFactor_1 = ${String(p.blendFactor1 ?? 'ca') === 'paxca' ? 'LTDC_BlendingFactor1_PAxCA' : 'LTDC_BlendingFactor1_CA'};
    LTDC_Layer_InitStructure.LTDC_BlendingFactor_2 = ${String(p.blendFactor2 ?? 'ca') === 'paxca' ? 'LTDC_BlendingFactor2_PAxCA' : 'LTDC_BlendingFactor2_CA'};
    LTDC_Layer_InitStructure.LTDC_CFBStartAdress = ${Number(p.layer1Address ?? 0x20000000)}U;
    LTDC_Layer_InitStructure.LTDC_CFBLineLength = ${pitch + 3}U;
    LTDC_Layer_InitStructure.LTDC_CFBPitch = ${pitch}U;
    LTDC_Layer_InitStructure.LTDC_CFBLineNumber = ${height}U;
    LTDC_LayerInit(LTDC_Layer1, &LTDC_Layer_InitStructure);
    LTDC_LayerCmd(LTDC_Layer1, ENABLE);
    if (${p.colorKeyEnable ? '1' : '0'}) {
        LTDC_ColorKeying_InitTypeDef key;
        LTDC_ColorKeyingStructInit(&key);
        key.LTDC_ColorKeyRed = ${Number(p.colorKeyRed ?? 0)}U;
        key.LTDC_ColorKeyGreen = ${Number(p.colorKeyGreen ?? 0)}U;
        key.LTDC_ColorKeyBlue = ${Number(p.colorKeyBlue ?? 0)}U;
        LTDC_ColorKeyingConfig(LTDC_Layer1, &key, ENABLE);
    }
    if (${p.clutEnable ? '1' : '0'}) {
        LTDC_CLUT_InitTypeDef clut;
        LTDC_CLUTStructInit(&clut);
        clut.LTDC_CLUTAdress = ${Number(p.clutAddress ?? 0)}U;
        clut.LTDC_RedValue = ${Number(p.clutRed ?? 0)}U;
        clut.LTDC_GreenValue = ${Number(p.clutGreen ?? 0)}U;
        clut.LTDC_BlueValue = ${Number(p.clutBlue ?? 0)}U;
        LTDC_CLUTInit(LTDC_Layer1, &clut);
        LTDC_CLUTCmd(LTDC_Layer1, ENABLE);
    }
    if (${p.layer2Enable ? '1' : '0'}) {
        LTDC_LayerStructInit(&LTDC_Layer_InitStructure);
        LTDC_Layer_InitStructure.LTDC_HorizontalStart = ${hsync + hbp}U;
        LTDC_Layer_InitStructure.LTDC_HorizontalStop = ${hsync + hbp + width - 1}U;
        LTDC_Layer_InitStructure.LTDC_VerticalStart = ${vsync + vbp}U;
        LTDC_Layer_InitStructure.LTDC_VerticalStop = ${vsync + vbp + height - 1}U;
        LTDC_Layer_InitStructure.LTDC_PixelFormat = ${String(p.layer2Format ?? 'rgb565') === 'argb8888' ? 'LTDC_Pixelformat_ARGB8888' : String(p.layer2Format) === 'rgb888' ? 'LTDC_Pixelformat_RGB888' : 'LTDC_Pixelformat_RGB565'};
        LTDC_Layer_InitStructure.LTDC_ConstantAlpha = ${Number(p.layer2Alpha ?? 255)}U;
        LTDC_Layer_InitStructure.LTDC_CFBStartAdress = ${Number(p.layer2Address ?? 0x20000000)}U;
        LTDC_Layer_InitStructure.LTDC_CFBLineLength = ${pitch2 + 3}U;
        LTDC_Layer_InitStructure.LTDC_CFBPitch = ${pitch2}U;
        LTDC_Layer_InitStructure.LTDC_CFBLineNumber = ${height}U;
        LTDC_LayerInit(LTDC_Layer2, &LTDC_Layer_InitStructure);
        LTDC_LayerCmd(LTDC_Layer2, ENABLE);
    }
    LTDC_Cmd(ENABLE);
}
`;
}
