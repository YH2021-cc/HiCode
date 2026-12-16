import type { ClockOverrides, ClockSolution, ClockSpec, Diagnostic } from '../core/types.js';

import { f4Profile } from './f4Profile.js';
import { f1Profile, f1Aux, f1Apb, f1Ahb } from './f1Profile.js';

export interface ClockSolveOptions {
  deviceId?: string;
  mco?: string;
  deviceMax?: number;
  hseHz?: number;
  targetHz?: number;
  overrides?: ClockOverrides;
}

interface Candidate {
  solution: ClockSolution;
  score: number[];
}

/**
 * STM32F4 PLL 求解器。
 * - 无 overrides：在约束内自动搜索目标频率（并给出一组推荐解）；
 * - 有 overrides：按用户给定的 M/N/P/Q 与分频器计算，约束违规时返回 error 诊断。
 */
export function solveClock(
  spec: ClockSpec,
  opts: ClockSolveOptions = {},
): { solution?: ClockSolution; diagnostics: Diagnostic[] } {
  const target = opts.targetHz ?? 168_000_000;
  const hse = opts.hseHz ?? 8_000_000;

  if (spec.solver === 'stm32f0-pll') {
    return solveF0Clock(spec, target, hse, opts.overrides);
  }

  if (spec.solver === 'stm32f1-pll') {
    return solveF1Clock(spec, target, hse, opts.overrides, opts.deviceId, opts.deviceMax, opts.mco);
  }

  if (spec.solver === 'generic') {
    return solveGenericClock(spec, hse, opts.overrides);
  }

  const pllNode = spec.nodes.find((n) => n.type === 'pll');
  const ahbNode = spec.nodes.find((n) => n.id === 'AHB');
  const apb1Node = spec.nodes.find((n) => n.id === 'APB1');
  const apb2Node = spec.nodes.find((n) => n.id === 'APB2');
  if (!pllNode || !ahbNode || !apb1Node || !apb2Node) {
    return {
      diagnostics: [
        { severity: 'error', code: 'CLOCK_SPEC_INVALID', message: '时钟描述缺少 PLL/AHB/APB 节点' },
      ],
    };
  }

  const hsi = Number(spec.sources.find((s) => s.id === 'HSI')?.freq ?? 16_000_000);
  const profile = opts.deviceId ? f4Profile(opts.deviceId) : undefined;
  const maxSysclk = Math.min(opts.deviceMax ?? Infinity, profile?.max ?? Infinity, Number(spec.nodes.find((n) => n.id === 'SYSCLK')?.max ?? 168_000_000));
  const maxAhb = Math.min(maxSysclk, Number(ahbNode.max ?? maxSysclk));
  const maxApb1 = profile?.apb1 ?? Number(apb1Node.max ?? 42_000_000);
  const maxApb2 = profile?.apb2 ?? Number(apb2Node.max ?? 84_000_000);
  const ahbDivs = ahbNode.div ?? [1];
  const apb1Divs = apb1Node.div ?? [1];
  const apb2Divs = apb2Node.div ?? [1];

  if (opts.overrides && Object.keys(opts.overrides).length) {
    const base = opts.overrides.m && opts.overrides.n && opts.overrides.p && opts.overrides.q
      ? undefined : solveClock(spec,{...opts,overrides:undefined}).solution?.pll;
    return buildManual({
      spec,
      hse,
      hsi,
      overrides: { ...base, ...opts.overrides },
      maxSysclk,
      maxAhb,
      maxApb1,
      maxApb2,
      ahbDivs,
      apb1Divs,
      apb2Divs,
    });
  }

  const candidates: Candidate[] = [];

  for (const src of [
    { id: 'HSE' as const, hz: hse },
    { id: 'HSI' as const, hz: hsi },
  ]) {
    for (let m = 2; m <= 63; m++) {
      const vcoIn = src.hz / m;
      if (vcoIn < 1_000_000 || vcoIn > 2_000_000) continue;
      for (let n = 50; n <= 432; n++) {
        const vcoOut = vcoIn * n;
        if (vcoOut < 100_000_000 || vcoOut > 432_000_000) continue;
        for (const p of [2, 4, 6, 8]) {
          const sysclk = vcoOut / p;
          if (sysclk > maxSysclk) continue;
          if (Math.abs(sysclk - target) > 0.5) continue;

          const ahbDiv = smallestDiv(ahbDivs, sysclk, maxAhb);
          if (ahbDiv === undefined) continue;
          const hclk = sysclk / ahbDiv;
          const apb1Div = smallestDiv(apb1Divs, hclk, maxApb1);
          const apb2Div = smallestDiv(apb2Divs, hclk, maxApb2);
          if (apb1Div === undefined || apb2Div === undefined) continue;

          let q = 2;
          let bestQErr = Number.POSITIVE_INFINITY;
          for (let cand = 2; cand <= 15; cand++) {
            const err = Math.abs(vcoOut / cand - 48_000_000);
            if (err < bestQErr) {
              bestQErr = err;
              q = cand;
            }
          }

          const solution: ClockSolution = {
            source: src.id,
            inputHz: src.hz,
            pll: { m, n, p, q },
            vcoInHz: vcoIn,
            vcoOutHz: vcoOut,
            sysclk,
            hclk,
            pclk1: hclk / apb1Div,
            pclk2: hclk / apb2Div,
            usbHz: bestQErr < 1 ? vcoOut / q : null,
            ahbDiv,
            apb1Div,
            apb2Div,
            flashLatency: lookupFlashLatency(spec, hclk),
          };

          candidates.push({
            solution,
            score: [
              src.id === 'HSE' ? 0 : 1,
              bestQErr < 1 ? 0 : 1,
              Math.abs(vcoIn - 1_000_000) < 1 ? 0 : 1,
              Math.abs(vcoOut - 336_000_000) < 1 ? 0 : 1,
              p === 2 ? 0 : 1,
              m,
            ],
          });
        }
      }
    }
  }

  if (candidates.length === 0) {
    return {
      diagnostics: [
        {
          severity: 'error',
          code: 'CLOCK_UNSOLVABLE',
          message: `无法在约束内达到目标频率 ${formatHz(target)}，请检查 HSE 频率或目标值`,
        },
      ],
    };
  }

  candidates.sort((a, b) => compareScore(a.score, b.score));
  const solution = candidates[0]!.solution;
  const diagnostics: Diagnostic[] = [];
  if (solution.usbHz === null) {
    diagnostics.push({
      severity: 'warning',
      code: 'CLOCK_USB_INEXACT',
      message: '当前 PLL 配置无法得到精确 48 MHz USB 时钟',
    });
  }
  return { solution, diagnostics };
}

function solveGenericClock(
  spec: ClockSpec,
  hse: number,
  overrides: ClockOverrides = {},
): { solution?: ClockSolution; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const sources = new Map(spec.sources.map((source) => [source.id, source]));
  const nodes = new Map(spec.nodes.map((node) => [node.id, node]));
  const cache = new Map<string, number>();
  let chosenSource: 'HSE' | 'HSI' = overrides.source === 'HSI' ? 'HSI' : 'HSE';

  const sourceHz = (id: string): number | undefined => {
    const source = sources.get(id);
    if (!source) return undefined;
    if (id === 'HSE') return hse;
    return typeof source.freq === 'number' ? source.freq : source.default;
  };

  const resolve = (id: string): number | undefined => {
    if (cache.has(id)) return cache.get(id);
    const direct = sourceHz(id);
    if (direct) {
      cache.set(id, direct);
      return direct;
    }
    const node = nodes.get(id);
    if (!node) return undefined;
    let value: number | undefined;
    if (node.type === 'mux') {
      for (const candidate of node.inputs ?? []) {
        value = resolve(candidate);
        if (value) { if (candidate === 'HSI' || candidate === 'HSE') chosenSource = candidate; break; }
      }
    } else if (node.type === 'div') {
      const base = node.input ? resolve(node.input) : undefined;
      const divs = node.div ?? [1];
      const requested = id === 'AHB' || id === 'HCLK' ? overrides.ahbDiv : id === 'APB1' ? overrides.apb1Div : id === 'APB2' ? overrides.apb2Div : undefined;
      const div = requested && divs.includes(requested) ? requested : divs[0]!;
      if (base) value = base / div;
    } else if (node.type === 'fixed') {
      const out = Number(node.out?.hz ?? node.out?.freq ?? node.params?.hz ?? 0);
      if (out > 0) value = out;
    } else if (node.type === 'gate') {
      value = node.input ? resolve(node.input) : undefined;
    } else if (node.type === 'pll') {
      diagnostics.push({ severity: 'error', code: 'CLOCK_GENERIC_PLL', message: '通用时钟图暂不支持 PLL 节点，请提供厂商 clock adapter' });
    }
    if (value !== undefined) cache.set(id, value);
    return value;
  };

  const sysclk = resolve('SYSCLK') ?? resolve('SYS') ?? sourceHz(chosenSource);
  if (!sysclk) {
    return { diagnostics: [...diagnostics, { severity: 'error', code: 'CLOCK_GENERIC_SYSCLK', message: '通用时钟图无法解析 SYSCLK' }] };
  }
  const hclk = resolve('HCLK') ?? resolve('AHB') ?? sysclk;
  const pclk1 = resolve('PCLK1') ?? resolve('APB1') ?? hclk;
  const pclk2 = resolve('PCLK2') ?? resolve('APB2') ?? hclk;
  const source = chosenSource === 'HSI' ? 'HSI' : 'HSE';
  return {
    solution: {
      source,
      inputHz: source === 'HSI' ? (sourceHz('HSI') ?? hse) : hse,
      pll: { m: 1, n: 1, p: 1, q: 1 },
      vcoInHz: hse,
      vcoOutHz: sysclk,
      sysclk,
      hclk,
      pclk1,
      pclk2,
      usbHz: null,
      ahbDiv: 1,
      apb1Div: 1,
      apb2Div: 1,
      flashLatency: lookupFlashLatency(spec, hclk),
    },
    diagnostics,
  };
}

function solveF0Clock(
  spec: ClockSpec,
  target: number,
  hse: number,
  overrides?: ClockOverrides,
): { solution?: ClockSolution; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const specMax = Number(spec.nodes.find((node) => node.id === 'SYSCLK')?.max ?? 48_000_000);
  const maxSysclk = Math.min(specMax, target || specMax);
  const maxApb1 = Number(spec.nodes.find((node) => node.id === 'APB1')?.max ?? 48_000_000);
  const maxApb2 = Number(spec.nodes.find((node) => node.id === 'APB2')?.max ?? 48_000_000);
  const hsi = Number(spec.sources.find((source) => source.id === 'HSI')?.freq ?? 8_000_000);
  const source = overrides?.source ?? 'HSE';
  if (source === 'HSI48') {
    const sysclk = 48_000_000;
    const ahbDiv = Math.max(1, Math.trunc(overrides?.ahbDiv ?? 1));
    const hclk = sysclk / ahbDiv;
    const apb1Div = Math.max(1, Math.trunc(overrides?.apb1Div ?? 1));
    // STM32F0 has no APB2 prescaler: PCLK2 is always HCLK.
    const apb2Div = 1;
    const pclk2 = hclk;
    const adcDiv = pclk2 / 2 <= 14_000_000 ? 2 : 4;
    const adcHz = pclk2 / adcDiv;
    const adcDiagnostics = adcHz > 14_000_000
      ? [{ severity: 'error' as const, code: 'CLOCK_ADC_OVER_MAX', message: `ADC ${formatHz(adcHz)} 超过 F0 最大 14 MHz` }]
      : [];
    return {
      solution: {
        source: 'HSI48', inputHz: 48_000_000, pll: { m: 1, n: 1, p: 1, q: 1 },
        vcoInHz: 48_000_000, vcoOutHz: sysclk, sysclk, hclk,
        pclk1: hclk / apb1Div, pclk2,
        usbHz: 48_000_000, usbSource: 'hsi48', adcHz, rtcHz: spec.sources.some((item) => item.id === 'LSE') ? 32_768 : 40_000,
        adcDiv, ahbDiv, apb1Div, apb2Div, flashLatency: hclk <= 24_000_000 ? 0 : 1,
      },
      diagnostics: adcDiagnostics,
    };
  }
  let multiplier = 2;
  if (overrides?.n !== undefined) {
    multiplier = Math.max(2, Math.min(16, Math.round(overrides.n)));
  } else {
    for (const mul of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) {
      const input = source === 'HSI' ? hsi / 2 : hse;
      const value = input * mul;
      if (value <= Math.min(target, maxSysclk) + 0.5) multiplier = mul;
    }
  }
  const input = source === 'HSI' ? hsi / 2 : hse;
  const sysclk = input * multiplier;
  const ahbDiv = Math.max(1, Math.trunc(overrides?.ahbDiv ?? 1));
  const hclk = sysclk / ahbDiv;
  const apb1Div = Math.max(1, Math.trunc(overrides?.apb1Div ?? (hclk > maxApb1 ? 2 : 1)));
  // STM32F0 has no APB2 prescaler: PCLK2 is always HCLK.
  const apb2Div = 1;
  const pclk1 = hclk / apb1Div;
  const pclk2 = hclk;
  const adcDiv = pclk2 / 2 <= 14_000_000 ? 2 : 4;
  const adcHz = pclk2 / adcDiv;
  const rtcHz = spec.sources.some((item) => item.id === 'LSE') ? 32_768 : 40_000;
  const flashLatency = hclk <= 24_000_000 ? 0 : 1;
  if (sysclk > maxSysclk) diagnostics.push({ severity: 'error', code: 'CLOCK_OVER_MAX', message: `SYSCLK ${formatHz(sysclk)} 超过 F0 最大 ${formatHz(maxSysclk)}` });
  if (pclk1 > maxApb1) diagnostics.push({ severity: 'error', code: 'CLOCK_APB1_OVER_MAX', message: `APB1 ${formatHz(pclk1)} 超过最大 ${formatHz(maxApb1)}` });
  if (pclk2 > maxApb2) diagnostics.push({ severity: 'error', code: 'CLOCK_APB2_OVER_MAX', message: `APB2 ${formatHz(pclk2)} 超过最大 ${formatHz(maxApb2)}` });
  if (adcHz > 14_000_000) diagnostics.push({ severity: 'error', code: 'CLOCK_ADC_OVER_MAX', message: `ADC ${formatHz(adcHz)} 超过 F0 最大 14 MHz` });
  if (sysclk !== target) diagnostics.push({ severity: 'warning', code: 'CLOCK_APPROXIMATED', message: `F0 PLL 无法精确达到 ${formatHz(target)}，使用 ${formatHz(sysclk)}` });
  return {
    solution: {
      source,
      inputHz: input,
      pll: { m: source === 'HSI' ? 2 : 1, n: multiplier, p: 1, q: 0 },
      vcoInHz: input,
      vcoOutHz: sysclk,
      sysclk,
      hclk,
      pclk1,
      pclk2,
      usbHz: overrides?.usbSource === 'hsi48' || Math.abs(sysclk - 48_000_000) < 1 ? 48_000_000 : null,
      usbSource: overrides?.usbSource ?? (Math.abs(sysclk - 48_000_000) < 1 ? 'pll' : undefined),
      adcHz,
      rtcHz,
      adcDiv,
      ahbDiv,
      apb1Div,
      apb2Div,
      flashLatency,
    },
    diagnostics,
  };
}

// PLL output is independent of the system mux: USB can still use PLLCLK
// while the CPU is running directly from HSI or HSE.
function solveF1Clock(
  spec: ClockSpec,
  target: number,
  hse: number,
  overrides?: ClockOverrides,
  deviceId = '',
  deviceMax?: number,
  mco?: string,
): { solution?: ClockSolution; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const specMax = Number(spec.nodes.find((node) => node.id === 'SYSCLK')?.max ?? 72_000_000);
  const maxSysclk = Math.min(specMax, deviceMax ?? specMax);
  const maxApb1 = Number(spec.nodes.find((node) => node.id === 'APB1')?.max ?? 36_000_000);
  const maxApb2 = Number(spec.nodes.find((node) => node.id === 'APB2')?.max ?? 72_000_000);
  const hsi = Number(spec.sources.find((source) => source.id === 'HSI')?.freq ?? 8_000_000);
  const source = overrides?.source ?? 'HSE';
  const profile = f1Profile(deviceId);
  const invalid = (message: string) => diagnostics.push({severity:'error', code:'CLOCK_F1_INVALID', message});
  const pll2 = profile.cl && overrides?.prediv1Source === 'PLL2' && source === 'HSE';
  const pre2 = overrides?.pll3Prediv2 ?? (profile.cl ? Math.max(1,Math.ceil(hse / 5e6)) : 1);
  const mul2 = overrides?.pll2Mul ?? 8;
  const ext = pll2 ? hse / pre2 * mul2 : hse;
  if ((pll2 || mco === 'pll2') && (!f1Aux.includes(mul2) || hse/pre2 < 3e6 || hse/pre2 > 5e6 || hse/pre2*mul2 < 40e6 || hse/pre2*mul2 > 74e6)) invalid('PLL2 输入须在 3–5 MHz，输出须在 40–74 MHz');
  const desired = Math.min(target, maxSysclk);
  let xtpre = overrides?.xtpre ?? 1;
  let multiplier = overrides?.n ?? profile.mul[0]!;
  if (!profile.pre.includes(xtpre) || !profile.mul.includes(multiplier) || source === 'HSI48') invalid('当前器件不支持所选 PLL 参数');
  const validInput = (hz: number) => hz >= profile.inputMin && hz <= profile.inputMax;
  if (overrides?.n === undefined) {
    let best = -1;
    for (const pre of source === 'HSI' ? [1] : overrides?.xtpre ? [xtpre] : profile.pre) {
      const input = source === 'HSI' ? hsi / 2 : ext / pre;
      if (!validInput(input)) continue;
      for (const mul of profile.mul) {
        const value = input * mul;
        if (value <= desired + 0.5 && value > best) {
          xtpre = pre; multiplier = mul; best = value;
        }
      }
    }
  }
  const input = source === 'HSI' ? hsi / 2 : ext / xtpre;
  const pllHz = input * multiplier;
  const sysclk = overrides?.sysSource === 'HSI' ? hsi : overrides?.sysSource === 'HSE' ? hse : pllHz;
  if (pllHz < profile.pllMin) invalid('PLL 输出低于器件下限');
  if (!validInput(input)) invalid('PLL 输入超出范围');
  if (pllHz > maxSysclk && pllHz !== sysclk) invalid('PLL 输出超过器件上限');
  const ahbDiv = Math.max(1, Math.trunc(overrides?.ahbDiv ?? 1));
  const hclk = sysclk / ahbDiv;
  const apb1Div = Math.max(
    1,
    Math.trunc(overrides?.apb1Div ?? (hclk > maxApb1 ? 2 : 1)),
  );
  const apb2Div = Math.max(1, Math.trunc(overrides?.apb2Div ?? 1));
  const pclk1 = hclk / apb1Div;
  const pclk2 = hclk / apb2Div;
  if (!f1Ahb.includes(ahbDiv) || !f1Apb.includes(apb1Div) || !f1Apb.includes(apb2Div)) invalid('不支持的总线分频');
  const adcDiv = overrides?.adcDiv ?? 6;
  const usbDiv = overrides?.usbDiv ?? (Math.abs(pllHz - 48_000_000) < 1 ? 1 : 1.5);
  const usbHz = Math.abs(pllHz / usbDiv - 48_000_000) < 1 ? 48_000_000 : null;
  const pll3Prediv2 = Math.max(1, Math.min(16, Math.trunc(pre2)));
  const allowedPll3Mul = f1Aux;
  const pll3Mul = allowedPll3Mul.includes(Number(overrides?.pll3Mul))
    ? Number(overrides?.pll3Mul)
    : 16;
  const pll3VcoHz = (hse / pll3Prediv2) * pll3Mul;
  const pll3I2sHz = pll3VcoHz * 2;
  const i2s2Source = overrides?.i2s2Source ?? 'sysclk';
  const i2s3Source = overrides?.i2s3Source ?? 'sysclk';
  const i2s2Hz = i2s2Source === 'pll3' ? pll3I2sHz : sysclk;
  const i2s3Hz = i2s3Source === 'pll3' ? pll3I2sHz : sysclk;
  if ((i2s2Source === 'pll3' || i2s3Source === 'pll3' || mco?.startsWith('pll3')) && (pll3VcoHz < 40e6 || pll3VcoHz > 74e6 || hse / pre2 < 3e6 || hse / pre2 > 5e6)) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_PLL3_VCO',
      message: `PLL3 输入须在 3–5 MHz，输出须在 40–74 MHz`,
    });
  }
  if (source !== 'HSE' && (i2s2Source === 'pll3' || i2s3Source === 'pll3')) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_PLL3_HSI',
      message: 'PLL3 只能由 HSE 作为输入，I2S 时钟源不能选择 PLL3',
    });
  }
  if (overrides?.pll3Mul !== undefined && !allowedPll3Mul.includes(Number(overrides.pll3Mul))) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_PLL3_MUL',
      message: 'PLL3 倍频只能是 8、9、10、11、12、13、14、16 或 20',
    });
  }
  const flashLatency = sysclk <= 24_000_000 ? 0 : sysclk <= 48_000_000 ? 1 : 2;
  if (sysclk > maxSysclk) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_OVER_MAX',
      message: `SYSCLK ${formatHz(sysclk)} 超过 F1 最大 ${formatHz(maxSysclk)}`,
    });
  }
  if (pclk1 > maxApb1) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_APB1_OVER_MAX',
      message: `APB1 ${formatHz(pclk1)} 超过最大 ${formatHz(maxApb1)}`,
    });
  }
  if (pclk2 > maxApb2) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_APB2_OVER_MAX',
      message: `APB2 ${formatHz(pclk2)} 超过最大 ${formatHz(maxApb2)}`,
    });
  }
  if (sysclk !== target && !overrides?.sysSource) {
    diagnostics.push({
      severity: 'warning',
      code: 'CLOCK_APPROXIMATED',
      message: `F1 PLL 无法精确达到 ${formatHz(target)}，使用 ${formatHz(sysclk)}`,
    });
  }
  if (usbHz === null && !deviceId) {
    diagnostics.push({
      severity: 'warning',
      code: 'CLOCK_USB_INEXACT',
      message: '当前 SYSCLK 无法得到精确 48 MHz USB 时钟',
    });
  }
  return {
    solution: {
      source,
      inputHz: input,
      pll: { m: 1, n: multiplier, p: 1, q: 0 },
      vcoInHz: input,
      vcoOutHz: pllHz,
      xtpre, adcDiv, usbDiv, adcHz: pclk2 / adcDiv,
      sysclk,
      hclk,
      pclk1,
      pclk2,
      usbHz,
      ahbDiv,
      apb1Div,
      apb2Div,
      flashLatency,
      pll3: { prediv2: pll3Prediv2, mul: pll3Mul, vcoHz: pll3VcoHz, i2sHz: pll3I2sHz },
      i2s2Source,
      i2s3Source,
      i2s2Hz,
      i2s3Hz,
    },
    diagnostics,
  };
}

interface ManualArgs {
  spec: ClockSpec;
  hse: number;
  hsi: number;
  overrides: ClockOverrides;
  maxSysclk: number;
  maxAhb: number;
  maxApb1: number;
  maxApb2: number;
  ahbDivs: number[];
  apb1Divs: number[];
  apb2Divs: number[];
}

function buildManual(args: ManualArgs): { solution: ClockSolution; diagnostics: Diagnostic[] } {
  const { overrides } = args;
  const source = overrides.source ?? 'HSE';
  const inputHz = source === 'HSI' ? args.hsi : args.hse;
  const m = overrides.m ?? 8;
  const n = overrides.n ?? 336;
  const p = overrides.p ?? 2;
  const q = overrides.q ?? 7;

  const vcoIn = inputHz / m;
  const vcoOut = vcoIn * n;
  const sysclk = overrides.sysSource === 'HSI' ? args.hsi : overrides.sysSource === 'HSE' ? args.hse : vcoOut / p;

  const diagnostics: Diagnostic[] = [];
  if (![m,n,p,q].every(Number.isInteger) || m<2 || m>63 || n<50 || n>432 || ![2,4,6,8].includes(p) || q<2 || q>15 ||
      !args.ahbDivs.includes(overrides.ahbDiv ?? 1) || !args.apb1Divs.includes(overrides.apb1Div ?? 1) || !args.apb2Divs.includes(overrides.apb2Div ?? 1)) {
    diagnostics.push({severity:'error',code:'CLOCK_F4_DIV',message:'PLL 或总线分频参数超出允许范围'});
  }
  if (vcoIn < 1_000_000 || vcoIn > 2_000_000) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_VCO_IN',
      message: `PLL 输入 ${formatHz(vcoIn)} 超出 1–2 MHz 范围`,
    });
  }
  if (vcoOut < 100_000_000 || vcoOut > 432_000_000) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_VCO_OUT',
      message: `VCO 输出 ${formatHz(vcoOut)} 超出 100–432 MHz 范围`,
    });
  }
  if (sysclk > args.maxSysclk) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_OVER_MAX',
      message: `SYSCLK ${formatHz(sysclk)} 超过上限 ${formatHz(args.maxSysclk)}`,
    });
  }

  const ahbDiv = overrides.ahbDiv ?? smallestDiv(args.ahbDivs, sysclk, args.maxAhb) ?? 1;
  const hclk = sysclk / ahbDiv;
  const apb1Div = overrides.apb1Div ?? smallestDiv(args.apb1Divs, hclk, args.maxApb1) ?? 1;
  const apb2Div = overrides.apb2Div ?? smallestDiv(args.apb2Divs, hclk, args.maxApb2) ?? 1;
  const pclk1 = hclk / apb1Div;
  const pclk2 = hclk / apb2Div;

  if (hclk > args.maxAhb) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_AHB_OVER',
      message: `HCLK ${formatHz(hclk)} 超过上限 ${formatHz(args.maxAhb)}`,
    });
  }
  if (pclk1 > args.maxApb1) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_APB1_OVER',
      message: `APB1 ${formatHz(pclk1)} 超过上限 ${formatHz(args.maxApb1)}`,
    });
  }
  if (pclk2 > args.maxApb2) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_APB2_OVER',
      message: `APB2 ${formatHz(pclk2)} 超过上限 ${formatHz(args.maxApb2)}`,
    });
  }

  const usbHz = Math.abs(vcoOut / q - 48_000_000) < 1 ? vcoOut / q : null;
  if (usbHz === null) {
    diagnostics.push({
      severity: 'warning',
      code: 'CLOCK_USB_INEXACT',
      message: `VCO/${q} = ${formatHz(vcoOut / q)}，无法得到精确 48 MHz USB 时钟`,
    });
  }

  return {
    solution: {
      source,
      inputHz,
      pll: { m, n, p, q },
      vcoInHz: vcoIn,
      vcoOutHz: vcoOut,
      sysclk,
      hclk,
      pclk1,
      pclk2,
      usbHz,
      ahbDiv,
      apb1Div,
      apb2Div,
      flashLatency: lookupFlashLatency(args.spec, hclk),
    },
    diagnostics,
  };
}

function smallestDiv(divs: number[], hz: number, maxHz: number): number | undefined {
  const sorted = [...divs].sort((a, b) => a - b);
  for (const d of sorted) {
    if (hz / d <= maxHz + 0.5) return d;
  }
  return undefined;
}

function lookupFlashLatency(spec: ClockSpec, hclk: number): number {
  const table = spec.flashLatencyTable ?? [];
  for (const row of [...table].sort((a, b) => a.maxHz - b.maxHz)) {
    if (hclk <= row.maxHz) return row.ws;
  }
  return table.length ? table[table.length - 1]!.ws : 5;
}

function compareScore(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function formatHz(hz: number): string {
  if (hz >= 1_000_000) return `${(hz / 1_000_000).toFixed(hz % 1_000_000 === 0 ? 0 : 3)} MHz`;
  if (hz >= 1_000) return `${(hz / 1_000).toFixed(0)} kHz`;
  return `${hz} Hz`;
}
