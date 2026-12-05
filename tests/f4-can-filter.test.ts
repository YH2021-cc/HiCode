import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 CAN 标准帧过滤器', () => {
  it('标准帧过滤器不设置 IDE 位', async () => {
    const project = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
    project.device = {
      id: 'st.stm32f4/STM32F407ZGTx',
      package: 'LQFP144',
      pack: 'st.stm32f4@0.2.0',
    };
    project.toolchain = {
      id: 'cmake-gcc',
      compiler: 'gcc',
      generateUnderRoot: false,
      heapSize: '0x200',
      stackSize: '0x400',
    };
    project.pins = {
      PA11: { signal: 'CAN1_RX' },
      PA12: { signal: 'CAN1_TX' },
    };
    project.peripherals = {
      CAN1: {
        mode: 'Enabled',
        params: {
          operatingMode: 'loopback',
          prescaler: 6,
          bs1: 11,
          bs2: 2,
          sjw: 1,
          filters: [
            { bank: 0, mode: 'mask', scale: '32', id: 0, mask: 0, fifo: 'fifo0', extended: false },
          ],
        },
      },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const text =
      renderProject(resolved).find((file) => file.path === 'Core/Src/stl_can.c')?.content ?? '';
    expect(text).toContain('CAN_FilterIdLow = (uint16_t)(0U & 0xFFFFU)');
    expect(text).toContain('CAN_FilterMaskIdLow = (uint16_t)(0U & 0xFFFFU)');
  });
});
