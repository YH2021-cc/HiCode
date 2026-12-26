export const CLOCK_PRESCALERS = [
  { value: 'div2', label: 'PCLK2 divided by 2' },
  { value: 'div4', label: 'PCLK2 divided by 4' },
  { value: 'div6', label: 'PCLK2 divided by 6' },
  { value: 'div8', label: 'PCLK2 divided by 8' },
];

export const RESOLUTIONS = [
  { value: '12b', label: '12 bits (15 ADC Clock cycles)' },
  { value: '10b', label: '10 bits (13 ADC Clock cycles)' },
  { value: '8b', label: '8 bits (11 ADC Clock cycles)' },
  { value: '6b', label: '6 bits (9 ADC Clock cycles)' },
];

export const ALIGNMENTS = [
  { value: 'right', label: 'Right alignment' },
  { value: 'left', label: 'Left alignment' },
];

export const EOC_SELECTIONS = [
  { value: 'single', label: 'EOC flag at the end of single channel conversion' },
  { value: 'sequence', label: 'EOC flag at the end of sequence conversion' },
];

export const TRIGGERS_F0 = [
  { value: 'software', label: 'Regular Conversion launched by software' },
  { value: 't1trgo', label: 'Timer 1 TRGO event' },
  { value: 't1cc4', label: 'Timer 1 CC4 event' },
  { value: 't2trgo', label: 'Timer 2 TRGO event' },
  { value: 't3trgo', label: 'Timer 3 TRGO event' },
  { value: 't15trgo', label: 'Timer 15 TRGO event' },
];

export const TRIGGERS_ADC3_F4 = [
  { value: 'software', label: 'Regular Conversion launched by software' },
  { value: 't1cc1', label: 'Timer 1 CC1 event' },
  { value: 't1cc3', label: 'Timer 1 CC3 event' },
  { value: 't2cc3', label: 'Timer 2 CC3 event' },
  { value: 't3cc1', label: 'Timer 3 CC1 event' },
  { value: 't4cc2', label: 'Timer 4 CC2 event' },
  { value: 't5cc1', label: 'Timer 5 CC1 event' },
  { value: 't5cc3', label: 'Timer 5 CC3 event' },
  { value: 't8cc1', label: 'Timer 8 CC1 event' },
  { value: 't8trgo', label: 'Timer 8 TRGO event' },
  { value: 'exti11', label: 'EXTI Line 11 event' },
];

export const TRIGGERS = [
  { value: 'software', label: 'Regular Conversion launched by software' },
  { value: 't1cc1', label: 'Timer 1 CC1 event' },
  { value: 't1cc2', label: 'Timer 1 CC2 event' },
  { value: 't1cc3', label: 'Timer 1 CC3 event' },
  { value: 't2cc2', label: 'Timer 2 CC2 event' },
  { value: 't2cc3', label: 'Timer 2 CC3 event' },
  { value: 't2cc4', label: 'Timer 2 CC4 event' },
  { value: 't2trgo', label: 'Timer 2 TRGO event' },
  { value: 't3cc1', label: 'Timer 3 CC1 event' },
  { value: 't3trgo', label: 'Timer 3 TRGO event' },
  { value: 't4cc4', label: 'Timer 4 CC4 event' },
  { value: 't5cc1', label: 'Timer 5 CC1 event' },
  { value: 't5cc2', label: 'Timer 5 CC2 event' },
  { value: 't5cc3', label: 'Timer 5 CC3 event' },
  { value: 'exti11', label: 'EXTI Line 11 event' },
];

export const EDGES = [
  { value: 'none', label: 'None' },
  { value: 'rising', label: 'Rising edge' },
  { value: 'falling', label: 'Falling edge' },
  { value: 'both', label: 'Both edges' },
];

export const SAMPLE_TIMES = [
  { value: '3', label: '3 Cycles' },
  { value: '15', label: '15 Cycles' },
  { value: '28', label: '28 Cycles' },
  { value: '56', label: '56 Cycles' },
  { value: '84', label: '84 Cycles' },
  { value: '112', label: '112 Cycles' },
  { value: '144', label: '144 Cycles' },
  { value: '480', label: '480 Cycles' },
];

export const SAMPLE_TIMES_F1 = [
  { value: '1', label: '1.5 Cycles' },
  { value: '2', label: '7.5 Cycles' },
  { value: '3', label: '13.5 Cycles' },
  { value: '4', label: '28.5 Cycles' },
  { value: '5', label: '41.5 Cycles' },
  { value: '6', label: '55.5 Cycles' },
  { value: '7', label: '71.5 Cycles' },
  { value: '8', label: '239.5 Cycles' },
];

export const ADC_MODES_F4 = [
  { value: 'independent', label: 'Independent mode' },
  { value: 'dual_regsim_inj', label: 'Dual regular simultaneous + injected simultaneous' },
  { value: 'dual_regsim_alt', label: 'Dual regular simultaneous + alternate trigger' },
  { value: 'dual_inj', label: 'Dual injected simultaneous' },
  { value: 'dual_regsim', label: 'Dual regular simultaneous' },
  { value: 'dual_interl', label: 'Dual interleaved' },
  { value: 'dual_alt', label: 'Dual alternate trigger' },
  { value: 'triple_regsim_inj', label: 'Triple regular simultaneous + injected simultaneous' },
  { value: 'triple_regsim_alt', label: 'Triple regular simultaneous + alternate trigger' },
  { value: 'triple_inj', label: 'Triple injected simultaneous' },
  { value: 'triple_regsim', label: 'Triple regular simultaneous' },
  { value: 'triple_interl', label: 'Triple interleaved' },
  { value: 'triple_alt', label: 'Triple alternate trigger' },
];

export const ADC_MODES_F1 = [
  { value: 'independent', label: 'Independent mode' },
  { value: 'reginjec', label: 'Regular + Injected simultaneous' },
  { value: 'regsim_alter', label: 'Regular simultaneous + alternate trigger' },
  { value: 'injec_fast', label: 'Injected simultaneous + fast interleaved' },
  { value: 'injec_slow', label: 'Injected simultaneous + slow interleaved' },
  { value: 'injec', label: 'Injected simultaneous' },
  { value: 'regsim', label: 'Regular simultaneous' },
  { value: 'fast', label: 'Fast interleaved' },
  { value: 'slow', label: 'Slow interleaved' },
  { value: 'alter', label: 'Alternate trigger' },
];

export const CHANNELS = [  ...Array.from({ length: 16 }, (_, index) => ({
    value: String(index),
    label: `Channel ${index}`,
  })),
  { value: 'temp', label: 'Temperature Sensor Channel' },
  { value: 'vrefint', label: 'Vrefint Channel' },
  { value: 'vbat', label: 'Vbat Channel' },
];

export const DEFAULTS: Record<string, unknown> = {
  commonMode: 'independent',
  dmaAccessMode: 'disabled',
  twoSamplingDelay: '5',
  clockPrescaler: 'div4',
  resolution: '12b',
  dataAlign: 'right',
  scan: false,
  continuous: false,
  discontinuous: false,
  discontinuousCount: 1,
  dmaContinuous: false,
  eocSelection: 'single',
  nbrOfConversion: 1,
  extTrigger: 'software',
  extTriggerEdge: 'none',
  channels: [{ channel: '0', samplingTime: '3' }],
  injectedCount: 0,
  injTrigger: 'software',
  injectedChannel1: '0',
  injectedChannel2: '1',
  injectedSample1: '3',
  injectedSample2: '3',
  injectedChannel3: '2',
  injectedSample3: '3',
  injectedChannel4: '3',
  injectedSample4: '3',
  analogWatchdog: false,
  watchdogLow: 0,
  watchdogHigh: 4095,
  watchdogChannel: '0',
  watchdogMode: 'single',
};
