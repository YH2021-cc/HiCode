import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MARKER = '/* HiCode temporary test DMA buffers */';

/**
 * The generated firmware intentionally declares DMA buffers as user-owned.
 * Validation adds temporary definitions to main.c only for link testing and
 * removes them again after the build.
 */
export async function injectTestDmaBuffers(outDir: string): Promise<() => Promise<void>> {
  const srcDir = join(outDir, 'Core', 'Src');
  const names = new Set<string>();
  for (const entry of await readdir(srcDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.c')) continue;
    const text = await readFile(join(srcDir, entry.name), 'utf8');
    for (const match of text.matchAll(/extern\s+uint8_t\s+(STL_[A-Za-z0-9_]+_DMA_BUFFER(?:_\d+)?)\s*\[\]/g)) {
      names.add(match[1]!);
    }
  }
  const mainPath = join(srcDir, 'main.c');
  const original = await readFile(mainPath, 'utf8');
  if (names.size > 0) {
    const block = [
      '',
      MARKER,
      ...[...names].sort().map((name) => `uint8_t ${name}[1024];`),
      '',
    ].join('\n');
    await appendFile(mainPath, block, 'utf8');
  }
  return async () => {
    const current = await readFile(mainPath, 'utf8');
    const markerAt = current.indexOf(MARKER);
    if (markerAt < 0) return;
    const restored = current.slice(0, markerAt).replace(/\n+$/, '') + '\n';
    await writeFile(mainPath, restored, 'utf8');
  };
}
