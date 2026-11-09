import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

export interface BuildResult {
  ok: boolean;
  configureLog: string;
  buildLog: string;
  artifact?: string;
}

const NINJA_CANDIDATES = [
  process.env.NINJA,
  'C:/ST/STM32CubeCLT_1.18.0/Ninja/bin/ninja.exe',
  'C:/Program Files/CMake/bin/ninja.exe',
].filter((p): p is string => Boolean(p));

export function findNinja(): string | undefined {
  for (const p of NINJA_CANDIDATES) {
    if (p === 'ninja' || existsSync(p)) return p;
  }
  return undefined;
}

export async function buildProject(projectDir: string, outDir: string): Promise<BuildResult> {
  const buildDir = join(outDir, 'build');
  const toolchain = join(outDir, 'cmake', 'arm-none-eabi.cmake');
  if (!existsSync(toolchain)) {
    return {
      ok: false,
      configureLog: `缺少工具链文件: ${toolchain}`,
      buildLog: '',
    };
  }

  const ninja = findNinja();
  const configureArgs = ['-S', outDir, '-B', buildDir, `-DCMAKE_TOOLCHAIN_FILE=${toolchain}`];
  if (ninja) {
    configureArgs.push('-G', 'Ninja', `-DCMAKE_MAKE_PROGRAM=${ninja.replaceAll('\\', '/')}`);
  }

  const configure = await run('cmake', configureArgs, projectDir);
  if (configure.code !== 0) {
    return { ok: false, configureLog: configure.output, buildLog: '' };
  }

  const build = await run('cmake', ['--build', buildDir], projectDir);
  return {
    ok: build.code === 0,
    configureLog: configure.output,
    buildLog: build.output,
    artifact: build.code === 0 ? buildDir : undefined,
  };
}

function run(command: string, args: string[], cwd: string): Promise<{ code: number; output: string }> {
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
