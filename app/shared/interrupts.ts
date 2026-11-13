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

export const INTERRUPT_SOURCES: Record<string, IrqSourceSpec[]> = {
  USART,
  UART: USART,
  I2C,
  SPI,
};
