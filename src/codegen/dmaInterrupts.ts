import { dmaVectors, routing } from '../core/routes.js';
import type { ProjectFile } from '../core/types.js';

// Only mutate the generation copy. A force override must not change saved NVIC choices.
export function prepareDmaInterrupts(file: ProjectFile) {
  const profile = routing(file.device.id);
  if (!profile) return;
  for (const [instance, cfg] of Object.entries(file.peripherals ?? {})) {
    if (!cfg.dma?.length) continue;
    cfg.irqs = dmaVectors(file, instance, cfg.dma);
    for (const row of cfg.dma) {
      const entry = cfg.irqs.find(e => e.irq === profile.slots[row.stream]);
      if (entry && file.nvic?.forceDma) entry.enabled = true;
      const enabled = !!entry?.enabled && !!cfg.mode && cfg.mode !== 'Disabled';
      // SPL needs an event source. Default to transfer complete, retaining legacy selections.
      row.irqHt = enabled && !!row.irqHt;
      row.irqTe = enabled && !!row.irqTe;
      row.irqTc = enabled && (instance === 'DCMI' || !!row.irqTc || !(row.irqHt || row.irqTe));
    }
  }
}

export function dmaInterrupts(file: ProjectFile) {
  const profile = routing(file.device.id);
  const events: Record<string, string> = {};
  const groups = new Map<string, string[]>();
  for (const [instance, cfg] of Object.entries(file.peripherals ?? {})) {
    if (instance === 'DCMI') continue; // Dedicated double-buffer handler
    for (const row of cfg.dma ?? []) {
      const irq = profile?.slots[row.stream];
      const match = /^(DMA[12]) (Stream|Channel)(\d)$/.exec(row.stream);
      if (!irq || !match) continue;
      const [, unit, kind, index] = match;
      const flags = [row.irqTc && 'TC', row.irqHt && 'HT', row.irqTe && 'TE'].filter(Boolean);
      if (!flags.length) continue;
      events[row.stream] = flags.map(f => 'DMA_IT_' + f).join(' | ');
      const body = groups.get(irq) ?? [];
      for (const f of flags) {
        const args = kind === 'Stream'
          ? unit + '_Stream' + index + ', DMA_IT_' + f + 'IF' + index
          : unit + '_IT_' + f + index;
        body.push('    if (DMA_GetITStatus(' + args + ') != RESET) {',
          '        DMA_ClearITPendingBit(' + args + ');', '    }');
      }
      groups.set(irq, body);
    }
  }
  const handlers = [...groups].map(([irq, body]) =>
    ['void ' + irq.replace(/_IRQn$/, '_IRQHandler') + '(void)', '{', ...body, '}'].join('\n')
  ).join('\n\n');
  return { events, handlers };
}
