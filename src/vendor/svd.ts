import { readFile } from 'node:fs/promises';

export interface SvdInterrupt {
  name: string;
  value: number;
}

export interface SvdPeripheral {
  name: string;
  baseAddress: string;
  interrupts: SvdInterrupt[];
}

/** 解析 CMSIS-SVD 的外设基地址和中断；不解析寄存器位域。 */
export function parseSvd(xml: string): SvdPeripheral[] {
  const out: SvdPeripheral[] = [];
  for (const match of xml.matchAll(/<peripheral\b[^>]*>([\s\S]*?)<\/peripheral>/g)) {
    const body = match[1] ?? '';
    const name = body.match(/<name>([^<]+)<\/name>/)?.[1]?.trim();
    const base = body.match(/<baseAddress>([^<]+)<\/baseAddress>/)?.[1]?.trim();
    if (!name || !base) continue;
    const interrupts: SvdInterrupt[] = [];
    for (const irq of body.matchAll(/<interrupt\b[^>]*>([\s\S]*?)<\/interrupt>/g)) {
      const irqBody = irq[1] ?? '';
      const irqName = irqBody.match(/<name>([^<]+)<\/name>/)?.[1]?.trim();
      const value = Number(irqBody.match(/<value>(\d+)<\/value>/)?.[1] ?? 0);
      if (irqName) interrupts.push({ name: irqName, value });
    }
    out.push({ name, baseAddress: base, interrupts });
  }
  return out;
}

export async function readSvd(file: string): Promise<SvdPeripheral[]> {
  return parseSvd(await readFile(file, 'utf8'));
}

export const SVD_BUS_DEFAULT = 'AHB1' as const;
