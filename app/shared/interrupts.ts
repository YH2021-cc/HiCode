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

const ADC: IrqSourceSpec[] = [
  { source: 'ADC_IT_EOC', label: 'End of conversion (EOC)' },
  { source: 'ADC_IT_JEOC', label: 'Injected end of conversion (JEOC)' },
  { source: 'ADC_IT_AWD', label: 'Analog watchdog (AWD)' },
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
  DAC,
  SDIO,
  TIM,
};
