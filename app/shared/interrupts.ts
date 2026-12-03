import type { NvicEntry } from './types';

export interface IrqSourceSpec {
  source: string;
  label: string;
}

const USART: IrqSourceSpec[] = [
  { source: 'USART_IT_RXNE', label: 'Receive data register not empty (RXNE)' },
  { source: 'USART_IT_TXE', label: 'Transmit data register empty (TXE)' },
  { source: 'USART_IT_TC', label: 'Transmission complete (TC)' },
  { source: 'USART_IT_IDLE', label: 'Idle line detected (IDLE)' },
  { source: 'USART_IT_PE', label: 'Parity error (PE)' },
  { source: 'USART_IT_LBD', label: 'LIN break detection (LBD)' },
  { source: 'USART_IT_CTS', label: 'CTS change (CTS)' },
];

const I2C: IrqSourceSpec[] = [
  { source: 'I2C_IT_EVT', label: 'Event interrupt (EVT)' },
  { source: 'I2C_IT_BUF', label: 'Buffer interrupt (BUF)' },
  { source: 'I2C_IT_ERR', label: 'Error interrupt (ERR)' },
];

const SPI: IrqSourceSpec[] = [
  { source: 'SPI_I2S_IT_RXNE', label: 'Receive buffer not empty (RXNE)' },
  { source: 'SPI_I2S_IT_TXE', label: 'Transmit buffer empty (TXE)' },
  { source: 'SPI_I2S_IT_ERR', label: 'Error interrupt (ERR)' },
];

const ADC_F4: IrqSourceSpec[] = [
  { source: 'ADC_IT_EOC', label: 'End of conversion (EOC)' },
  { source: 'ADC_IT_JEOC', label: 'Injected end of conversion (JEOC)' },
  { source: 'ADC_IT_AWD', label: 'Analog watchdog (AWD)' },
  { source: 'ADC_IT_OVR', label: 'Overrun (OVR)' },
];

const ADC: IrqSourceSpec[] = [
  { source: 'ADC_IT_EOC', label: 'End of conversion (EOC)' },
  { source: 'ADC_IT_JEOC', label: 'Injected end of conversion (JEOC)' },
  { source: 'ADC_IT_AWD', label: 'Analog watchdog (AWD)' },
];

const RTC: IrqSourceSpec[] = [
  { source: 'RTC_IT_ALR', label: 'Alarm interrupt (ALR)' },
  { source: 'RTC_IT_SEC', label: 'Second interrupt (SEC)' },
  { source: 'RTC_IT_OW', label: 'Overflow interrupt (OW)' },
];

const RTC_F4: IrqSourceSpec[] = [
  { source: 'RTC_IT_ALRA', label: 'Alarm A interrupt (ALRA)' },
  { source: 'RTC_IT_ALRB', label: 'Alarm B interrupt (ALRB)' },
  { source: 'RTC_IT_WUT', label: 'Wakeup timer interrupt (WUT)' },
  { source: 'RTC_IT_TS', label: 'Timestamp interrupt (TS)' },
  { source: 'RTC_IT_TAMP', label: 'Tamper interrupt (TAMP)' },
];

const CAN: IrqSourceSpec[] = [
  { source: 'CAN_IT_TME', label: 'Transmit mailbox empty (TME)' },
  { source: 'CAN_IT_FMP0', label: 'FIFO 0 message pending (FMP0)' },
  { source: 'CAN_IT_FMP1', label: 'FIFO 1 message pending (FMP1)' },
  { source: 'CAN_IT_FF0', label: 'FIFO 0 full (FF0)' },
  { source: 'CAN_IT_FF1', label: 'FIFO 1 full (FF1)' },
  { source: 'CAN_IT_FOV0', label: 'FIFO 0 overrun (FOV0)' },
  { source: 'CAN_IT_FOV1', label: 'FIFO 1 overrun (FOV1)' },
  { source: 'CAN_IT_EWG', label: 'Error warning (EWG)' },
  { source: 'CAN_IT_EPV', label: 'Error passive (EPV)' },
  { source: 'CAN_IT_BOF', label: 'Bus-off (BOF)' },
  { source: 'CAN_IT_LEC', label: 'Last error code (LEC)' },
  { source: 'CAN_IT_ERR', label: 'Error interrupt (ERR)' },
  { source: 'CAN_IT_WKU', label: 'Wakeup (WKU)' },
  { source: 'CAN_IT_SLK', label: 'Sleep (SLK)' },
];

const DAC: IrqSourceSpec[] = [
  { source: 'DAC_IT_DMAUDR', label: 'DMA underrun error (DMAUDR)' },
];

const SDIO: IrqSourceSpec[] = [
  { source: 'SDIO_IT_CMDREND', label: 'Command response received (CMDREND)' },
  { source: 'SDIO_IT_CMDSENT', label: 'Command sent (CMDSENT)' },
  { source: 'SDIO_IT_DATAEND', label: 'Data transfer end (DATAEND)' },
  { source: 'SDIO_IT_DBCKEND', label: 'Data block end (DBCKEND)' },
  { source: 'SDIO_IT_TXFIFOHE', label: 'TX FIFO half empty (TXFIFOHE)' },
  { source: 'SDIO_IT_RXFIFOHF', label: 'RX FIFO half full (RXFIFOHF)' },
  { source: 'SDIO_IT_CCRCFAIL', label: 'Command response CRC fail (CCRCFAIL)' },
  { source: 'SDIO_IT_DCRCFAIL', label: 'Data CRC fail (DCRCFAIL)' },
  { source: 'SDIO_IT_CTIMEOUT', label: 'Command timeout (CTIMEOUT)' },
  { source: 'SDIO_IT_DTIMEOUT', label: 'Data timeout (DTIMEOUT)' },
];

const TIM: IrqSourceSpec[] = [
  { source: 'TIM_IT_Update', label: 'Update interrupt' },
  { source: 'TIM_IT_CC1', label: 'Capture/compare 1 interrupt' },
  { source: 'TIM_IT_CC2', label: 'Capture/compare 2 interrupt' },
  { source: 'TIM_IT_CC3', label: 'Capture/compare 3 interrupt' },
  { source: 'TIM_IT_CC4', label: 'Capture/compare 4 interrupt' },
  { source: 'TIM_IT_Trigger', label: 'Trigger interrupt' },
  { source: 'TIM_IT_COM', label: 'Commutation interrupt' },
  { source: 'TIM_IT_Break', label: 'Break interrupt' },
];

export const INTERRUPT_SOURCES: Record<string, IrqSourceSpec[]> = {
  USART,
  UART: USART,
  I2C,
  SPI,
  ADC,
  ADC_F4,
  CAN,
  RTC,
  RTC_F4,
  DAC,
  SDIO,
  TIM,
};


/** CubeMX-style display name: one row per hardware IRQ vector, never per peripheral flag. */
export function globalIrqName(instance: string, irq: string): string {
  if (/_EV_IRQn$/.test(irq)) return `${instance} event interrupt`;
  if (/_ER_IRQn$/.test(irq)) return `${instance} error interrupt`;
  if (/CAN\d*_TX_IRQn$|CAN\d*_TX_IRQn$/.test(irq) || /USB_HP_CAN\d*_TX_IRQn$/.test(irq)) return `${instance} TX interrupt`;
  if (/CAN\d*_RX0_IRQn$|USB_LP_CAN\d*_RX0_IRQn$/.test(irq)) return `${instance} RX0 interrupt`;
  if (/CAN\d*_RX1_IRQn$/.test(irq)) return `${instance} RX1 interrupt`;
  if (/CAN\d*_SCE_IRQn$/.test(irq)) return `${instance} SCE interrupt`;
  if (/RTCAlarm_IRQn$|RTC_Alarm_IRQn$/.test(irq)) return `${instance} alarm interrupt`;
  if (/RTC_WKUP_IRQn$/.test(irq)) return `${instance} wakeup interrupt`;
  if (/TAMP_STAMP_IRQn$/.test(irq)) return `${instance} tamper and timestamp interrupt`;
  if (/^TIM[18]_.*BRK/.test(irq)) return `${instance} break interrupt`;
  if (/^TIM[18]_.*UP/.test(irq)) return `${instance} update interrupt`;
  if (/^TIM[18]_.*TRG_COM/.test(irq)) return `${instance} trigger and commutation interrupt`;
  if (/^TIM[18]_CC_IRQn$/.test(irq)) return `${instance} capture compare interrupt`;
  if (/^DMA2_Channel[45](_5)?_IRQn$/.test(irq)) return 'DMA2 Channel4 and Channel5 global interrupt';
  if (/^DMA\d+_(Stream|Channel)\d+_IRQn$/.test(irq)) return `${irq.replace('_IRQn', '')} global interrupt`;
  return `${instance} global interrupt`;
}

/**
 * Collapse old source-level rows (RXNE/TXE/EVT/...) into one CubeMX-style row per IRQ vector.
 * Source metadata is intentionally kept out of the returned UI rows.
 */
export function groupGlobalIrqs(entries: NvicEntry[], instance: string): NvicEntry[] {
  const groups = new Map<string, NvicEntry>();
  for (const entry of entries) {
    if (!entry.irq) continue;
    const existing = groups.get(entry.irq);
    const next: NvicEntry = {
      ...entry,
      name: globalIrqName(instance, entry.irq),
      source: undefined,
    };
    if (!existing) {
      groups.set(entry.irq, next);
      continue;
    }
    const wasEnabled = existing.enabled;
    existing.enabled = wasEnabled || next.enabled;
    if (next.enabled && !wasEnabled) {
      existing.preempt = next.preempt;
      existing.sub = next.sub;
    } else if (next.enabled) {
      existing.preempt = Math.min(existing.preempt, next.preempt);
      existing.sub = Math.min(existing.sub, next.sub);
    }
  }
  return [...groups.values()];
}

/** Apply a UI edit to every hidden source row belonging to one IRQ vector. */
export function updateGlobalIrq(
  entries: NvicEntry[],
  irq: string,
  patch: Partial<NvicEntry>,
): NvicEntry[] {
  const matched = entries.some((entry) => entry.irq === irq);
  if (!matched) {
    return [...entries, { name: globalIrqName(irq.replace(/_IRQn$/, ''), irq), irq, enabled: false, preempt: 0, sub: 0, ...patch }];
  }
  return entries.map((entry) => (entry.irq === irq ? { ...entry, ...patch } : entry));
}
