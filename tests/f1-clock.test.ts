import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';

const baseFile = join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj');

async function resolveAt(device: string, target: number) {
  const project = await loadProjectFile(baseFile);
  project.device.id = `st.stm32f1/${device}`;
  project.pins = {};
  project.peripherals = {};
  if (project.clocks) project.clocks.targets = { SYSCLK: target };
  return resolveProject(project);
}

describe('STM32F1 时钟上限', () => {
  it('F100 最高 24 MHz', async () => {
    const resolved = await resolveAt('STM32F100C4Tx', 72_000_000);
    expect(resolved.clock.sysclk).toBeLessThanOrEqual(24_000_000);
    expect(resolved.diagnostics.some((item) => item.code === 'CLOCK_OVER_MAX')).toBe(true);
  });

  it('125 个 F1 型号均可达到各自 SYSCLK 上限', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = join(repoRoot, 'packs', 'st.stm32f1', 'devices');
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, name), 'utf8')) as {
        core: { maxClockHz: number };
        packages: { name: string }[];
      };
      const chip = name.replace(/\.json$/, '');
      const project = await loadProjectFile(baseFile);
      project.device.id = `st.stm32f1/${chip}`;
      project.device.package = device.packages[0]!.name;
      project.pins = {};
      project.peripherals = {};
      if (project.clocks) project.clocks.targets = { SYSCLK: device.core.maxClockHz };
      const resolved = await resolveProject(project);
      expect(resolved.clock.sysclk, chip).toBe(device.core.maxClockHz);
      expect(
        resolved.diagnostics.filter((item) => item.severity === 'error'),
        chip,
      ).toEqual([]);
    }
  });

  it('F101 最高 36 MHz', async () => {
    const resolved = await resolveAt('STM32F101C8Tx', 36_000_000);
    expect(resolved.clock.sysclk).toBe(36_000_000);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
  });

  it('F102 最高 48 MHz', async () => {
    const resolved = await resolveAt('STM32F102C8Tx', 48_000_000);
    expect(resolved.clock.sysclk).toBeLessThanOrEqual(48_000_000);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
  });

  it('F107 PLL3 作为 I2S 时钟源', async () => {
    const project = await loadProjectFile(baseFile);
    project.device.id = 'st.stm32f1/STM32F107VCTx';
    project.device.package = 'LQFP100';
    project.pins = {};
    project.peripherals = {};
    project.clocks = {
      targets: { SYSCLK: 72_000_000 },
      overrides: {
        source: 'HSE',
        n: 9,
        pll3Prediv2: 1,
        pll3Mul: 16,
        i2s2Source: 'pll3',
        i2s3Source: 'sysclk',
      },
    };
    const resolved = await resolveProject(project);
    expect(resolved.clock.pll3).toEqual({ prediv2: 1, mul: 16, vcoHz: 128_000_000, i2sHz: 256_000_000 });
    expect(resolved.clock.i2s2Hz).toBe(256_000_000);
    expect(resolved.clock.i2s3Hz).toBe(72_000_000);
  });

  it('F103 最高 72 MHz', async () => {
    const resolved = await resolveAt('STM32F103C8Tx', 72_000_000);
    expect(resolved.clock.sysclk).toBe(72_000_000);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
  });
});

describe('F1 时钟树与 SPL 一致性', () => {
  async function sample(chip = 'STM32F103C8Tx') {
    const p = await loadProjectFile(baseFile);
    p.device.id = 'st.stm32f1/' + chip;
    p.device.package = chip === 'STM32F107VCTx' ? 'LQFP100' : 'LQFP48';
    p.pins = {};
    p.peripherals = {};
    return p;
  }

  it('HSI 直连 SYSCLK 时主 PLL 仍然使用 HSI/2，USB 与系统时钟独立', async () => {
    const p = await sample();
    p.clocks = {
      targets: { SYSCLK: 72e6 },
      overrides: { source: 'HSI', sysSource: 'HSI', n: 12, usbDiv: 1 },
    };
    const { clock } = await resolveProject(p);
    expect(clock).toMatchObject({ inputHz: 4e6, sysclk: 8e6, usbHz: 48e6 });
  });

  it('F103 USB 48 MHz 使用 /1，保留 ADC 和 AHB 分频', async () => {
    const p = await sample();
    p.clocks = { targets: { SYSCLK: 72e6 }, overrides: { n: 6, xtpre: 1, usbDiv: 1, adcDiv: 4, ahbDiv: 2 } };
    p.peripherals = { USB: { mode: 'Enabled' } };
    const r = await resolveProject(p);
    expect(r.clock).toMatchObject({ sysclk: 48e6, hclk: 24e6, adcHz: 6e6, usbHz: 48e6 });
    const { renderProject } = await import('../src/codegen/generate.js');
    const files = renderProject(r);
    for (const file of ['stl_system_config.c', 'hw_config.c']) {
      expect(files.find((f) => f.path.endsWith('/' + file))?.content).toContain(
        'RCC_USBCLKSource_PLLCLK_Div1',
      );
    }
  });

  it('F107 外部 25 MHz 经 PLL2 和 PREDIV1 得到 72 MHz，工程保留实际 HSE', async () => {
    const p = await sample('STM32F107VCTx');
    p.clocks = {
      sources: { HSE: { enabled: true, freq: 25e6 } },
      targets: { SYSCLK: 72e6 },
      overrides: {
        source: 'HSE',
        prediv1Source: 'PLL2',
        pll3Prediv2: 5,
        pll2Mul: 8,
        xtpre: 5,
        n: 9,
        adcDiv: 6,
        usbDiv: 1.5,
      },
    };
    const r = await resolveProject(p);
    expect(r.clock).toMatchObject({ inputHz: 8e6, sysclk: 72e6, usbHz: 48e6, xtpre: 5 });
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const { renderProject } = await import('../src/codegen/generate.js');
    const files = renderProject(r);
    const sys = files.find((f) => f.path.endsWith('stl_system_config.c'))!.content;
    expect(sys).toContain('RCC_PLL2Config(RCC_PLL2Mul_8)');
    expect(sys).toContain('RCC_PREDIV1Config(RCC_PREDIV1_Source_PLL2, RCC_PREDIV1_Div5)');
    expect(files.find((f) => f.path.endsWith('.uvprojx'))!.content).toContain('HSE_VALUE=25000000UL');
  });

  it('未开启的 USB、ADC 不拦截时钟调整，启用后校验', async () => {
    const p = await sample();
    p.clocks = { targets: { SYSCLK: 72e6 }, overrides: { n: 8, adcDiv: 2, usbDiv: 1 } };
    expect(
      (await resolveProject(p)).diagnostics.filter(
        (d) => d.code.startsWith('CLOCK_') && d.severity === 'error',
      ),
    ).toEqual([]);
    p.peripherals = { USB: { mode: 'Enabled' }, ADC1: { mode: 'Enabled' } };
    const codes = (await resolveProject(p)).diagnostics.map((d) => d.code);
    expect(codes).toContain('CLOCK_ADC_OVER_MAX');
    expect(codes).toContain('CLOCK_USB_REQUIRED');
  });

  it('RCC 参数、RTC 旁路和 PA8 输出写入标准库工程', async () => {
    const p = await sample();
    p.clocks = { targets: { SYSCLK: 72e6 } };
    p.peripherals = { RTC: { mode: 'Enabled', params: { clockSource: 'lse' } } };
    p.rcc = {
      hse: 'bypass',
      lse: true,
      lseBypass: true,
      hseTimeoutMs: 250,
      lseTimeoutMs: 3200,
      css: true,
      hsiTrim: 21,
      vdd: 3.15,
      prefetch: false,
      mco: 'hsi',
      mcoDiv: 1,
      mcoOpenDrain: true,
      mcoSpeed: 10,
      irqEnabled: true,
      irqPreempt: 2,
      irqSub: 1,
    };
    p.nvic = { priorityGroup: 2 };
    const { renderProject } = await import('../src/codegen/generate.js');
    const files = renderProject(await resolveProject(p));
    const read = (name: string) => files.find((f) => f.path.endsWith(name))!.content;
    const system = read('stl_system_config.c');
    for (const fragment of [
      'RCC_AdjustHSICalibrationValue(21U)',
      'RCC_HSEConfig(RCC_HSE_Bypass)',
      'RCC_FLAG_HSERDY, 250U',
      'RCC_FLAG_LSERDY, 3200U',
      'RCC_LSEConfig(RCC_LSE_Bypass)',
      'FLASH_PrefetchBuffer_Disable',
      'GPIO_Mode_AF_OD',
      'GPIO_Speed_10MHz',
      'NVIC_IRQChannel = RCC_IRQn',
      'PreemptionPriority = 2U',
      'SubPriority = 1U',
    ])
      expect(system).toContain(fragment);
    expect(read('stl_system_config.h')).toContain('STL_VDD_MV 3150U');
    expect(read('stl_rtc.c')).not.toContain('RCC_LSEConfig');
    expect(read('stm32f10x_it.c')).toContain('void RCC_IRQHandler(void)');
  });

  it('关闭 HSE 后不再生成依赖外部输入的时钟路径', async () => {
    const p = await sample('STM32F107VCTx');
    p.clocks = { targets: { SYSCLK: 72e6 }, overrides: { sysSource: 'HSE', prediv1Source: 'PLL2' } };
    p.rcc = { hse: 'off', css: true, lse: false, mco: 'pll3', mcoDiv: 1 };
    const r = await resolveProject(p);
    expect(r.clock.sysclk).toBe(8e6);
    const { renderProject } = await import('../src/codegen/generate.js');
    const sys = renderProject(r).find((f) => f.path.endsWith('stl_system_config.c'))!.content;
    expect(sys).not.toMatch(/RCC_HSEConfig|RCC_PLL[23]Config|RCC_ClockSecuritySystemCmd/);
    expect(sys).toContain('RCC_SYSCLKConfig(RCC_SYSCLKSource_HSI)');
    expect(sys).toContain('RCC_MCOConfig(RCC_MCO_HSI)');
  });

  it('无 LSE 引脚的封装及晶振脚复用冲突会阻止生成', async () => {
    const p = await sample('STM32F103T8Ux');
    p.device.package = 'VFQFPN36';
    p.rcc = { hse: 'on', lse: true, css: false, mco: 'none', mcoDiv: 1 };
    p.pins = { PD0: { signal: 'GPIO_Output' } };
    const codes = (await resolveProject(p)).diagnostics.map((d) => d.code);
    expect(codes).toContain('CLOCK_OSC_PIN_MISSING');
    expect(codes).toContain('CLOCK_OSC_CONFLICT');
  });

  it('目标频率反算符合 USB 约束和各子系列的倍频范围', async () => {
    const { f1Target } = await import('../src/solver/f1Profile.js');
    expect(f1Target('STM32F103C8', 'HSE', 8e6, 36e6, 72e6, true)).toMatchObject({
      ahbDiv: 2,
      n: 9,
      usbDiv: 1.5,
    });
    expect(f1Target('STM32F107VC', 'HSI', 8e6, 72e6, 72e6, false)).toBeUndefined();
    expect(f1Target('STM32F100C8', 'HSE', 24e6, 24e6, 24e6, false)).toMatchObject({ xtpre: 2, n: 2 });
  });
});
