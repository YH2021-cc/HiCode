import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 Ethernet 代码生成', () => {
  it('F407 生成 F4 ETH 初始化、RMII 引脚和中断', async () => {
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
      PA1: { signal: 'ETH_REF_CLK' },
      PA2: { signal: 'ETH_MDIO' },
      PA7: { signal: 'ETH_CRS_DV' },
      PC1: { signal: 'ETH_MDC' },
      PC4: { signal: 'ETH_RXD0' },
      PC5: { signal: 'ETH_RXD1' },
      PB11: { signal: 'ETH_TX_EN' },
      PB12: { signal: 'ETH_TXD0' },
      PB13: { signal: 'ETH_TXD1' },
    };
    project.peripherals = {
      ETH: { mode: 'Enabled', irqs:[{name:'Ethernet',irq:'ETH_IRQn',enabled:true,preempt:1,sub:0}], params: { interface: 'rmii', phyAddress: 1, phyReset: true, phyResetPin: 'PA0' } },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const files = renderProject(resolved);
    const source = (path: string) => files.find((file) => file.path === path)?.content ?? '';
    expect(source('Core/Src/stl_eth.c')).toContain('stm32f4x7_eth.h');
    expect(source('Core/Src/stl_eth.c')).toContain('RCC_AHB1Periph_ETH_MAC');
    expect(source('Core/Src/stl_eth.c')).toContain('GPIO_AF_ETH');
    expect(source('Core/Src/stl_eth.c')).toContain('GPIO_Pin_11');
    expect(source('Core/Src/stl_eth.c')).toContain('GPIO_Pin_0');
    expect(source('Core/Src/stl_eth_irq.c')).toContain('ETH_DMAClearITPendingBit');
    expect(source('CMakeLists.txt')).toContain('STM32F4x7_ETH_Driver');
  });
});
