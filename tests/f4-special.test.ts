import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

async function render(peripherals: Record<string, { mode: string; params?: Record<string, unknown> }>) {
  const project = await loadProjectFile('tests/fixtures/STM32F407ZGTx.mgproj');
  project.device = {
    id: 'st.stm32f4/STM32F429BITx',
    package: 'LQFP208',
    pack: 'st.stm32f4@0.2.0',
  };
  project.toolchain = {
    id: 'cmake-gcc',
    compiler: 'gcc',
    generateUnderRoot: false,
    heapSize: '0x200',
    stackSize: '0x400',
  };
  project.pins = {};
  project.peripherals = peripherals;
  return renderProject(await resolveProject(project));
}

describe('STM32F4 专用外设代码生成', () => {
  it('拒绝 SAI1 无效时隙和帧长', async () => {
    for (const params of [{ slotActive: 4 }, { frameLength: 48 }, { dataSize: '24', slotSize: '16' }]) {
      await expect(render({ SAI1: { mode: 'Enabled', params } })).rejects.toThrow(/SAI1/);
    }
  });
  it('DMA2D、SAI1、LTDC 生成对应初始化文件', async () => {
    const files = await render({
      DMA2D: { mode: 'Enabled', params: { mode: 'm2m', colorMode: 'rgb565' } },
      SAI1: { mode: 'Enabled', params: { protocol: 'i2s', master: true, dataSize: '16' } },
      LTDC: { mode: 'Enabled', params: { width: 800, height: 480, layer2Enable: true, colorKeyEnable: true, clutEnable: true } },
    });
    const source = (path: string) => files.find((file) => file.path === path)?.content ?? '';
    expect(source('Core/Src/stl_dma2d.c')).toContain('DMA2D_Init');
    expect(source('Core/Src/stl_sai.c')).toContain('SAI_Init');
    expect(source('Core/Src/stl_sai.c')).toContain('I2S_FS_ChannelIdentification');
    expect(source('Core/Src/stl_sai.c')).toContain('SAI_SlotSize_32b');
    expect(source('Core/Src/stl_sai.c')).not.toMatch(/stm32f4xx_dma\.h|DMA_InitTypeDef/);
    expect(source('Core/Src/stl_sai.c')).toContain('SAI_Mode_MasterTx');
    expect(source('Core/Src/stl_ltdc.c')).toContain('LTDC_Init');
    expect(source('Core/Src/stl_ltdc.c')).toContain('LTDC_LayerInit');
    expect(source('Core/Src/stl_ltdc.c')).toContain('LTDC_CLUTInit');
    expect(source('Core/Src/stl_ltdc.c')).toContain('LTDC_Layer2');
    expect(source('Core/Src/stl_ltdc.c')).toContain('LTDC_ColorKeyingConfig');
    expect(source('CMakeLists.txt')).toContain('stm32f4xx_dma2d.c');
    expect(source('CMakeLists.txt')).toContain('stm32f4xx_sai.c');
    expect(source('CMakeLists.txt')).toContain('stm32f4xx_ltdc.c');
  });
});
