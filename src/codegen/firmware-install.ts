import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);

export interface FirmwareInstallInput {
  packageDir: string;
  root: string;
  firmware: { id: string; family: string; version: string };
  zipPath: string;
  layout: { driver: string; device: string };
  notify?: (progress: { phase: 'download' | 'extract' | 'install' | 'done'; percent?: number; message?: string }) => void;
}

async function findCmsisRoot(dir: string): Promise<string | undefined> {
  if (!existsSync(dir)) return undefined;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    if (existsSync(join(full, 'CMSIS')) || existsSync(join(full, 'Libraries', 'CMSIS'))) return full;
    const nested = await findCmsisRoot(full);
    if (nested) return nested;
  }
  return undefined;
}

export async function installFirmwareArchive(input: FirmwareInstallInput): Promise<{ ok: boolean; message: string; path?: string }> {
  const { packageDir, firmware, zipPath, layout } = input;
  const target = join(packageDir, firmware.id);
  const temp = join(packageDir, `.${firmware.id}-import`);
  const extractDir = join(temp, 'extract');
  const notify = input.notify ?? (() => undefined);
  try {
    await mkdir(temp, { recursive: true });
    notify({ phase: 'extract', percent: 25, message: '解压固件包…' });
    await rm(extractDir, { recursive: true, force: true });
    await mkdir(extractDir, { recursive: true });
    const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath ${quote(zipPath)} -DestinationPath ${quote(extractDir)} -Force`,
    ], { windowsHide: true });
    const repo = await findCmsisRoot(extractDir);
    if (!repo) return { ok: false, message: '固件包中未找到 CMSIS 目录' };
    const cmsis = existsSync(join(repo, 'CMSIS')) ? join(repo, 'CMSIS') : join(repo, 'Libraries', 'CMSIS');
    const driver = existsSync(join(repo, layout.driver))
      ? join(repo, layout.driver)
      : join(repo, 'Libraries', layout.driver);
    if (!existsSync(join(cmsis, 'Include')) || !existsSync(join(cmsis, 'Device', 'ST', layout.device)) || !existsSync(driver)) {
      return { ok: false, message: `固件包结构不匹配：需要 ${layout.driver} 与 ${layout.device}` };
    }
    notify({ phase: 'install', percent: 80, message: '整理 SPL SDK 目录…' });
    await rm(target, { recursive: true, force: true });
    await mkdir(join(target, 'Libraries/CMSIS/Include'), { recursive: true });
    await mkdir(join(target, 'Libraries/CMSIS/Device/ST', layout.device), { recursive: true });
    await mkdir(join(target, 'Libraries', layout.driver), { recursive: true });
    await cp(join(cmsis, 'Include'), join(target, 'Libraries/CMSIS/Include'), { recursive: true });
    await cp(join(cmsis, 'Device', 'ST', layout.device), join(target, 'Libraries/CMSIS/Device/ST', layout.device), { recursive: true });
    await cp(driver, join(target, 'Libraries', layout.driver), { recursive: true });
    await writeFile(join(input.root, `.mgcode-sdk-${firmware.family}`), target, 'utf8');
    await rm(temp, { recursive: true, force: true });
    notify({ phase: 'done', percent: 100, message: '安装完成' });
    return { ok: true, message: `已安装 STM32${firmware.family} SPL 到 ${target}`, path: target };
  } catch (error) {
    await rm(temp, { recursive: true, force: true }).catch(() => undefined);
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
