// A DMA transfer counts items, not bytes. Reserve room for either bus width,
// including packing in FIFO mode. Strong application definitions may override
// the default storage without editing generated files.
export function dmaStorage(row: Record<string, unknown>, name: string, count: number, width = 2) {
  const size = Number(row.bufferSize ?? count);
  if (!Number.isInteger(size) || size < 1 || size > 65535) throw new Error('DMA 传输数量应为 1–65535');
  const bytes = (v: unknown) => v === 'word' ? 4 : v === 'halfword' ? 2 : v === 'byte' ? 1 : width;
  const length = size * Math.max(bytes(row.memDataWidth), bytes(row.periphDataWidth));
  const declarations: string[] = [];
  const target = (value: unknown, symbol: string) => {
    const configured = String(value ?? '').trim();
    if (configured && configured !== symbol) {
      if (/^[A-Za-z_]\w*$/.test(configured)) declarations.push(`extern uint8_t ${configured}[];`);
      return configured;
    }
    declarations.push(`/* Default DMA storage. Override with an aligned application buffer of at least ${length} bytes. */
#if defined(__CC_ARM)
__align(4) __weak uint8_t ${symbol}[${length}];
#else
uint8_t ${symbol}[${length}] __attribute__((weak, aligned(4)));
#endif`);
    return symbol;
  };
  const buffer = target(row.buffer, name);
  const buffer2 = row.doubleBuffer ? target(row.buffer2, name + '_2') : undefined;
  return {buffer, buffer2, bufferSize: size, storage: declarations.join('\n')};
}
