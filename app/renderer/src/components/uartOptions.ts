export const WORD_LENGTH: Record<string, string> = {
  '8b': '8 Bits (including Parity)',
  '9b': '9 Bits (including Parity)',
};

export const PARITY: Record<string, string> = {
  none: 'None',
  even: 'Even',
  odd: 'Odd',
};

export const STOP_BITS: Record<string, string> = {
  '1': '1 Stop Bit',
  '2': '2 Stop Bits',
};

export const DIRECTION: Record<string, string> = {
  rx_tx: 'Receive and Transmit',
  rx: 'Receive Only',
  tx: 'Transmit Only',
};

export const OVERSAMPLING: Record<string, string> = {
  '16': '16 Samples',
  '8': '8 Samples',
};

export const MODE_LABELS: Record<string, string> = {
  clockPolarity: 'Clock Polarity',
  clockPhase: 'Clock Phase',
  lastBit: 'Last Bit',
  receiverTimeout: 'Receiver Timeout (bits)',
  address: 'USART Address',
  wakeUp: 'WakeUp Method',
  irdaMode: 'IrDA Mode',
  linBreak: 'LIN Break Detection',
  guardTime: 'Guard Time',
  prescaler: 'Prescaler',
  smartcardNack: 'SmartCard NACK',
};

export const MODE_VALUE_LABELS: Record<string, Record<string, string>> = {
  clockPolarity: { low: 'Low', high: 'High' },
  clockPhase: { '1edge': '1 Edge', '2edge': '2 Edge' },
  lastBit: { disable: 'Disable', enable: 'Enable' },
  wakeUp: { idle: 'Idle Line', address: 'Address Mark' },
  irdaMode: { normal: 'Normal', lowpower: 'Low Power' },
  linBreak: { '10b': '10 Bits', '11b': '11 Bits' },
  smartcardNack: { disable: 'Disable', enable: 'Enable' },
};



export const MODE_PARAM_KEYS: Record<string, string[]> = {
  'Single Wire (Half-Duplex)': [],
  Synchronous: ['clockPolarity', 'clockPhase', 'lastBit'],
  'Modbus Communication': ['receiverTimeout'],
  'Multiprocessor Communication': ['address', 'wakeUp'],
  IrDA: ['irdaMode'],
  LIN: ['linBreak'],
  SmartCard: ['guardTime', 'prescaler', 'smartcardNack'],
  Asynchronous: [],
};
