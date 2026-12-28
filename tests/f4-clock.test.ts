import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';

describe('STM32F4 全型号时钟', () => {
  it('104 个 V1.9.0 支持的 F4 型号均可达到各自 SYSCLK 上限', async () => {
    const base = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
    const dir = join(repoRoot, 'packs', 'st.stm32f4', 'devices');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        displayName: string;
        core: { maxClockHz: number };
        packages: { name: string }[];
      };
      const project = structuredClone(base);
      project.device = {
        id: `st.stm32f4/${file.replace(/\.json$/, '')}`,
        package: device.packages[0]!.name,
        pack: 'st.stm32f4@0.2.0',
      };
      project.pins = {};
      project.peripherals = {};
      project.clocks = {
        sources: { HSE: { enabled: true, freq: 8_000_000 } },
        targets: { SYSCLK: device.core.maxClockHz },
      };
      const resolved = await resolveProject(project);
      expect(resolved.clock.sysclk, device.displayName).toBe(device.core.maxClockHz);
      expect(
        resolved.diagnostics.filter((item) => item.severity === 'error'),
        device.displayName,
      ).toEqual([]);
    }
  });
});

describe('STM32F4 图形时钟配置', () => {
  async function sample() {
    const p = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
    p.pins = {};
    p.peripherals = {};
    p.clocks = { targets: { SYSCLK: 168e6 } };
    return p;
  }
  it('USB 自动配钟保留原目标和手动 PLL 设置', async () => {
    const p = await sample();
    p.device.id = 'st.stm32f4/STM32F429ZITx';
    p.clocks = { targets: { SYSCLK: 180e6 } };
    p.peripherals = { USB_OTG_FS: { mode: 'Enabled' } };
    p.pins = { PA11: { signal: 'USB_OTG_FS_DM' }, PA12: { signal: 'USB_OTG_FS_DP' } };
    expect((await resolveProject(p)).clock).toMatchObject({ sysclk: 168e6, usbHz: 48e6 });
    expect(p.clocks.targets?.SYSCLK).toBe(180e6);
    p.clocks.overrides = { source: 'HSE', m: 8, n: 360, p: 2, q: 8 };
    const manual = await resolveProject(p);
    expect(manual.clock.sysclk).toBe(180e6);
    expect(manual.diagnostics.some(d => d.severity === 'error' && d.message.includes('48 MHz'))).toBe(true);
  });
  it('HSI 直连、RTC 分频及双路 MCO 使用独立的 SPL 设置', async () => {
    const p = await sample();
    p.clocks = {
      targets: { SYSCLK: 168e6 },
      sources: { HSE: { freq: 25e6 } },
      overrides: { source: 'HSI', m: 16, n: 336, p: 2, q: 7, sysSource: 'HSI', tickDiv: 8, rtcDiv: 25 },
    };
    p.peripherals = { RTC: { mode: 'Enabled', params: { clockSource: 'hse' } } };
    p.rcc = { hse: 'bypass', lse: false, css: false, mco: 'pll', mcoDiv: 4, mco2: 'plli2s', mco2Div: 2 };
    const r = await resolveProject(p);
    expect(r.clock).toMatchObject({ sysclk: 16e6, usbHz: 48e6 });
    const { renderProject } = await import('../src/codegen/generate.js');
    const files = renderProject(r);
    const read = (n: string) => files.find((f) => f.path.endsWith(n))!.content;
    const sys = read('stl_system_config.c');
    expect(sys).toContain('RCC_SYSCLKConfig(RCC_SYSCLKSource_HSI)');
    expect(sys).toContain('RCC_HSEConfig(RCC_HSE_Bypass)');
    expect(sys).toContain('RCC_PLLI2SConfig(192U, 2U)');
    expect(sys).toContain('RCC_MCO1Config(RCC_MCO1Source_PLLCLK, RCC_MCO1Div_4)');
    expect(sys).toContain('RCC_MCO2Config(RCC_MCO2Source_PLLI2SCLK, RCC_MCO2Div_2)');
    expect(read('stl_rtc.c')).toContain('RCC_RTCCLKSource_HSE_Div25');
    expect(read('.uvprojx')).toContain('HSE_VALUE=25000000UL');
  });
  it('USB 仅在启用时约束 PLLQ，APB1 不得超过 42 MHz', async () => {
    const p = await sample();
    p.clocks!.overrides = { q: 8 };
    const errors = async () =>
      (await resolveProject(p)).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
    expect(await errors()).toEqual([]);
    p.peripherals = { USB_OTG_FS: { mode: 'Enabled' } };
    expect(await errors()).toContain('CLOCK_F4_INVALID');
    p.clocks!.overrides = { q: 7, apb1Div: 2 };
    expect(await errors()).toContain('CLOCK_APB1_OVER');
  });
  it('F429 的 180 MHz 与 LCD 分频生成 OverDrive 和 PLLSAI', async () => {
    const p = await sample();
    p.device.id = 'st.stm32f4/STM32F429ZITx';
    p.clocks = { targets: { SYSCLK: 180e6 }, overrides: { saiN: 192, saiQ: 6, saiR: 4, lcdDiv: 8 } };
    p.peripherals = { LTDC: { mode: 'Enabled' } };
    const { renderProject } = await import('../src/codegen/generate.js');
    const sys = renderProject(await resolveProject(p)).find((f) =>
      f.path.endsWith('stl_system_config.c'),
    )!.content;
    expect(sys).toContain('PWR_OverDriveCmd(ENABLE)');
    expect(sys).toContain('RCC_PLLSAIConfig(192U, 6U, 4U)');
    expect(sys).toContain('RCC_LTDCCLKDivConfig(RCC_PLLSAIDivR_Div8)');
  });
  it('HCLK 反算在 USB 约束下选择准确的 48 MHz', async () => {
    const { f4Target } = await import('../src/solver/f4Profile.js');
    const plan = f4Target('STM32F401', 'HSE', 8e6, 84e6, true, true)!;
    expect(((8e6 / plan.m!) * plan.n!) / plan.q!).toBe(48e6);
    expect(f4Target('STM32F429', 'HSE', 8e6, 180e6, true, true)).toBeUndefined();
  });
});
