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
