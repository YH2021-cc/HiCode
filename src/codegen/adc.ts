type Params = Record<string, unknown>;

const internal: Record<string, string> = { temp: 'TempSensor', vrefint: 'Vrefint', vbat: 'Vbat' };
const watchdog: Record<string, string> = {
  single: 'SingleRegEnable', singleInjected: 'SingleInjecEnable', allRegular: 'AllRegEnable',
  allInjected: 'AllInjecEnable', all: 'AllRegAllInjecEnable',
};
const f1Modes: Record<string, string> = {
  reginjec: 'RegInjecSimult', regsim_alter: 'RegSimult_AlterTrig', injec_fast: 'InjecSimult_FastInterl',
  injec_slow: 'InjecSimult_SlowInterl', injec: 'InjecSimult', regsim: 'RegSimult',
  fast: 'FastInterl', slow: 'SlowInterl', alter: 'AlterTrig',
};
const f1Samples = ['1', '7', '13', '28', '41', '55', '71', '239'];
const f4Samples = ['3', '15', '28', '56', '84', '112', '144', '480'];

export function adcInput(channel: unknown): string {
  const ch = String(channel);
  if (Object.hasOwn(internal, ch)) return 'ADC_Channel_' + internal[ch];
  if (!/^(?:[0-9]|1[0-8])$/.test(ch)) throw new Error('Invalid ADC channel ' + ch);
  return 'ADC_Channel_' + ch;
}

export function adcEdge(value: unknown) {
  return value === 'both' ? 'RisingFalling' : value === 'falling' ? 'Falling' : 'Rising';
}

function trigger(key: unknown, f1: boolean, injected: boolean) {
  const prefix = injected ? 'ADC_ExternalTrigInjecConv_' : 'ADC_ExternalTrigConv_';
  if (!key || key === 'software') return prefix + (f1 ? 'None' : injected ? 'T1_CC4' : 'T1_CC1');
  if (key === 'exti11') return prefix + (f1 ? 'Ext_IT11_TIM8_TRGO' : 'Ext_IT11');
  if (key === 'exti15') return prefix + (f1 ? 'Ext_IT15_TIM8_CC4' : 'Ext_IT15');
  const match = /^t([1-8])(cc[1-4]|trgo)$/.exec(String(key));
  if (!match) throw new Error('Invalid ADC trigger ' + String(key));
  return prefix + 'T' + match[1] + '_' + match[2]!.toUpperCase();
}

export function adcSettings(raw: Params, f1: boolean) {
  const rank = (channel: unknown, sample: unknown) => ({
    channel: adcInput(channel),
    sample: 'ADC_SampleTime_' + (f1 ? (f1Samples[Number(sample) - 1] ?? '55') + 'Cycles5'
      : (f4Samples.includes(String(sample)) ? String(sample) : '3') + 'Cycles'),
  });
  const regular = Array.isArray(raw.channels) && raw.channels.length
    ? raw.channels.slice(0, 16).map(ch => rank(ch.channel, ch.samplingTime))
    : [rank('0', '3')];
  const injected = Array.from({ length: Math.min(4, Number(raw.injectedCount ?? 0)) },
    (_, i) => rank(raw['injectedChannel' + (i + 1)] ?? i, raw['injectedSample' + (i + 1)] ?? '3'));
  const all = [...regular, ...injected].map(r => r.channel);
  const software = !raw.extTrigger || raw.extTrigger === 'software';
  const injSoftware = !raw.injTrigger || raw.injTrigger === 'software';
  return {
    regular, injected, software, injSoftware,
    temp: all.includes('ADC_Channel_TempSensor') || all.includes('ADC_Channel_Vrefint'),
    vbat: !f1 && all.includes('ADC_Channel_Vbat'),
    f1Mode: f1Modes[String(raw.commonMode)] ?? 'Independent',
    ext: trigger(raw.extTrigger, f1, false),
    edge: software ? 'None' : adcEdge(raw.extTriggerEdge),
    inj: injected.length ? trigger(raw.injTrigger, f1, true) : '',
    watchdog: watchdog[String(raw.watchdogMode)] ?? 'SingleRegEnable',
    watchdogChannel: raw.analogWatchdog && !String(raw.watchdogMode).startsWith('all')
      ? adcInput(raw.watchdogChannel ?? 0) : '',
    high: raw.watchdogHigh ?? 4095,
  };
}
