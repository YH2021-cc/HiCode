import Dropdown from './Dropdown';

interface Props {
  id: string;
  kind: 'ADC' | 'DAC';
  config?: { mode?: string; params?: Record<string, unknown> };
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
}

const ADC_DEFAULTS = {
  clockPrescaler: 'div2',
  resolution: '12b',
  scan: false,
  continuous: false,
  discontinuous: false,
  externalTrigger: 'none',
  dataAlign: 'right',
  nbrOfConversion: 1,
  samplingTime: '15',
};

const DAC_DEFAULTS = {
  trigger: 'none',
  triggerEnable: false,
  wave: 'none',
  outputBuffer: true,
  dataAlign: '12b_r',
};

const ADC_CLOCK = [
  { value: 'div2', label: 'PCLK2 / 2' },
  { value: 'div4', label: 'PCLK2 / 4' },
  { value: 'div6', label: 'PCLK2 / 6' },
  { value: 'div8', label: 'PCLK2 / 8' },
];

const ADC_RESOLUTION = [
  { value: '12b', label: '12 bits' },
  { value: '10b', label: '10 bits' },
  { value: '8b', label: '8 bits' },
  { value: '6b', label: '6 bits' },
];

const ADC_TRIGGER = [
  { value: 'none', label: 'Software Start' },
  { value: 't1cc1', label: 'TIM1_CC1' },
  { value: 't1cc2', label: 'TIM1_CC2' },
  { value: 't1cc3', label: 'TIM1_CC3' },
  { value: 't2cc2', label: 'TIM2_CC2' },
  { value: 't2cc3', label: 'TIM2_CC3' },
  { value: 't2cc4', label: 'TIM2_CC4' },
  { value: 't2trgo', label: 'TIM2_TRGO' },
  { value: 't3cc1', label: 'TIM3_CC1' },
  { value: 't3trgo', label: 'TIM3_TRGO' },
  { value: 't4cc4', label: 'TIM4_CC4' },
  { value: 't5cc1', label: 'TIM5_CC1' },
  { value: 't5cc2', label: 'TIM5_CC2' },
  { value: 't5cc3', label: 'TIM5_CC3' },
  { value: 'exti11', label: 'EXTI Line 11' },
];

const ADC_SAMPLING = [
  { value: '3', label: '3 Cycles' },
  { value: '15', label: '15 Cycles' },
  { value: '28', label: '28 Cycles' },
  { value: '56', label: '56 Cycles' },
  { value: '84', label: '84 Cycles' },
  { value: '112', label: '112 Cycles' },
  { value: '144', label: '144 Cycles' },
  { value: '480', label: '480 Cycles' },
];

const DAC_TRIGGER = [
  { value: 'none', label: 'None' },
  { value: 't2trgo', label: 'TIM2_TRGO' },
  { value: 't4trgo', label: 'TIM4_TRGO' },
  { value: 't5trgo', label: 'TIM5_TRGO' },
  { value: 't6trgo', label: 'TIM6_TRGO' },
  { value: 't7trgo', label: 'TIM7_TRGO' },
  { value: 't8trgo', label: 'TIM8_TRGO' },
  { value: 'exti9', label: 'EXTI Line 9' },
  { value: 'software', label: 'Software Trigger' },
];

const DAC_WAVE = [
  { value: 'none', label: 'Disable' },
  { value: 'noise', label: 'Noise Wave' },
  { value: 'triangle', label: 'Triangle Wave' },
];

export default function AnalogPanel({ id, kind, config, onPeripheral }: Props) {
  const enabled = config?.mode === 'Enabled';
  const defaults = kind === 'ADC' ? ADC_DEFAULTS : DAC_DEFAULTS;
  const params: Record<string, unknown> = { ...defaults, ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) =>
    onPeripheral(id, 'Enabled', { [key]: value });

  return (
    <div className="analog-config">
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) =>
            onPeripheral(id, event.target.checked ? 'Enabled' : null, { ...params })
          }
        />
        <span>Enable {id}</span>
      </label>

      {kind === 'ADC' ? (
        <>
          <div className="watchdog-row">
            <span className="uart-label">Clock Prescaler</span>
            <Dropdown
              value={String(params.clockPrescaler)}
              options={ADC_CLOCK}
              disabled={!enabled}
              onChange={(value) => setValue('clockPrescaler', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Resolution</span>
            <Dropdown
              value={String(params.resolution)}
              options={ADC_RESOLUTION}
              disabled={!enabled}
              onChange={(value) => setValue('resolution', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Scan Conversion Mode</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.scan)}
                disabled={!enabled}
                onChange={(event) => setValue('scan', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Continuous Conversion Mode</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.continuous)}
                disabled={!enabled}
                onChange={(event) => setValue('continuous', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Discontinuous Conversion Mode</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.discontinuous)}
                disabled={!enabled}
                onChange={(event) => setValue('discontinuous', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">External Trigger Conversion Source</span>
            <Dropdown
              value={String(params.externalTrigger)}
              options={ADC_TRIGGER}
              disabled={!enabled}
              onChange={(value) => setValue('externalTrigger', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Data Alignment</span>
            <Dropdown
              value={String(params.dataAlign)}
              options={[
                { value: 'right', label: 'Right Alignment' },
                { value: 'left', label: 'Left Alignment' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('dataAlign', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Number of Conversion</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.nbrOfConversion) || 1}
                disabled={!enabled}
                onChange={(event) => setValue('nbrOfConversion', Number(event.target.value))}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Sampling Time</span>
            <Dropdown
              value={String(params.samplingTime)}
              options={ADC_SAMPLING}
              disabled={!enabled}
              onChange={(value) => setValue('samplingTime', value)}
            />
          </div>
        </>
      ) : (
        <>
          <div className="watchdog-row">
            <span className="uart-label">Trigger</span>
            <Dropdown
              value={String(params.trigger)}
              options={DAC_TRIGGER}
              disabled={!enabled}
              onChange={(value) => setValue('trigger', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Wave Generation</span>
            <Dropdown
              value={String(params.wave)}
              options={DAC_WAVE}
              disabled={!enabled}
              onChange={(value) => setValue('wave', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Output Buffer</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.outputBuffer)}
                disabled={!enabled}
                onChange={(event) => setValue('outputBuffer', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Data Alignment</span>
            <Dropdown
              value={String(params.dataAlign)}
              options={[
                { value: '12b_r', label: '12-bit Right' },
                { value: '12b_l', label: '12-bit Left' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('dataAlign', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Trigger Enable</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.triggerEnable)}
                disabled={!enabled}
                onChange={(event) => setValue('triggerEnable', event.target.checked)}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
