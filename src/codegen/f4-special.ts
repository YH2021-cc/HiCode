import type { ResolvedProject } from '../core/types.js';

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
      lines.push(`    GPIO_PinAFConfig(GPIO${port}, GPIO_PinSource${number}, ${af});`);
    }
    lines.push(`    GPIO_InitStructure.GPIO_Pin = ${numbers.map((n) => `GPIO_Pin_${n}`).join(' | ')};`);
    lines.push(`    GPIO_Init(GPIO${port}, &GPIO_InitStructure);`);
  }
  return { clocks, setup: lines.join('\n') };
}

export function renderF4Dma2d(r: ResolvedProject): string {
  const p = r.file.peripherals?.DMA2D?.params ?? {};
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
    init.DMA2D_OutputOffset = ${Number(p.outputOffset ?? 0)}U;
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
            fg.DMA2D_FG_CLUT_SIZE = ${Number(p.clutSize ?? 16)}U;
        }
        DMA2D_FGConfig(&fg);
        DMA2D_BG_StructInit(&bg);
        bg.DMA2D_BGMA = ${Number(p.backgroundAddress ?? 0x20000000)}U;
        bg.DMA2D_BGCM = ${String(p.bgColorMode ?? 'rgb565') === 'argb8888' ? 'DMA2D_ARGB8888' : String(p.bgColorMode) === 'rgb888' ? 'DMA2D_RGB888' : 'DMA2D_RGB565'};
        bg.DMA2D_BGPFC_ALPHA_VALUE = ${Number(p.bgAlpha ?? 255)}U;
        if (${p.bgClutEnable ? '1' : '0'}) {
            bg.DMA2D_BGCMAR = ${Number(p.bgClutAddress ?? 0x20000000)}U;
            bg.DMA2D_BG_CLUT_SIZE = ${Number(p.bgClutSize ?? 16)}U;
        }
        DMA2D_BGConfig(&bg);
    }
    DMA2D_StartTransfer();
}
`;
}

export function renderF4Sai(r: ResolvedProject): string {
  const p = r.file.peripherals?.SAI1?.params ?? {};
  const gpio = gpioSetup(r, 'SAI1_', 'GPIO_AF_SAI1');
  const protocol = String(p.protocol ?? 'i2s') === 'ac97'
    ? 'SAI_AC97_Protocol'
    : String(p.protocol) === 'spdif'
      ? 'SAI_SPDIF_Protocol'
      : 'SAI_Free_Protocol';
  const isL4 = /STM32F427|STM32F429|STM32F437|STM32F439/.test(r.device.id);
  const autoPll = p.autoPll !== false;
  const audioFreq = Number(p.audioFreq ?? 48000);
  const saiDiv = Number(p.saiDiv ?? 1);
  let autoN = Number(p.pllN ?? 192);
  let autoQ = Number(p.pllQ ?? 4);
  let autoR = Number(p.pllR ?? 2);
  if (autoPll) {
    const pllInputHz = r.clock.vcoInHz || 1_000_000;
    const target = audioFreq * 512 * saiDiv;
    let best = { n: autoN, q: autoQ, r: autoR, error: Number.POSITIVE_INFINITY };
    for (let n = 50; n <= 432; n += 1) {
      for (let q = 2; q <= 15; q += 1) {
        for (let rr = 2; rr <= 7; rr += 1) {
          const out = isL4 ? (n / q) * pllInputHz : (n / rr) * pllInputHz;
          const error = Math.abs(out - target);
          if (error < best.error) best = { n, q, r: rr, error };
        }
      }
    }
    autoN = best.n;
    autoQ = best.q;
    autoR = best.r;
  }
  const pllConfig = /STM32F427|STM32F429|STM32F437|STM32F439/.test(r.device.id)
    ? `RCC_PLLI2SConfig(${autoN}U, ${autoQ}U, ${autoR}U);
    RCC_SAIBlockACLKConfig(RCC_SAIACLKSource_PLLI2S);`
    : `RCC_PLLI2SConfig(${autoN}U, ${autoR}U);
    RCC_SAIBlockACLKConfig(RCC_SAIACLKSource_PLLI2S);`;
  return `/* HiCode generated STM32F4 SAI1 initialization */
#include "stm32f4xx.h"
#include "stm32f4xx_sai.h"\n#include "stm32f4xx_dma.h"

void STL_SAI1_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    SAI_InitTypeDef SAI_InitStructure;
    SAI_FrameInitTypeDef SAI_FrameInitStructure;
    SAI_SlotInitTypeDef SAI_SlotInitStructure;

    RCC_AHB1PeriphClockCmd(${gpio.clocks}, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SAI1, ENABLE);
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_100MHz;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;
${gpio.setup}
    SAI_StructInit(&SAI_InitStructure);
    SAI_FrameStructInit(&SAI_FrameInitStructure);
    SAI_SlotStructInit(&SAI_SlotInitStructure);
    SAI_InitStructure.SAI_AudioMode = ${p.master === false ? (String(p.direction ?? 'tx') === 'rx' ? 'SAI_Mode_SlaveRx' : 'SAI_Mode_SlaveTx') : (String(p.direction ?? 'tx') === 'rx' ? 'SAI_Mode_MasterRx' : 'SAI_Mode_MasterTx')};
    SAI_InitStructure.SAI_Protocol = ${protocol};
    SAI_InitStructure.SAI_DataSize = ${String(p.dataSize ?? '16') === '8' ? 'SAI_DataSize_8b' : String(p.dataSize) === '24' ? 'SAI_DataSize_24b' : String(p.dataSize) === '32' ? 'SAI_DataSize_32b' : 'SAI_DataSize_16b'};
    SAI_FrameInitStructure.SAI_FrameLength = ${Number(p.frameLength ?? 64)}U;
    SAI_FrameInitStructure.SAI_ActiveFrameLength = ${Number(p.activeFrameLength ?? 32)}U;
    SAI_FrameInitStructure.SAI_FSDefinition = SAI_FS_StartFrame;
    SAI_FrameInitStructure.SAI_FSPolarity = ${String(p.fsPolarity ?? 'low') === 'high' ? 'SAI_FS_ActiveHigh' : 'SAI_FS_ActiveLow'};
    SAI_FrameInitStructure.SAI_FSOffset = ${String(p.fsOffset ?? 'before') === 'on' ? 'SAI_FS_FirstBit' : 'SAI_FS_BeforeFirstBit'};
    SAI_SlotInitStructure.SAI_FirstBitOffset = ${Number(p.firstBitOffset ?? 0)}U;
    SAI_SlotInitStructure.SAI_SlotSize = ${String(p.slotSize ?? 'datasize') === '16' ? 'SAI_SlotSize_16b' : String(p.slotSize) === '32' ? 'SAI_SlotSize_32b' : 'SAI_SlotSize_DataSize'};
    SAI_SlotInitStructure.SAI_SlotNumber = ${Number(p.slotCount ?? 2)}U;
    SAI_SlotInitStructure.SAI_SlotActive = SAI_SlotActive_0 | SAI_SlotActive_1;
    SAI_InitStructure.SAI_MasterDivider = ${Number(p.mclkDiv ?? 0)}U;
    SAI_InitStructure.SAI_NoDivider = SAI_MasterDivider_Enabled;
    RCC_PLLI2SCmd(DISABLE);
    ${pllConfig}
    ${isL4 ? `RCC_SAIPLLI2SClkDivConfig(${Number(p.saiDiv ?? 1)}U);` : ''}
    RCC_PLLI2SCmd(ENABLE);
    while (RCC_GetFlagStatus(RCC_FLAG_PLLI2SRDY) == RESET) {}
    SAI_Init(SAI1_Block_A, &SAI_InitStructure);
    SAI_FrameInit(SAI1_Block_A, &SAI_FrameInitStructure);
    SAI_SlotInit(SAI1_Block_A, &SAI_SlotInitStructure);
    if (${p.useDma ? '1' : '0'}) {
        DMA_InitTypeDef DMA_InitStructure;
        RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_DMA2, ENABLE);
        DMA_StructInit(&DMA_InitStructure);
        DMA_InitStructure.DMA_Channel = DMA_Channel_0;
        DMA_InitStructure.DMA_PeripheralBaseAddr = (uint32_t)&SAI1_Block_A->DR;
        DMA_InitStructure.DMA_Memory0BaseAddr = ${Number(p.dmaBuffer ?? 0x20000000)}U;
        DMA_InitStructure.DMA_DIR = ${String(p.direction ?? 'tx') === 'rx' ? 'DMA_DIR_PeripheralToMemory' : 'DMA_DIR_MemoryToPeripheral'};
        DMA_InitStructure.DMA_BufferSize = 1U;
        DMA_InitStructure.DMA_PeripheralInc = DMA_PeripheralInc_Disable;
        DMA_InitStructure.DMA_MemoryInc = DMA_MemoryInc_Enable;
        DMA_InitStructure.DMA_PeripheralDataSize = DMA_PeripheralDataSize_HalfWord;
        DMA_InitStructure.DMA_MemoryDataSize = DMA_MemoryDataSize_HalfWord;
        DMA_InitStructure.DMA_Mode = DMA_Mode_Circular;
        DMA_InitStructure.DMA_Priority = DMA_Priority_High;
        DMA_Init(${String(p.direction ?? 'tx') === 'rx' ? 'DMA2_Stream3' : 'DMA2_Stream1'}, &DMA_InitStructure);
        DMA_Cmd(${String(p.direction ?? 'tx') === 'rx' ? 'DMA2_Stream3' : 'DMA2_Stream1'}, ENABLE);
        SAI_DMACmd(SAI1_Block_A, ENABLE);
    }
    SAI_Cmd(SAI1_Block_A, ENABLE);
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
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_100MHz;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;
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
    LTDC_Layer_InitStructure.LTDC_PixelFormat = LTDC_Pixelformat_RGB565;
    LTDC_Layer_InitStructure.LTDC_ConstantAlpha = 255U;
    LTDC_Layer_InitStructure.LTDC_BlendingFactor_1 = ${String(p.blendFactor1 ?? 'ca') === 'paxca' ? 'LTDC_BlendingFactor1_PAxCA' : 'LTDC_BlendingFactor1_CA'};
    LTDC_Layer_InitStructure.LTDC_BlendingFactor_2 = ${String(p.blendFactor2 ?? 'ca') === 'paxca' ? 'LTDC_BlendingFactor2_PAxCA' : 'LTDC_BlendingFactor2_CA'};
    LTDC_Layer_InitStructure.LTDC_CFBStartAdress = 0x20000000U;
    LTDC_Layer_InitStructure.LTDC_CFBLineLength = ${width * 2 - 1}U;
    LTDC_Layer_InitStructure.LTDC_CFBPitch = ${width * 2}U;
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
        LTDC_Layer_InitStructure.LTDC_CFBLineLength = ${width * 2 - 1}U;
        LTDC_Layer_InitStructure.LTDC_CFBPitch = ${width * 2}U;
        LTDC_Layer_InitStructure.LTDC_CFBLineNumber = ${height}U;
        LTDC_LayerInit(LTDC_Layer2, &LTDC_Layer_InitStructure);
        LTDC_LayerCmd(LTDC_Layer2, ENABLE);
    }
    LTDC_Cmd(ENABLE);
}
`;
}
