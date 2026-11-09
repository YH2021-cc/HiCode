import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { parseByteSize, parseCmsisPdsc, readCmsisPdsc, toPackDraft } from '../src/vendor/cmsis-pack.js';
import { writeVendorPack } from '../src/vendor/import.js';
import { readPinMux } from '../src/vendor/pinmux.js';
import { readSvd } from '../src/vendor/svd.js';
import { solveClock } from '../src/solver/clock.js';
import type { ClockSpec, ProjectFile } from '../src/core/types.js';
import { resolveProject } from '../src/core/resolve.js';
import { listVendorAdapters, resolveVendorAdapter } from '../src/vendor/registry.js';
import { auditVendorPack } from '../src/vendor/baseline.js';

const fixture = join(process.cwd(), 'tests', 'fixtures', 'sample.pdsc');

describe('CMSIS-Pack 自动导入', () => {
  it('解析器件、内存和封装', async () => {
    const devices = await readCmsisPdsc(fixture);
    expect(devices.map((device) => device.name)).toEqual(['ACME103C8', 'ACME103RB']);
    expect(devices[0]!.memory).toEqual({ flash: 64 * 1024, ram: 20 * 1024 });
    expect(devices[0]!.packages[0]).toEqual({ name: 'LQFP48', pinCount: 48 });
    expect(devices[0]!.core.maxClockHz).toBe(72_000_000);
    expect(devices[0]!.core.arch).toBe('cortex-m3');
  });

  it('解析容量单位', () => {
    expect(parseByteSize('64k')).toBe(65536);
    expect(parseByteSize('1M')).toBe(1024 * 1024);
    expect(parseByteSize('0x1000')).toBe(4096);
  });

  it('按包 ID 解析厂商适配器', () => {
    expect(resolveVendorAdapter('st.stm32f1')?.defaultSdkAdapter).toBe('st-spl-f1');
    expect(resolveVendorAdapter('st.stm32f4')?.codegenBackend).toBe('st-spl');
    expect(listVendorAdapters().length).toBeGreaterThanOrEqual(2);
  });

  it('导入 SVD 和 pinmux 后生成真实引脚/外设', async () => {
    const devices = await readCmsisPdsc(fixture);
    const pinmux = await readPinMux(join(process.cwd(), 'tests', 'fixtures', 'sample.pinmux.json'));
    const peripherals = await readSvd(join(process.cwd(), 'tests', 'fixtures', 'sample.svd'));
    const draft = toPackDraft(devices, { packId: 'acme.f1', pinmux, peripherals });
    expect(draft.devices[0]!.packages[0]!.pins).toHaveLength(3);
    expect(draft.devices[0]!.packages[0]!.pins[0]!.mux?.[0]!.signal).toBe('USART2_CTS');
    expect(draft.devices[0]!.peripherals.find((p) => p.instance === 'USART2')?.base).toBe('0x40004400');
  });

  it('通用时钟图可求解固定/分频树', () => {
    const spec: ClockSpec = {
      schema: 'mgcode.clock/v1',
      solver: 'generic',
      sources: [{ id: 'HSI', type: 'osc', freq: 8_000_000, alwaysOn: true }],
      nodes: [
        { id: 'SYSCLK', type: 'mux', inputs: ['HSI'] },
        { id: 'AHB', type: 'div', input: 'SYSCLK', div: [1, 2] },
        { id: 'APB1', type: 'div', input: 'AHB', div: [1, 2] },
        { id: 'APB2', type: 'div', input: 'AHB', div: [1] },
      ],
    };
    const solved = solveClock(spec, { hseHz: 8_000_000 }).solution;
    expect(solved?.sysclk).toBe(8_000_000);
    expect(solved?.hclk).toBe(8_000_000);
  });

  it('导入的器件包可被工程解析和通用时钟求解', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mgcode-vendor-resolve-'));
    try {
      const devices = await readCmsisPdsc(fixture);
      const pinmux = await readPinMux(join(process.cwd(), 'tests', 'fixtures', 'sample.pinmux.json'));
      const draft = toPackDraft(devices, { packId: 'acme.f1', pinmux });
      await writeVendorPack(draft, join(root, 'acme.f1'));
      const project: ProjectFile = {
        schema: 'mgcode.project/v1',
        name: 'acme-demo',
        device: { id: 'acme.f1/ACME103C8', package: 'LQFP48', pack: 'acme.f1@0.1.0' },
        sdk: { adapter: 'generic', path: process.cwd(), mode: 'copy' },
        toolchain: { id: 'cmake-gcc', compiler: 'gcc' },
        clocks: { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 8_000_000 } },
        pins: {},
        peripherals: {},
      };
      const resolved = await resolveProject(project, { packsRoot: root });
      expect(resolved.pkg.pins.length).toBe(3);
      expect(resolved.clock.sysclk).toBe(8_000_000);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('验收器报告引脚/时钟/后端缺口', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mgcode-vendor-audit-'));
    try {
      const devices = await readCmsisPdsc(fixture);
      await writeVendorPack(toPackDraft(devices, { packId: 'acme.f1' }), join(root, 'acme.f1'));
      const report = await auditVendorPack(join(root, 'acme.f1'));
      expect(report.devices).toBe(2);
      expect(report.withClock).toBe(2);
      expect(report.pins).toBe(0);
      expect(report.warnings.some((warning) => warning.includes('没有任何引脚数据'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('写出可被 pack loader 加载的包', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mgcode-vendor-'));
    try {
      const devices = await readCmsisPdsc(fixture);
      const draft = toPackDraft(devices, { packId: 'acme.f1', displayName: 'ACME F1' });
      await writeVendorPack(draft, root);
      const pack = await loadPack(root);
      expect(pack.manifest.id).toBe('acme.f1');
      expect([...pack.devices.keys()]).toEqual(['acme.f1/ACME103C8', 'acme.f1/ACME103RB']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
