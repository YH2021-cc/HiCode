import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 USART DMA 双缓冲模型', () => {
  it('保留 buffer2、TX 方向和 USART TX DMA 请求', async () => {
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
      PA9: { signal: 'USART1_TX' },
      PA10: { signal: 'USART1_RX' },
    };
    project.peripherals = {
      USART1: {
        mode: 'Asynchronous',
        params: { baudRate: 115200 },
        dma: [
          {
            request: 'USART1_TX',
            stream: 'DMA2 Stream7',
            direction: 'm2p',
            priority: 'high',
            channel: 4,
            doubleBuffer: true,
            buffer: '0x20000000',
            buffer2: '0x20000200',
            bufferSize: 32,
            memInc: true,
            periphInc: false,
            memDataWidth: 'byte',
            periphDataWidth: 'byte',
          },
        ],
      },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const files = renderProject(resolved);
    const text = files.find((file) => file.path === 'Core/Src/stl_uart.c')?.content ?? '';
    expect(text).toContain('DMA_DoubleBufferModeConfig(DMA2_Stream7, (uint32_t)(0x20000200), DMA_Memory_0)');
    expect(text).toContain('DMA_DIR_MemoryToPeripheral');
    expect(text).toContain('USART_DMACmd(USART1, USART_DMAReq_Tx, ENABLE)');
  });
});
