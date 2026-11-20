import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { GeneratedFile, Ownership } from './generate.js';

export interface ManifestEntry {
  owner: Ownership;
  hash: string;
}

export interface Manifest {
  generator: string;
  device?: string;
  files: Record<string, ManifestEntry>;
}

export type FileStatusKind =
  | 'added'
  | 'modified'
  | 'unchanged'
  | 'merged'
  | 'conflict'
  | 'skipped';

export interface FileStatus {
  path: string;
  status: FileStatusKind;
  diffLines?: number;
  kind?: 'app' | 'vendor';
}

export interface WriteResult {
  statuses: FileStatus[];
  manifestPath: string;
}

export interface WriteOptions {
  check?: boolean;
  generatorVersion?: string;
  deviceId?: string;
  /** SDK copy 模式：需要复制进工程内的厂商文件 */
  vendor?: Array<{ path: string; from: string; content?: string }>;
  keepUser?: boolean;
  backupAll?: boolean;
  deleteUnused?: boolean;
}

const MGCODE_REGION = /\/\* mgcode:user:begin ([\w.\- ]+) \*\/([\s\S]*?)\/\* mgcode:user:end \1 \*\//g;
const CUBE_REGION = /\/\* USER CODE BEGIN ([\w.\- ]+) \*\/([\s\S]*?)\/\* USER CODE END \1 \*\//g;

export function extractUserRegions(text: string): Map<string, string> {
  const regions = new Map<string, string>();
  for (const regex of [MGCODE_REGION, CUBE_REGION]) {
    for (const match of text.matchAll(regex)) {
      regions.set(match[1]!, match[2] ?? '');
    }
  }
  return regions;
}

/** 把旧文件中的用户区间回填到新生成内容中（S0 版受管文件合并） */
export function mergeUserRegions(next: string, previous: string): string {
  let output = next;
  for (const regex of [MGCODE_REGION, CUBE_REGION]) {
    const regions = new Map<string, string>();
    for (const match of previous.matchAll(regex)) regions.set(match[1]!, match[2] ?? '');
    if (regions.size === 0) continue;
    output = output.replace(regex, (whole, id: string) => {
      const body = regions.get(id);
      if (body === undefined) return whole;
      const marker = whole.match(/^(\/\* (?:USER CODE BEGIN|mgcode:user:begin) ([\w.\- ]+) \*\/)([\s\S]*?)(\/\* (?:USER CODE END|mgcode:user:end) \2 \*\/)$/);
      return marker ? `${marker[1]}${body}${marker[4]}` : whole;
    });
  }
  return output;
}


function stripGeneratedInterrupts(text: string): string {
  let out = text.replace(/(?:MG_WEAK\s+)?void\s+MG_EXTI_Line\d+_Callback\s*\(void\)\s*;\s*\n/g, '');
  const pattern = /(?:MG_WEAK\s+)?void\s+([A-Za-z_]\w*)\s*\([^)]*\)\s*\{/g;
  let result = '';
  let cursor = 0;
  for (;;) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(out);
    if (!match) { result += out.slice(cursor); break; }
    const name = match[1]!;
    const shouldRemove = /^MG_EXTI_Line\d+_Callback$/.test(name);
    if (!shouldRemove) { result += out.slice(cursor, match.index + match[0].length); cursor = match.index + match[0].length; continue; }
    const braceStart = match.index + match[0].length - 1;
    let depth = 0;
    let end = braceStart;
    for (; end < out.length; end += 1) {
      if (out[end] === '{') depth += 1;
      else if (out[end] === '}') { depth -= 1; if (depth === 0) break; }
    }
    result += out.slice(cursor, match.index);
    cursor = Math.min(out.length, end + 1);
  }
  return result;
}

function categoryOf(line: string): string {
  const t = line.trim();
  if (!t || t.startsWith('/*') || t.startsWith('//') || t.startsWith('#')) return 'neutral';
  if (/^(?:if|else|while|for|switch|case|default|return|break|continue)\b/.test(t)) return 'neutral';
  if (/^[0-9,.)]/.test(t)) return 'neutral';
  if (/^(?:[A-Za-z_][\w ]*\s+)?(?:GPIO|DMA|USART|TIM|ADC|DAC|SPI|I2C|CAN|SDIO|RTC|FSMC|WDG|CRC|NVIC)_[A-Za-z0-9_]*InitTypeDef\b/.test(t)) return 'decl';
  if (/^(?:DMA_|dma\.)/.test(t) || /^(?:USART|SPI|I2C|TIM|ADC|DAC|SDIO|CAN)_DMACmd\b/.test(t)) return 'dma';
  if (/^(?:NVIC_|nvic\.|SCB->)/.test(t)) return 'nvic';
  if (/^(?:RCC_|FLASH_|SystemCoreClock)/.test(t)) return 'clock';
  if (/^(?:GPIO_|gpio\.)/.test(t)) return 'gpio';
  return 'peripheral';
}

// Normalize generated C to 4-space block indentation and add one blank line
// between clock / GPIO / peripheral / NVIC / DMA groups in init functions.
export function formatGeneratedC(input: string): string {
  const raw = input.replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const normalized: string[] = [];
  let depth = 0;
  for (const original of lines) {
    const trimmed = original.trim();
    if (!trimmed) { normalized.push(''); continue; }
    if (trimmed.startsWith('#')) { normalized.push(trimmed); continue; }
    const close = trimmed.startsWith('}');
    if (close) depth = Math.max(0, depth - 1);
    normalized.push('    '.repeat(depth) + trimmed);
    const withoutStrings = trimmed.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\*.*?\*\//g, '');
    const opens = (withoutStrings.match(/\{/g) ?? []).length;
    const closes = (withoutStrings.match(/\}/g) ?? []).length;
    depth = Math.max(0, depth + opens - closes + (close ? 1 : 0));
  }

  const output: string[] = [];
  let target = false;
  let braceDepth = 0;
  let lastCategory = '';
  let pendingBlank = false;
  for (const line of normalized) {
    const trimmed = line.trim();
    if (!target && /^void\s+MG_[A-Za-z0-9_]*_Init\s*\([^;]*\)\s*$/.test(trimmed)) {
      target = true;
      output.push(line);
      continue;
    }
    if (!target) { output.push(line); continue; }
    if (trimmed === '{') {
      braceDepth = 1;
      output.push(line);
      lastCategory = '';
      continue;
    }
    if (!trimmed) continue;
    if (trimmed.startsWith('}')) {
      output.push(line);
      braceDepth = Math.max(0, braceDepth - 1);
      if (braceDepth === 0) { target = false; lastCategory = ''; }
      continue;
    }
    const category = categoryOf(trimmed);
    if (category !== 'neutral' && category !== 'decl' && lastCategory && category !== lastCategory) {
      if (output.length > 0 && output[output.length - 1] !== '') output.push('');
    }
    output.push(line);
    if (category !== 'neutral' && category !== 'decl') lastCategory = category;
    const opens = (trimmed.match(/\{/g) ?? []).length;
    const closes = (trimmed.match(/\}/g) ?? []).length;
    braceDepth = Math.max(0, braceDepth + opens - closes);
    if (braceDepth === 0) { target = false; lastCategory = ''; }
  }
  return output.join('\n');
}

function stripBlankLines(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export async function readManifest(root: string): Promise<Manifest> {
  try {
    const raw = await readFile(join(root, '.mgcode', 'manifest.json'), 'utf8');
    return JSON.parse(raw) as Manifest;
  } catch {
    return { generator: '0.0.0', files: {} };
  }
}

export async function writeFiles(
  root: string,
  files: GeneratedFile[],
  opts: WriteOptions = {},
): Promise<WriteResult> {
  const manifest = await readManifest(root);
  const statuses: FileStatus[] = [];
  const backupDir = join(root, '.mgcode', 'backup', new Date().toISOString().replace(/[:.]/g, '-'));

  for (const file of files) {
    const rel = file.path.replaceAll('\\', '/');
    const abs = join(root, rel);
    const previous = await readText(abs);
    const previousHash = previous === null ? null : sha256(previous);
    const recordedHash = manifest.files[rel]?.hash;

    if (file.ownership === 'user') {
      statuses.push({ path: rel, status: 'skipped', kind: 'app' });
      continue;
    }

    let content = /^Core\/.*\.c$/i.test(rel) ? formatGeneratedC(file.content) : file.content;
    let status: FileStatusKind = previous === null ? 'added' : 'unchanged';

    if (previous !== null && opts.keepUser !== false && (file.ownership === 'managed' || (/^Core\//.test(rel) && /\.(c|h)$/.test(rel)))) {
      const merged = mergeUserRegions(content, previous);
      if (merged !== content) {
        content = merged;
        status = 'merged';
      }
    }

    content = stripGeneratedInterrupts(content);
    content = stripBlankLines(content);

    if (previous !== null && previous === content) {
      manifest.files[rel] = { owner: file.ownership, hash: sha256(content) };
      statuses.push({ path: rel, status: 'unchanged', kind: 'app' });
      continue;
    }

    if (status === 'unchanged') status = 'modified';

    if (previous !== null && ((recordedHash && previousHash !== recordedHash) || opts.backupAll)) {
      // 用户改过这个文件：先备份再覆盖
      const backupPath = join(backupDir, rel);
      await mkdir(dirname(backupPath), { recursive: true });
      await writeFile(backupPath, previous, 'utf8');
    }

    if (!opts.check) {
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, content, 'utf8');
    }

    manifest.files[rel] = { owner: file.ownership, hash: sha256(content) };
    statuses.push({ path: rel, status, kind: 'app' });
  }

  for (const item of opts.vendor ?? []) {
    const source = item.content ?? await readFile(item.from, 'utf8');
    const abs = join(root, item.path);
    const previous = await readText(abs);
    const status: FileStatusKind =
      previous === null ? 'added' : previous === source ? 'unchanged' : 'modified';

    if (!opts.check && status !== 'unchanged') {
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, source, 'utf8');
    }
    statuses.push({ path: item.path, status, kind: 'vendor' });
  }

  if (opts.deleteUnused && opts.vendor && opts.vendor.length > 0) {
    const keepVendor = new Set(opts.vendor.map((item) => item.path.replaceAll('\\', '/')));
    const drivers = join(root, 'Drivers');
    try {
      const entries = await readdir(drivers, { recursive: true, withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const parent = entry.parentPath ?? entry.path;
        const abs = join(parent, entry.name);
        const rel = abs.slice(root.length + 1).replaceAll('\\', '/');
        if (!keepVendor.has(rel)) await rm(abs, { force: true }).catch(() => undefined);
      }
    } catch {
      // 没有 Drivers 目录时无需清理
    }
  }

  if (opts.deleteUnused) {
    const keep = new Set(files.map((file) => file.path.replaceAll('\\', '/')));
    for (const [rel, entry] of Object.entries(manifest.files)) {
      if (keep.has(rel) || entry.owner === 'user') continue;
      await rm(join(root, rel), { force: true }).catch(() => undefined);
      delete manifest.files[rel];
    }
  }

  if (!opts.check) {
    for (const rel of ['Core/Src/mg_clock.c', 'Core/Inc/mg_clock.h', 'Core/Src/mg_nvic.c', 'Core/Inc/mg_nvic.h', 'Core/Src/mg_dma.c', 'Core/Inc/mg_dma.h']) {
      await rm(join(root, rel), { force: true }).catch(() => undefined);
      delete manifest.files[rel];
    }
  }

  if (!opts.check && !files.some((file) => file.path === 'Core/Src/mg_gpio.c')) {
    for (const rel of ['Core/Src/mg_gpio.c', 'Core/Inc/mg_gpio.h']) {
      await rm(join(root, rel), { force: true }).catch(() => undefined);
      delete manifest.files[rel];
    }
  }

  manifest.generator = opts.generatorVersion ?? manifest.generator;
  manifest.device = opts.deviceId ?? manifest.device;

  const manifestPath = join(root, '.mgcode', 'manifest.json');
  if (!opts.check) {
    await mkdir(dirname(manifestPath), { recursive: true });
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  return { statuses, manifestPath };
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}
