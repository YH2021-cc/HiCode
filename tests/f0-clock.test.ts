import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';

describe('STM32F0 全型号时钟', () => {
  it('111 个型号均可达到各自 SYSCLK 上限，ADC/APB/Flash 不超限', async () => {
    const base = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    const dir = join(repoRoot, 'packs', 'st.stm32f0', 'devices');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        displayName: string;
        core: { maxClockHz: number };
        packages: { name: string }[];
      };
      const project = structuredClone(base);
      project.device = {
        id: `st.stm32f0/${file.replace(/\.json$/, '')}`,
        package: device.packages[0]!.name,
        pack: 'st.stm32f0@0.1.0',
      };
      project.pins = {};
      project.peripherals = {};
      project.clocks = {
        sources: { HSE: { enabled: true, freq: 8_000_000 } },
        targets: { SYSCLK: device.core.maxClockHz },
      };
      const resolved = await resolveProject(project, { packsRoot: join(repoRoot, 'packs') });
      expect(resolved.clock.sysclk, device.displayName).toBe(device.core.maxClockHz);
      expect(resolved.clock.adcHz, device.displayName).toBeLessThanOrEqual(14_000_000);
      expect(resolved.clock.pclk1, device.displayName).toBeLessThanOrEqual(48_000_000);
      expect(resolved.clock.pclk2, device.displayName).toBeLessThanOrEqual(48_000_000);
      expect(resolved.clock.apb2Div, device.displayName).toBe(1);
      expect(resolved.clock.pclk2, device.displayName).toBe(resolved.clock.hclk);
      expect(resolved.clock.flashLatency, device.displayName).toBe(
        device.core.maxClockHz > 24_000_000 ? 1 : 0,
      );
      expect(
        resolved.diagnostics.filter((item) => item.severity === 'error'),
        device.displayName,
      ).toEqual([]);
    }
  });

  it('HSI/HSI48 源也满足 F0 时钟约束', async () => {
    const base = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    for (const [source, pattern] of [
      ['HSI', /^STM32F0/],
      ['HSI48', /^STM32F0(71|72|78|91|98)/],
    ] as const) {
      const file = readdirSync(join(repoRoot, 'packs', 'st.stm32f0', 'devices')).find((name) =>
        pattern.test(name),
      );
      expect(file, source).toBeTruthy();
      const device = JSON.parse(
        readFileSync(join(repoRoot, 'packs', 'st.stm32f0', 'devices', file!), 'utf8'),
      ) as any;
      const project = structuredClone(base);
      project.device = {
        id: `st.stm32f0/${file!.replace(/\.json$/, '')}`,
        package: device.packages[0]!.name,
        pack: 'st.stm32f0@0.1.0',
      };
      project.pins = {};
      project.peripherals = {};
      project.clocks = {
        sources: { HSE: { enabled: true, freq: 8_000_000 } },
        targets: { SYSCLK: 48_000_000 },
        overrides: { source },
      };
      const resolved = await resolveProject(project, { packsRoot: join(repoRoot, 'packs') });
      expect(resolved.clock.sysclk, `${device.displayName} ${source}`).toBe(48_000_000);
      expect(resolved.clock.adcHz, `${device.displayName} ${source}`).toBeLessThanOrEqual(14_000_000);
      expect(resolved.clock.apb2Div, `${device.displayName} ${source}`).toBe(1);
    }
  });
});

describe('F0 时钟路径和标准库生成', () => {
  async function makeProject() {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
    project.pins = {};
    project.peripherals = {};
    project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
    project.clocks = { targets: { SYSCLK: 48e6 }, overrides: { source: 'HSE', n: 5, xtpre: 1 } };
    return project;
  }

  it('F030 固定 HSI /2，F072 支持 HSI48 直连及 USB 独立保留 PLL', async () => {
    const { solveF0Clock, f0Target, f0Profile } = await import('../src/solver/f0Profile.js');
    const small = 'STM32F030F4Px',
      large = 'STM32F072CBTx';
    expect(solveF0Clock(48e6, 8e6, { source: 'HSI', xtpre: 1, n: 12 }, small).solution.inputHz).toBe(4e6);
    expect(solveF0Clock(48e6, 8e6, { source: 'HSI48' }, small).diagnostics).toHaveLength(1);
    expect(solveF0Clock(48e6, 8e6, { source: 'HSI48' }, large).solution.sysclk).toBe(48e6);
    expect(f0Target(large, 'HSE', 8e6, 24e6, true)).toMatchObject({ ahbDiv: 2, n: 6 });
    expect(f0Profile('STM32F051C8Tx').mcoDiv).toBe(false);
    expect(f0Profile('STM32F091RCTx').usarts).toBe(3);
  });

  it('USB 和 RTC 随外设启用，USB 可切到 HSI48', async () => {
    const { renderProject } = await import('../src/codegen/generate.js');
    const system = (r: Awaited<ReturnType<typeof resolveProject>>) =>
      renderProject(r).find((x) => x.path.endsWith('stl_system_config.c'))!.content;
    const project = await makeProject();
    const off = await resolveProject(project);
    expect(off.clock.usbHz).toBeNull();
    expect(system(off)).not.toMatch(/RCC_(USBCLK|RTCCLK)Config/);
    project.peripherals = {
      USB: { mode: 'Enabled' },
      RTC: { mode: 'Enabled', params: { clockSource: 'hse' } },
    };
    expect((await resolveProject(project)).diagnostics.some((d) => d.message.includes('USB 需要'))).toBe(
      true,
    );
    project.clocks!.overrides!.usbSource = 'hsi48';
    const on = await resolveProject(project);
    expect(on.clock.usbHz).toBe(48e6);
    expect(on.clock.rtcHz).toBe(250000);
    expect(system(on)).toContain('RCC_USBCLKConfig(RCC_USBCLK_HSI48)');
    expect(system(on)).toContain('RCC_RTCCLKConfig(RCC_RTCCLKSource_HSE');
  });

  it('关闭 HSE 后重置时钟回退到 HSI，串口使用独立时钟源', async () => {
    const project = await makeProject();
    project.rcc = { hse: 'off', css: false, lse: false, lsi: false, mco: 'none', mcoDiv: 1 };
    project.clocks!.overrides = {};
    expect((await resolveProject(project)).clock.sysclk).toBe(8e6);
    project.clocks!.overrides = {
      source: 'HSI',
      sysSource: 'PLL',
      xtpre: 2,
      n: 12,
      apb1Div: 2,
      usart1Source: 'hsi',
    };
    project.pins = { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } };
    project.peripherals = { USART1: { mode: 'Asynchronous', params: { baudRate: 115200 } } };
    const r = await resolveProject(project);
    expect(r.clock.pclk1).toBe(24e6);
    expect(r.uarts[0]?.clockHz).toBe(8e6);
  });

  it('ADC 仅在启用后检查 PCLK 分频', async () => {
    const project = await makeProject();
    project.clocks!.overrides = { adcDiv: 2, adcSource: 'pclk' };
    const adcError = async () =>
      (await resolveProject(project)).diagnostics.some((d) => d.message.includes('ADC 必须'));
    expect(await adcError()).toBe(false);
    project.peripherals = { ADC: { mode: 'Enabled' } };
    expect(await adcError()).toBe(true);
    project.clocks!.overrides.apb1Div = 2;
    expect(await adcError()).toBe(false);
    expect((await resolveProject(project)).clock.adcHz).toBe(12e6);
  });
});
