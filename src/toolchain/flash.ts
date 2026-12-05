import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

export type FlashRunner = 'auto' | 'stlink' | 'openocd';

export interface FlashTooling {
  programmerCli?: string;
  openocd?: string;
  openocdScripts?: string;
}

const PROGRAMMER_CANDIDATES = [
  process.env.STM32_PROGRAMMER_CLI,
  'C:/ST/STM32CubeCLT_1.18.0/STM32CubeProgrammer/bin/STM32_Programmer_CLI.exe',
  'C:/Program Files/STMicroelectronics/STM32Cube/STM32CubeProgrammer/bin/STM32_Programmer_CLI.exe',
].filter((p): p is string => Boolean(p));

const OPENOCD_CANDIDATES = [
  process.env.OPENOCD,
  'D:/EmbeddedTool/openocd/bin/openocd.exe',
  'C:/OpenOCD/bin/openocd.exe',
].filter((p): p is string => Boolean(p));

export function detectTooling(): FlashTooling {
  const tooling: FlashTooling = {};

  for (const candidate of PROGRAMMER_CANDIDATES) {
    if (candidate === 'STM32_Programmer_CLI' || existsSync(candidate)) {
      tooling.programmerCli = candidate;
      break;
    }
  }

  for (const candidate of OPENOCD_CANDIDATES) {
    if (candidate === 'openocd' || existsSync(candidate)) {
      tooling.openocd = candidate;
      const root = join(candidate, '..', '..');
      for (const scripts of [join(root, 'openocd', 'scripts'), join(root, 'share', 'openocd', 'scripts')]) {
        if (existsSync(scripts)) {
          tooling.openocdScripts = scripts;
          break;
        }
      }
      break;
    }
  }

  return tooling;
}

export interface ProbeResult {
  ok: boolean;
  output: string;
  runner?: 'stlink' | 'openocd';
}

/** 只探测，不烧录 */
export async function probe(): Promise<ProbeResult[]> {
  const tooling = detectTooling();
  const results: ProbeResult[] = [];

  if (tooling.programmerCli) {
    const run = await exec(tooling.programmerCli, ['-l']);
    const ok = !/No ST-Link detected/i.test(run.output) && /ST-Link|Voltage/i.test(run.output);
    results.push({ ok, output: run.output, runner: 'stlink' });
  }

  if (tooling.openocd) {
    const args = [
      ...(tooling.openocdScripts ? ['-s', tooling.openocdScripts] : []),
      '-f',
      'interface/stlink.cfg',
      '-c',
      'transport select swd',
      '-c',
      'init',
      '-c',
      'shutdown',
    ];
    const run = await exec(tooling.openocd, args);
    const ok =
      run.code === 0 && !/open failed|No ST-LINK|Error:/i.test(run.output) && /stlink|swd/i.test(run.output);
    results.push({ ok, output: run.output, runner: 'openocd' });
  }

  return results;
}

export interface FlashOptions {
  artifact: string;
  runner?: FlashRunner;
  family?: 'f4' | 'f1' | 'f0';
  connectUnderReset?: boolean;
  address?: string;
}

export interface FlashResult {
  ok: boolean;
  runner: 'stlink' | 'openocd';
  command: string;
  output: string;
}

export async function flash(opts: FlashOptions): Promise<FlashResult> {
  const tooling = detectTooling();
  const runner = opts.runner ?? 'auto';

  const preferStlink = runner === 'stlink' || (runner === 'auto' && tooling.programmerCli);
  if (preferStlink && tooling.programmerCli) {
    const args = ['-c', `port=SWD${opts.connectUnderReset ? ' mode=UR' : ''}`];
    if (opts.address) args.push('-w', opts.artifact, opts.address);
    else args.push('-w', opts.artifact);
    args.push('-v', '-rst');

    const run = await exec(tooling.programmerCli, args);
    const ok = run.code === 0 && !/Error|No ST-Link detected/i.test(run.output);
    return { ok, runner: 'stlink', command: [tooling.programmerCli, ...args].join(' '), output: run.output };
  }

  if (tooling.openocd) {
    const target = opts.family === 'f1' ? 'target/stm32f1x.cfg' : opts.family === 'f0' ? 'target/stm32f0x.cfg' : 'target/stm32f4x.cfg';
    const args = [
      ...(tooling.openocdScripts ? ['-s', tooling.openocdScripts] : []),
      '-f',
      'interface/stlink.cfg',
      '-f',
      target,
      '-c',
      `program ${opts.artifact} verify reset exit`,
    ];
    const run = await exec(tooling.openocd, args);
    const ok = run.code === 0 && !/Error|unable to open/i.test(run.output);
    return { ok, runner: 'openocd', command: [tooling.openocd, ...args].join(' '), output: run.output };
  }

  throw new Error(
    '未找到烧录工具：请安装 STM32CubeProgrammer（STM32_Programmer_CLI）或 OpenOCD，并确保在 PATH 中',
  );
}

export function exec(
  command: string,
  args: string[],
  cwd?: string,
): Promise<{ code: number; output: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { cwd, windowsHide: true });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.on('error', (error) => resolvePromise({ code: 1, output: `${output}\n${String(error)}` }));
    child.on('close', (code) => resolvePromise({ code: code ?? 1, output }));
  });
}
