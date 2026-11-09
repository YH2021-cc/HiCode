#!/usr/bin/env node
import { Command } from 'commander';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { ResolveError, resolveProjectFile } from './core/resolve.js';
import { SchemaError } from './core/json.js';
import { renderProject } from './codegen/generate.js';
import { planSdkFiles } from './codegen/sdk.js';
import { writeFiles } from './codegen/writer.js';
import { buildProject, findNinja } from './toolchain/build.js';
import { readCmsisPdsc, toPackDraft } from './vendor/cmsis-pack.js';
import { writeVendorPack } from './vendor/import.js';
import { readSvd } from './vendor/svd.js';
import { readPinMux } from './vendor/pinmux.js';
import { auditVendorPack } from './vendor/baseline.js';
import { detectTooling, flash, probe, type FlashRunner } from './toolchain/flash.js';
import { formatHz } from './solver/clock.js';
import type { Diagnostic, ProjectFile, ResolvedProject } from './core/types.js';

const VERSION = '1.0.0';

const program = new Command();
program
  .name('mgcode')
  .description('多品牌 MCU 标准外设库图形化配置与代码生成工具（S0 技术验证版）')
  .version(VERSION);

program
  .command('validate')
  .description('校验工程：Schema、器件数据、引脚、时钟、外设参数')
  .requiredOption('-p, --project <file>', '工程文件 .mgproj')
  .option('--packs <dir>', '器件包根目录')
  .option('--json', '以 JSON 输出诊断')
  .action(async (opts: { project: string; packs?: string; json?: boolean }) => {
    try {
      const r = await load(opts.project, opts.packs);
      if (opts.json) {
        console.log(JSON.stringify({ project: r.file.name, diagnostics: r.diagnostics }, null, 2));
      } else {
        console.log(`工程 ${r.file.name} · ${r.device.id} · ${r.pkg.name}`);
        const errors = printDiagnostics(r.diagnostics);
        console.log(errors === 0 ? '✓ 校验通过' : `✖ ${errors} 个错误`);
      }
      process.exitCode = r.diagnostics.some((d) => d.severity === 'error') ? 1 : 0;
    } catch (error) {
      fail(error);
    }
  });

program
  .command('clock')
  .description('输出时钟求解结果')
  .requiredOption('-p, --project <file>', '工程文件')
  .option('--packs <dir>', '器件包根目录')
  .action(async (opts: { project: string; packs?: string }) => {
    try {
      const r = await load(opts.project, opts.packs);
      printClock(r);
    } catch (error) {
      fail(error);
    }
  });

program
  .command('pin')
  .description('输出引脚分配表')
  .requiredOption('-p, --project <file>', '工程文件')
  .option('--packs <dir>', '器件包根目录')
  .action(async (opts: { project: string; packs?: string }) => {
    try {
      const r = await load(opts.project, opts.packs);
      printPins(r);
    } catch (error) {
      fail(error);
    }
  });

program
  .command('import-cmsis-pack')
  .description('从 CMSIS-Pack .pdsc 导入器件包（第一阶段：器件目录）')
  .requiredOption('--pdsc <file>', 'CMSIS-Pack .pdsc 文件')
  .requiredOption('--pack-id <id>', '目标包 ID，例如 gd.gd32f1')
  .requiredOption('--out <dir>', '输出器件包目录')
  .option('--name <name>', '包显示名称')
  .option('--sdk-adapter <id>', '厂商 SDK 适配器 ID', 'generic')
  .option('--svd <file>', 'CMSIS-SVD 文件（外设/中断）')
  .option('--pinmux <file>', '厂商引脚复用 JSON')
  .action(async (opts: { pdsc: string; packId: string; out: string; name?: string; sdkAdapter: string; svd?: string; pinmux?: string }) => {
    try {
      const imported = await readCmsisPdsc(opts.pdsc);
      const peripherals = opts.svd ? await readSvd(opts.svd) : undefined;
      const pinmux = opts.pinmux ? await readPinMux(opts.pinmux) : undefined;
      if (imported.length === 0) throw new Error('未在 .pdsc 中找到 <device>');
      const draft = toPackDraft(imported, {
        packId: opts.packId,
        displayName: opts.name,
        sdkAdapter: opts.sdkAdapter,
        peripherals,
        pinmux,
      });
      await writeVendorPack(draft, resolve(opts.out));
      console.log(`✓ 导入 ${draft.devices.length} 个器件 → ${resolve(opts.out)}`);
      for (const warning of draft.warnings) console.warn(`  ! ${warning}`);
    } catch (error) {
      fail(error);
    }
  });

program
  .command('vendor-audit')
  .description('验收任意厂商器件包：器件、引脚、时钟、SDK adapter、模板')
  .requiredOption('--pack <dir>', '器件包目录')
  .option('--json', 'JSON 输出')
  .action(async (opts: { pack: string; json?: boolean }) => {
    try {
      const report = await auditVendorPack(resolve(opts.pack));
      if (opts.json) console.log(JSON.stringify(report, null, 2));
      else {
        console.log(`厂商包 ${report.packId} (${report.vendor})`);
        console.log(`  器件 ${report.devices} · 封装 ${report.packages} · 引脚 ${report.pins}`);
        console.log(`  时钟 ${report.withClock} · SDK adapter ${report.withSdkAdapter} · 模板 ${report.templates}`);
        for (const warning of report.warnings) console.log(`  ! ${warning}`);
      }
    } catch (error) {
      fail(error);
    }
  });

program
  .command('gen')
  .description('生成代码与工程文件')
  .requiredOption('-p, --project <file>', '工程文件')
  .option('--packs <dir>', '器件包根目录')
  .option('-o, --out <dir>', '输出目录（相对工程文件）')
  .option('--check', '只比对不写盘；有差异返回退出码 2')
  .action(async (opts: { project: string; packs?: string; out?: string; check?: boolean }) => {
    try {
      const r = await load(opts.project, opts.packs);
      const errors = r.diagnostics.filter((d) => d.severity === 'error');
      if (errors.length > 0) {
        printDiagnostics(r.diagnostics);
        console.error('✖ 存在错误，已中止生成');
        process.exitCode = 1;
        return;
      }
      if (r.diagnostics.length > 0) printDiagnostics(r.diagnostics);

      const files = renderProject(r);
      const projectDir = dirname(resolve(opts.project));
      const outDir = resolve(projectDir, opts.out ?? r.file.codegen?.outputDir ?? 'generated');
      const vendor = await planSdkFiles(r);
      const result = await writeFiles(outDir, files, {
        check: opts.check,
        generatorVersion: VERSION,
        deviceId: r.device.id,
        vendor,
      });

      const appStatuses = result.statuses.filter((s) => s.kind !== 'vendor');
      const vendorStatuses = result.statuses.filter((s) => s.kind === 'vendor');
      const vendorChanged = vendorStatuses.filter((s) => s.status !== 'unchanged');

      for (const s of appStatuses) {
        console.log(`  ${statusIcon(s.status)} ${s.status.padEnd(9)} ${s.path}`);
      }
      if (vendorStatuses.length > 0) {
        console.log(`  厂商依赖 ${vendorStatuses.length} 个（新增/更新 ${vendorChanged.length} 个）`);
      }

      if (opts.check) {
        const changed = result.statuses.filter((s) => s.status !== 'unchanged' && s.status !== 'skipped');
        if (changed.length > 0) {
          console.error(`✖ 生成结果与磁盘不一致：${changed.length} 个文件`);
          process.exitCode = 2;
        } else {
          console.log('✓ 生成结果与磁盘一致');
        }
      } else {
        const written = result.statuses.filter((s) => s.status !== 'unchanged' && s.status !== 'skipped');
        console.log(
          `✓ 输出目录 ${outDir}（写入/更新 ${written.length} 个文件，其中厂商依赖 ${vendor.length} 个）`,
        );
      }
    } catch (error) {
      fail(error);
    }
  });

program
  .command('build')
  .description('用 CMake + arm-none-eabi-gcc 编译已生成的工程')
  .requiredOption('-p, --project <file>', '工程文件')
  .option('-o, --out <dir>', '生成目录（相对工程文件）')
  .option('--packs <dir>', '器件包根目录')
  .action(async (opts: { project: string; out?: string; packs?: string }) => {
    try {
      const r = await load(opts.project, opts.packs);
      const projectDir = dirname(resolve(opts.project));
      const outDir = resolve(projectDir, opts.out ?? r.file.codegen?.outputDir ?? 'generated');

      if (!findNinja()) {
        console.log('ℹ 未找到 Ninja，尝试使用 CMake 默认生成器');
      }

      const result = await buildProject(projectDir, outDir);
      if (!result.ok) {
        console.error(result.configureLog);
        console.error(result.buildLog);
        console.error('✖ 编译失败');
        process.exitCode = 3;
        return;
      }
      const tail = result.buildLog.trim().split('\n').slice(-8).join('\n');
      console.log(tail);
      console.log(`✓ 编译通过：${result.artifact}`);
    } catch (error) {
      fail(error);
    }
  });

program
  .command('flash')
  .description('烧录到真实板卡（STM32CubeProgrammer / OpenOCD）')
  .requiredOption('-p, --project <file>', '工程文件')
  .option('--probe', '只检测烧录器与板卡，不执行烧录')
  .option('--runner <runner>', 'auto | stlink | openocd', 'auto')
  .option('--artifact <file>', '指定 ELF/HEX/BIN 文件')
  .option('--build', '烧录前先执行 build')
  .option('--under-reset', '连接时使用 under-reset（板子复位状态下连接）')
  .option('--addr <address>', 'BIN 文件的烧录地址，如 0x08000000')
  .action(
    async (opts: {
      project: string;
      probe?: boolean;
      runner?: FlashRunner;
      artifact?: string;
      build?: boolean;
      underReset?: boolean;
      addr?: string;
    }) => {
      try {
        const tooling = detectTooling();
        if (!tooling.programmerCli && !tooling.openocd) {
          console.error('✖ 未找到烧录工具：STM32_Programmer_CLI 或 OpenOCD');
          process.exitCode = 1;
          return;
        }
        console.log(`烧录工具  STM32_Programmer_CLI: ${tooling.programmerCli ?? '未找到'}`);
        console.log(`          OpenOCD: ${tooling.openocd ?? '未找到'}`);

        if (opts.probe) {
          const results = await probe();
          let ok = false;
          for (const result of results) {
            console.log(`\n[${result.runner}] ${result.ok ? '✓ 检测到烧录器' : '✖ 未检测到烧录器'}`);
            console.log(tail(result.output, 8));
            ok ||= result.ok;
          }
          process.exitCode = ok ? 0 : 1;
          return;
        }

        const r = await load(opts.project);
        const projectDir = dirname(resolve(opts.project));
        const outDir = resolve(projectDir, r.file.codegen?.outputDir ?? 'generated');

        if (opts.build) {
          const built = await buildProject(projectDir, outDir);
          if (!built.ok) {
            console.error(built.configureLog);
            console.error(built.buildLog);
            console.error('✖ 编译失败，已中止烧录');
            process.exitCode = 3;
            return;
          }
          console.log('✓ 编译完成');
        }

        const artifact = resolve(
          opts.artifact ?? join(outDir, 'build', `${r.file.name}.elf`),
        );
        if (!existsSync(artifact)) {
          console.error(`✖ 找不到固件: ${artifact}`);
          console.error('  请先运行 mgcode build，或使用 --build');
          process.exitCode = 4;
          return;
        }

        const family = r.device.family.toLowerCase().includes('f1') ? 'f1' : 'f4';
        console.log(`固件      ${artifact}`);
        const result = await flash({
          artifact,
          runner: opts.runner ?? 'auto',
          family,
          connectUnderReset: opts.underReset,
          address: opts.addr,
        });
        console.log(`命令      ${result.command}`);
        console.log(tail(result.output, 14));
        if (!result.ok) {
          console.error('✖ 烧录失败');
          process.exitCode = 5;
          return;
        }
        console.log('✓ 烧录完成，板卡已复位运行');
      } catch (error) {
        fail(error);
      }
    },
  );

program
  .command('new')
  .description('创建最小工程文件')
  .requiredOption('-n, --name <name>', '工程名')
  .requiredOption('-d, --device <id>', '器件 ID，如 st.stm32f4/STM32F407VGT6')
  .requiredOption('-k, --package <name>', '封装名，如 LQFP100')
  .requiredOption('-p, --pack <id>', '器件包 ID，如 st.stm32f4')
  .option('-o, --out <file>', '输出文件路径')
  .option('--sdk <path>', '标准库路径')
  .action(async (opts: { name: string; device: string; package: string; pack: string; out?: string; sdk?: string }) => {
    const out = resolve(opts.out ?? join(process.cwd(), `${opts.name}.mgproj`));
    const project: ProjectFile = {
      schema: 'mgcode.project/v1',
      name: opts.name,
      device: { id: opts.device, package: opts.package, pack: `${opts.pack}@0.1.0` },
      sdk: { adapter: 'st-spl-f4', path: opts.sdk ?? '${MGCODE_SDK_F4}' },
      toolchain: { id: 'cmake-gcc' },
      clocks: { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 168_000_000 } },
      pins: {},
      peripherals: {},
      codegen: { outputDir: 'generated', generateProject: true },
    };
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, `${JSON.stringify(project, null, 2)}\n`, 'utf8');
    console.log(`✓ 已创建 ${out}`);
  });

program
  .command('info')
  .description('输出工程摘要')
  .requiredOption('-p, --project <file>', '工程文件')
  .option('--packs <dir>', '器件包根目录')
  .action(async (opts: { project: string; packs?: string }) => {
    try {
      const r = await load(opts.project, opts.packs);
      console.log(`工程      ${r.file.name}`);
      console.log(`器件      ${r.device.id}（${r.pkg.name}）`);
      console.log(`标准库    ${r.file.sdk.adapter} @ ${r.file.sdk.version ?? '?'}`);
      console.log(`SYSCLK    ${formatHz(r.clock.sysclk)} / HCLK ${formatHz(r.clock.hclk)}`);
      console.log(`引脚      ${r.pins.length} 个已分配`);
      console.log(`外设      ${r.uarts.length} 个串口`);
      if (r.diagnostics.length > 0) printDiagnostics(r.diagnostics);
    } catch (error) {
      fail(error);
    }
  });

program.parseAsync(process.argv).catch((error: unknown) => fail(error));

async function load(projectPath: string, packsRoot?: string): Promise<ResolvedProject> {
  return resolveProjectFile(resolve(projectPath), packsRoot ? { packsRoot: resolve(packsRoot) } : {});
}

function printClock(r: ResolvedProject): void {
  const c = r.clock;
  console.log(`时钟源    ${c.source} ${formatHz(c.inputHz)}`);
  console.log(`PLL       M=${c.pll.m} N=${c.pll.n} P=${c.pll.p} Q=${c.pll.q}（VCO ${formatHz(c.vcoOutHz)}）`);
  console.log(`SYSCLK    ${formatHz(c.sysclk)}`);
  console.log(`HCLK      ${formatHz(c.hclk)}  (AHB /${c.ahbDiv})`);
  console.log(`PCLK1     ${formatHz(c.pclk1)}  (APB1 /${c.apb1Div})`);
  console.log(`PCLK2     ${formatHz(c.pclk2)}  (APB2 /${c.apb2Div})`);
  console.log(`USB       ${c.usbHz ? formatHz(c.usbHz) : '不可用'}`);
  console.log(`Flash     ${c.flashLatency} WS`);
}

function printPins(r: ResolvedProject): void {
  console.log('引脚    信号                 模式      复用   标签');
  console.log('------  -------------------  --------  -----  --------');
  for (const p of r.pins) {
    console.log(
      `${p.name.padEnd(6)}  ${p.signal.padEnd(19)}  ${p.mode.padEnd(8)}  ${(p.af ?? '-').padEnd(5)}  ${p.label ?? ''}`,
    );
  }
}

function statusIcon(status: string): string {  if (status === 'added') return '+';
  if (status === 'modified') return '~';
  if (status === 'merged') return '*';
  if (status === 'conflict') return '!';
  if (status === 'skipped') return '-';
  return '=';
}

function tail(text: string, lines: number): string {
  return text.trim().split('\n').slice(-lines).join('\n');
}

function printDiagnostics(diags: Diagnostic[]): number {
  let errors = 0;
  for (const d of diags) {
    const icon = d.severity === 'error' ? '✖' : d.severity === 'warning' ? '⚠' : 'ℹ';
    console.log(`  ${icon} [${d.code}] ${d.message}`);
    if (d.severity === 'error') errors += 1;
  }
  return errors;
}

function fail(error: unknown): void {
  if (error instanceof SchemaError) {
    console.error(`✖ ${error.message}`);
    for (const detail of error.details) console.error(`    ${detail}`);
  } else if (error instanceof ResolveError) {
    console.error(`✖ ${error.message}`);
    if (error.diagnostics.length > 0) printDiagnostics(error.diagnostics);
  } else if (error instanceof Error) {
    console.error(`✖ ${error.message}`);
  } else {
    console.error(`✖ ${String(error)}`);
  }
  process.exitCode = 1;
}
