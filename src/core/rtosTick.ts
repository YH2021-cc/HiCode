import { splVector, vectorNames } from './routes.js';
import type { ProjectFile } from './types.js';

export function tickVector(id: string, timer: string): string {
  const names = vectorNames(id, timer, []).map(v => splVector(id, v.irq));
  const irq = names.find(name => name.includes('_UP_')) ?? (names.length === 1 ? names[0] : undefined);
  if (!irq || !/^TIM\d+$/.test(timer)) throw new Error('当前芯片没有可用的 FreeRTOS 更新中断：' + timer);
  return irq;
}

export function checkTickOwner(file: ProjectFile) {
  const fr = file.middleware?.freertos;
  const timer = fr?.tickSource ?? 'systick';
  if (!fr?.enabled || timer === 'systick') return;
  const irq = tickVector(file.device.id, timer);
  for (const [name, cfg] of Object.entries(file.peripherals ?? {})) {
    if (!cfg.mode || cfg.mode === 'Disabled') continue;
    if (name === timer || cfg.irqs?.some(row => row.enabled && splVector(file.device.id, row.irq) === irq)) {
      throw new Error('时基冲突：FreeRTOS 使用 ' + timer + '（' + irq + '），请先释放 ' + name + ' 或更换时基。');
    }
  }
}
