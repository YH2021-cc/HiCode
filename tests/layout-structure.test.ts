import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

const baseFile = 'workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj';

describe('项目结构 2（current）', () => {
  it('F0 生成 BSP/Board 文件、Interfaces/Components，并把标签移到 bsp_pin_map.h', async () => {
    const project = await loadProjectFile(baseFile);
    project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
    project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
    project.pins = {
      PA5: { signal: 'GPIO_Output', label: 'LED' },
      PA6: { signal: 'GPIO_Input', label: 'BUTTON' },
      PA7: { signal: 'GPIO_Analog', label: 'SENSE' },
    };
    project.peripherals = {};
    project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
    project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
    project.codegen = { ...(project.codegen ?? {}), outputDir: 'out', generateProject: true, structure: 'current' };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const files = renderProject(resolved);
    for (const path of ['BSP/Board/board.h', 'BSP/Board/board.c', 'BSP/Board/bsp_pin_map.h', 'BSP/Board/bsp_delay.h', 'BSP/Board/bsp_delay.c', 'Interfaces/.gitkeep', 'Components/.gitkeep']) {
      expect(files.some((file) => file.path === path), path).toBe(true);
    }
    const main = files.find((file) => file.path === 'Core/Inc/main.h')?.content ?? '';
    const pinMap = files.find((file) => file.path === 'BSP/Board/bsp_pin_map.h')?.content ?? '';
    expect(main).not.toContain('LED_Pin');
    expect(pinMap).toContain('LED_Pin');
    expect(pinMap).toContain('LED_GPIO_Port');
    expect(pinMap).toContain('GPIO output pins');
    expect(pinMap).toContain('GPIO input pins');
    expect(pinMap).toContain('Analog pins');
    expect(pinMap).toContain('BSP_PIN_MAP_H');
    expect(files.find((file) => file.path === 'BSP/Board/bsp_delay.h')?.content).toContain('BSP_DELAY_H');
  });

  it('结构 1 为默认，main.h 保留标签', async () => {
    const project = await loadProjectFile(baseFile);
    project.pins = { PA5: { signal: 'GPIO_Output', label: 'LED' } };
    project.peripherals = {};
    project.codegen = { ...(project.codegen ?? {}), outputDir: 'out', generateProject: true };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const files = renderProject(resolved);
    const main = files.find((file) => file.path === 'Core/Inc/main.h')?.content ?? '';
    expect(main).toContain('LED_Pin');
    expect(files.some((file) => file.path === 'BSP/Board/board.c')).toBe(false);
  });
});
