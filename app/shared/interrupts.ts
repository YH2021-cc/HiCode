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

export const INTERRUPT_SOURCES: Record<string, IrqSourceSpec[]> = {
  USART,
  UART: USART,
};
