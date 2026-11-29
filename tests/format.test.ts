import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

const clangFormat = process.env.CLANG_FORMAT ?? 'D:\\software\\LLVM\\bin\\clang-format.exe';
const root = join('.audit', 'format-check');

describe('生成文件 clang-format 检查', () => {
  it('所有生成的 C/H 文件符合 .clang-format', async () => {
    if (!existsSync(clangFormat)) {
      throw new Error(`clang-format 不存在: ${clangFormat}`);
    }
    const project = await loadProjectFile(
      'workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj',
    );
    project.device.id = 'st.stm32f1/STM32F103ZETx';
    project.device.package = 'LQFP144';
    project.pins = {};
    project.peripherals = {
      USART1: { mode: 'Enabled', params: {} },
      SPI1: { mode: 'Enabled', params: {} },
      I2C1: { mode: 'Enabled', params: {} },
      ADC1: { mode: 'Enabled', params: {} },
      DAC: { mode: 'Enabled', params: {} },
      TIM3: { mode: 'Enabled', params: {} },
      SDIO: { mode: 'Enabled', params: {} },
      FSMC_NOR1: { mode: 'Enabled', params: {} },
      CAN1: { mode: 'Enabled', params: {} },
    };
    const resolved = await resolveProject(project);
    const previous = process.env.MGCODE_CLANG_FORMAT;
    process.env.MGCODE_CLANG_FORMAT = '1';
    try {
      rmSync(root, { recursive: true, force: true });
      mkdirSync(root, { recursive: true });
      const files = renderProject(resolved).filter((file) => /\.(c|h)$/.test(file.path));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const target = join(root, file.path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, file.content);
        const result = spawnSync(
          clangFormat,
          ['--style', 'file:.clang-format', '--dry-run', '--Werror', target],
          { encoding: 'utf8' },
        );
        expect(result.status, `${file.path}\n${result.stderr}`).toBe(0);
      }
    } finally {
      if (previous === undefined) delete process.env.MGCODE_CLANG_FORMAT;
      else process.env.MGCODE_CLANG_FORMAT = previous;
    }
  });
});
