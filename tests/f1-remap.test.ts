import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

const baseFile = join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj');

async function generate(
  mutate: (project: any) => void,
): Promise<Map<string, string>> {
  const project = await loadProjectFile(baseFile);
  mutate(project);
  const resolved = await resolveProject(project);
  const errors = resolved.diagnostics.filter((item) => item.severity === 'error');
  expect(errors).toEqual([]);
  return new Map(renderProject(resolved).map((file) => [file.path, file.content]));
}

describe('STM32F1 重映射生成', () => {
  it('USART1 PB6/PB7 使用 GPIO_Remap_USART1', async () => {
    const files = await generate((project) => {
      project.pins = { PB6: { signal: 'USART1_TX' }, PB7: { signal: 'USART1_RX' } };
      project.peripherals = { USART1: { mode: 'Asynchronous', params: {} } };
    });
    expect(files.get('Core/Src/stl_uart.c')).toContain(
      'GPIO_PinRemapConfig(GPIO_Remap_USART1, ENABLE)',
    );
  });

  it('TIM3 PC6–PC9 使用 GPIO_FullRemap_TIM3', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103RCTx';
      project.device.package = 'LQFP64';
      project.pins = {
        PC6: { signal: 'TIM3_CH1' },
        PC7: { signal: 'TIM3_CH2' },
        PC8: { signal: 'TIM3_CH3' },
        PC9: { signal: 'TIM3_CH4' },
      };
      project.peripherals = { TIM3: { mode: 'Enabled', params: {} } };
    });
    expect(files.get('Core/Src/stl_tim.c')).toContain('GPIO_FullRemap_TIM3');
  });

  it('F1 XL TIM9 PE5/PE6 使用 GPIO_Remap_TIM9', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZGTx';
      project.device.package = 'LQFP144';
      project.pins = {
        PE5: { signal: 'TIM9_CH1' },
        PE6: { signal: 'TIM9_CH2' },
      };
      project.peripherals = { TIM9: { mode: 'Enabled', params: {} } };
    });
    expect(files.get('Core/Src/stl_tim.c')).toContain('GPIO_Remap_TIM9');
  });

  it('F105 CAN2 PB5/PB6 使用 GPIO_Remap_CAN2', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F105RCTx';
      project.device.package = 'LQFP64';
      project.pins = {
        PB5: { signal: 'CAN2_RX' },
        PB6: { signal: 'CAN2_TX' },
      };
      project.peripherals = { CAN2: { mode: 'Enabled', params: {} } };
    });
    expect(files.get('Core/Src/stl_can.c')).toContain('GPIO_Remap_CAN2');
  });

  it('F100 TIM12–TIM17 单通道及成组重映射', async () => {
    for (const [id, pins, macro] of [
      ['TIM15', { PB14: { signal: 'TIM15_CH1' }, PB15: { signal: 'TIM15_CH2' } }, 'GPIO_Remap_TIM15'],
      ['TIM12', { PB12: { signal: 'TIM12_CH1' } }, 'GPIO_Remap_TIM12'],
      ['TIM13', { PB0: { signal: 'TIM13_CH1' } }, 'GPIO_Remap_TIM13'],
      ['TIM14', { PB1: { signal: 'TIM14_CH1' } }, 'GPIO_Remap_TIM14'],
      ['TIM15', { PB15: { signal: 'TIM15_CH2' } }, 'GPIO_Remap_TIM15'],
      ['TIM16', { PA6: { signal: 'TIM16_CH1' } }, 'GPIO_Remap_TIM16'],
      ['TIM17', { PA7: { signal: 'TIM17_CH1' } }, 'GPIO_Remap_TIM17'],
    ] as const) {
      const files = await generate((project) => {
        project.device.id = 'st.stm32f1/STM32F100ZETx';
        project.device.package = 'LQFP144';
        if (project.clocks) project.clocks.targets = { SYSCLK: 24_000_000 };
        project.pins = pins;
        project.peripherals = { [id]: { mode: 'Enabled', params: {} } };
      });
      expect(files.get('Core/Src/stl_tim.c')).toContain(macro);
    }
  });

  it('F100 默认互补输出与 TIM16/TIM17 默认引脚不设置 AFIO 重映射', async () => {
    const files = await generate(project => {
      project.device.id = 'st.stm32f1/STM32F100ZETx';
      project.device.package = 'LQFP144';
      if (project.clocks) project.clocks.targets = { SYSCLK: 24_000_000 };
      project.pins = {PA2:{signal:'TIM15_CH1'},PB15:{signal:'TIM15_CH1N'},
        PB8:{signal:'TIM16_CH1'},PB9:{signal:'TIM17_CH1'}};
      project.peripherals = { TIM15:{mode:'Enabled'}, TIM16:{mode:'Enabled'}, TIM17:{mode:'Enabled'} };
    });
    expect(files.get('Core/Src/stl_tim.c')).not.toMatch(/GPIO_Remap_TIM1[567]/);
  });

  it('F1 XL TIM10–TIM14 重映射', async () => {
    const cases = [
      ['TIM10', { PF6: { signal: 'TIM10_CH1' } }, 'GPIO_Remap_TIM10'],
      ['TIM11', { PF7: { signal: 'TIM11_CH1' } }, 'GPIO_Remap_TIM11'],
      ['TIM13', { PF8: { signal: 'TIM13_CH1' } }, 'GPIO_Remap_TIM13'],
      ['TIM14', { PF9: { signal: 'TIM14_CH1' } }, 'GPIO_Remap_TIM14'],
    ] as const;
    for (const [id, pins, macro] of cases) {
      const files = await generate((project) => {
        project.device.id = 'st.stm32f1/STM32F103ZGTx';
        project.device.package = 'LQFP144';
        project.pins = pins;
        project.peripherals = { [id]: { mode: 'Enabled', params: {} } };
      });
      expect(files.get('Core/Src/stl_tim.c')).toContain(macro);
    }
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F100ZETx';
      project.device.package = 'LQFP144';
      if (project.clocks) project.clocks.targets = { SYSCLK: 24_000_000 };
      project.pins = {
        PB12: { signal: 'TIM12_CH1' },
        PB13: { signal: 'TIM12_CH2' },
      };
      project.peripherals = { TIM12: { mode: 'Enabled', params: {} } };
    });
    expect(files.get('Core/Src/stl_tim.c')).toContain('GPIO_Remap_TIM12');
    const xlFiles = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZGTx';
      project.device.package = 'LQFP144';
      project.pins = {
        PB14: { signal: 'TIM12_CH1' },
        PB15: { signal: 'TIM12_CH2' },
      };
      project.peripherals = { TIM12: { mode: 'Enabled', params: {} } };
    });
    expect(xlFiles.get('Core/Src/stl_tim.c')).not.toContain('GPIO_Remap_TIM12');
  });

  it('PA13/PA15 复用为 GPIO 时关闭 JTAG/SWD', async () => {
    const files = await generate((project) => {
      project.pins = {
        PA13: { signal: 'GPIO_Output' },
        PA15: { signal: 'GPIO_Output' },
      };
      project.peripherals = {};
    });
    expect(files.get('Core/Src/stl_system_config.c')).toContain('GPIO_Remap_SWJ_Disable');
    expect(files.get('Core/Src/main.c')).toMatch(/STL_Clock_Init\(\);[\s\S]*STL_GPIO_Init\(\);/);
  });
});
