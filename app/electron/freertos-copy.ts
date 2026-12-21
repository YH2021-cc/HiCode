import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface FreeRtosCopyOptions {
  compiler: 'mdk' | 'gcc';
  family: 'F0' | 'F1' | 'F4';
  /** 当前芯片内核对应的 FreeRTOS 端口目录，如 ARM_CM3 / ARM_CM4F / ARM_CM0 */
  port: string;
  cmsisV2: boolean;
  heap: string;
}

// Both distributions contain the native kernel. Only the CMSIS build needs the adapter.
export function freeRtosSource(root: string, version: string, cmsisV2: boolean) {
  if (!/^\d{6}-\d{2}$/.test(version)) throw new Error('FreeRTOS 版本格式不正确');
  const native = path.join(root, `freertos-${version}-standard`);
  return !cmsisV2 && existsSync(path.join(native, 'include', 'FreeRTOS.h'))
    ? native : path.join(root, `freertos-${version}-cmsis-v2`);
}

const CORE_FILES = ['tasks.c', 'queue.c', 'list.c', 'timers.c', 'event_groups.c', 'stream_buffer.c'];

function portDir(options: FreeRtosCopyOptions): string {
  const toolchain = options.compiler === 'mdk' ? 'RVDS' : 'GCC';
  const port = /^ARM_CM[0-9]+F?$/.test(options.port) ? options.port : 'ARM_CM3';
  return `portable/${toolchain}/${port}`;
}

async function listFiles(root: string, prefix = ''): Promise<string[]> {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...await listFiles(path.join(root, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

/**
 * 只列出/复制当前工程真正需要的 FreeRTOS 文件：
 * 核心 .c、include 头文件、当前编译器端口、MemMang 堆实现、可选的 CMSIS-RTOS2。
 * 不会把 GCC/RVDS/IAR 等所有端口和 examples 一起复制进工程。
 */
export async function listFreeRtosFiles(source: string, options: FreeRtosCopyOptions): Promise<string[]> {
  if (!existsSync(source)) return [];
  const files = CORE_FILES.filter((name) => existsSync(path.join(source, name)));
  files.push(...await listFiles(path.join(source, 'include'), 'include'));
  files.push(...await listFiles(path.join(source, portDir(options)), portDir(options)));
  const heap = /^heap_\d+$/.test(options.heap) ? options.heap : 'heap_4';
  if (existsSync(path.join(source, 'portable', 'MemMang', `${heap}.c`))) {
    files.push(`portable/MemMang/${heap}.c`);
  }
  if (options.cmsisV2 && options.family !== 'F0') {
    files.push(...await listFiles(path.join(source, 'CMSIS_RTOS_V2'), 'CMSIS_RTOS_V2'));
  }
  if (existsSync(path.join(source, 'LICENSE.md'))) files.push('LICENSE.md');
  return [...new Set(files)].sort((a, b) => a.localeCompare(b));
}

export async function copyFreeRtosMiddleware(
  source: string,
  outDir: string,
  options: FreeRtosCopyOptions,
): Promise<boolean> {
  if (!existsSync(source)) return false;
  const target = path.join(outDir, 'Middlewares', 'FreeRTOS');
  await rm(target, { recursive: true, force: true });
  for (const rel of await listFreeRtosFiles(source, options)) {
    const to = path.join(target, rel);
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(path.join(source, rel), to);
  }
  return true;
}
