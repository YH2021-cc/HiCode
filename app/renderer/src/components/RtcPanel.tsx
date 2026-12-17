import { f0RtcParams } from '../../../../src/solver/f0Profile';
import { useState } from 'react';
import Dropdown from './Dropdown';
import type { GuiState, NvicEntry } from '../../../shared/types';
import { INTERRUPT_SOURCES, groupGlobalIrqs, updateGlobalIrq } from '../../../shared/interrupts';

interface Props {
  state?: Pick<GuiState, 'clock' | 'pins' | 'rcc'>;
  config?: { mode?: string; params?: Record<string, unknown> };
  family?: string;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig?: (instance: string, patch: { irqs?: NvicEntry[] }) => void | Promise<void>;
  irqs?: NvicEntry[];
}

const DEFAULTS: Record<string, unknown> = {
  clockSource: 'lse',
  hourFormat: '24',
  dataFormat: 'bcd',
  asyncPrescaler: 127,
  syncPrescaler: 255,
  timeHour: 0,
  timeMinute: 0,
  timeSecond: 0,
  timeAmPm: 'am',
  dateYear: 0,
  dateMonth: 1,
  dateDay: 1,
  dateWeekDay: 1,
  alarmAEnable: false,
  alarmPreempt: 0,
  alarmSub: 0,
  alarmValue: 0,
  alarmAHour: 0,
  alarmAMinute: 0,
  alarmASecond: 0,
  alarmASubSeconds: 0,
  alarmAMask: 'none',
  alarmAMaskDateWeekDay: false,
  alarmAMaskHours: false,
  alarmAMaskMinutes: false,
  alarmAMaskSeconds: false,
  alarmASubSecondMask: 'all',
  alarmADateWeekDaySel: 'date',
  alarmADate: 1,
  alarmAInterrupt: false,
  alarmAEnabled: false,
  alarmBEnable: false,
  alarmBHour: 0,
  alarmBMinute: 0,
  alarmBSecond: 0,
  alarmBSubSeconds: 0,
  alarmBMask: 'none',
  alarmBMaskDateWeekDay: false,
  alarmBMaskHours: false,
  alarmBMaskMinutes: false,
  alarmBMaskSeconds: false,
  alarmBSubSecondMask: 'all',
  alarmBDateWeekDaySel: 'date',
  alarmBDate: 1,
  alarmBInterrupt: false,
  wakeupEnable: false,
  wakeupClock: 'ck_spre_16bits',
  wakeupCounter: 0,
  wakeupInterrupt: false,
  timestampEnable: false,
  timestampInterrupt: false,
  output: 'disable',
  outputPolarity: 'high',
  calibrationSign: 'positive',
  calibrationValue: 0,
  calibrationOutput: false,
};

const HOURS = Array.from({ length: 24 }, (_, index) => ({
  value: String(index),
  label: String(index).padStart(2, '0'),
}));

const MINUTES = Array.from({ length: 60 }, (_, index) => ({
  value: String(index),
  label: String(index).padStart(2, '0'),
}));

const WEEKDAYS = [
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
  { value: '7', label: 'Sunday' },
];

const SUBSECOND_MASKS = [
  { value: 'all', label: 'All Alarm SS fields are masked' },
  { value: 'ss14_1', label: 'SS[14:1] masked' },
  { value: 'ss14_2', label: 'SS[14:2] masked' },
  { value: 'ss14_3', label: 'SS[14:3] masked' },
  { value: 'ss14_4', label: 'SS[14:4] masked' },
  { value: 'ss14_5', label: 'SS[14:5] masked' },
  { value: 'ss14_6', label: 'SS[14:6] masked' },
  { value: 'ss14_7', label: 'SS[14:7] masked' },
  { value: 'ss14_8', label: 'SS[14:8] masked' },
  { value: 'ss14_9', label: 'SS[14:9] masked' },
  { value: 'ss14_10', label: 'SS[14:10] masked' },
  { value: 'ss14_11', label: 'SS[14:11] masked' },
  { value: 'ss14_12', label: 'SS[14:12] masked' },
  { value: 'ss14_13', label: 'SS[14:13] masked' },
  { value: 'ss14', label: 'SS[14] masked' },
  { value: 'none', label: 'SS[14:0] compared' },
];

const SUBSECOND_MASK_OPTIONS = SUBSECOND_MASKS;

function AlarmFields({
  prefix,
  params,
  enabled,
  setValue,
  setNumber,
}: {
  prefix: 'alarmA' | 'alarmB';
  params: Record<string, unknown>;
  enabled: boolean;
  setValue: (key: string, value: unknown) => void;
  setNumber: (key: string, value: string, min: number, max: number) => void;
}) {
  const key = (name: string) => `${prefix}${name}`;
  const value = (name: string) => params[key(name)];
  return (
    <>
      <div className="rtc-form-grid">
        <label className="rtc-field">
          <span>Hours</span>
          <Dropdown
            value={String(value('Hour'))}
            options={HOURS}
            disabled={!enabled}
            onChange={(next) => setValue(key('Hour'), Number(next))}
          />
        </label>
        <label className="rtc-field">
          <span>Minutes</span>
          <Dropdown
            value={String(value('Minute'))}
            options={MINUTES}
            disabled={!enabled}
            onChange={(next) => setValue(key('Minute'), Number(next))}
          />
        </label>
        <label className="rtc-field">
          <span>Seconds</span>
          <Dropdown
            value={String(value('Second'))}
            options={MINUTES}
            disabled={!enabled}
            onChange={(next) => setValue(key('Second'), Number(next))}
          />
        </label>
        <label className="rtc-field">
          <span>Sub Seconds</span>
          <input
            type="text"
            inputMode="numeric"
            value={Number(value('SubSeconds'))}
            disabled={!enabled}
            onChange={(event) => setNumber(key('SubSeconds'), event.target.value, 0, 0x7fff)}
          />
        </label>
      </div>

      <div className="rtc-card-title">Masks</div>
      <div className="rtc-inline-checks">
        <label className="dma-check">
          <span>Date / Weekday</span>
          <input
            type="checkbox"
            checked={Boolean(value('MaskDateWeekDay'))}
            disabled={!enabled}
            onChange={(e) => setValue(key('MaskDateWeekDay'), e.target.checked)}
          />
        </label>
        <label className="dma-check">
          <span>Hours</span>
          <input
            type="checkbox"
            checked={Boolean(value('MaskHours'))}
            disabled={!enabled}
            onChange={(e) => setValue(key('MaskHours'), e.target.checked)}
          />
        </label>
        <label className="dma-check">
          <span>Minutes</span>
          <input
            type="checkbox"
            checked={Boolean(value('MaskMinutes'))}
            disabled={!enabled}
            onChange={(e) => setValue(key('MaskMinutes'), e.target.checked)}
          />
        </label>
        <label className="dma-check">
          <span>Seconds</span>
          <input
            type="checkbox"
            checked={Boolean(value('MaskSeconds'))}
            disabled={!enabled}
            onChange={(e) => setValue(key('MaskSeconds'), e.target.checked)}
          />
        </label>
      </div>

      <div className="rtc-form-grid">
        <label className="rtc-field">
          <span>Alarm Sub Second Mask</span>
          <Dropdown
            value={String(value('SubSecondMask'))}
            options={SUBSECOND_MASK_OPTIONS}
            disabled={!enabled}
            onChange={(next) => setValue(key('SubSecondMask'), next)}
          />
        </label>
        <label className="rtc-field">
          <span>Alarm Date / Week Day Sel</span>
          <Dropdown
            value={String(value('DateWeekDaySel'))}
            options={[
              { value: 'date', label: 'Date' },
              { value: 'weekday', label: 'Week Day' },
            ]}
            disabled={!enabled}
            onChange={(next) => {
              setValue(key('DateWeekDaySel'), next);
              setValue(key('Date'), 1);
            }}
          />
        </label>
        <label className="rtc-field">
          <span>{value('DateWeekDaySel') === 'weekday' ? 'Alarm Week Day' : 'Alarm Date'}</span>
          <input
            type="text"
            inputMode="numeric"
            value={Number(value('Date'))}
            disabled={!enabled}
            onChange={(event) =>
              setNumber(key('Date'), event.target.value, 1, value('DateWeekDaySel') === 'weekday' ? 7 : 31)
            }
          />
        </label>
      </div>
    </>
  );
}

type Section = 'clock' | 'datetime' | 'alarmA' | 'alarmB' | 'wakeup' | 'output' | 'nvic';

export default function RtcPanel({ state, config, family, onPeripheral, onConfig, irqs = [] }: Props) {
  const isF1 = Boolean(family?.startsWith('STM32F1'));
  const isF0 = Boolean(family?.startsWith('STM32F0'));
  const enabled = config?.mode === 'Enabled';
  const hasLse = (!isF1 && !isF0) || !state || state.pins.some((pin) => pin.candidates.includes('RCC_OSC32_IN'));
  const hasHse = (!isF1 && !isF0) || state?.rcc.hse !== 'off';
  const params: Record<string, unknown> = {
    ...DEFAULTS,
    ...(!hasLse ? (isF0 ? f0RtcParams('lsi', 8e6) : { clockSource: 'lsi', prescaler: 39999 }) : {}),
    ...(config?.params ?? {}),
  };
  const [section, setSection] = useState<Section>('clock');
  const setValue = (key: string, value: unknown) => onPeripheral('RTC', 'Enabled', { [key]: value });
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const rtcIrqs: NvicEntry[] = (INTERRUPT_SOURCES[isF1 ? 'RTC' : 'RTC_F4'] ?? []).map((spec) => {
    const irq = isF0
      ? 'RTC_IRQn'
      : isF1
        ? spec.source === 'RTC_IT_ALR'
          ? 'RTCAlarm_IRQn'
          : 'RTC_IRQn'
        : spec.source === 'RTC_IT_WUT'
          ? 'RTC_WKUP_IRQn'
          : spec.source === 'RTC_IT_TS' || spec.source === 'RTC_IT_TAMP'
            ? 'TAMP_STAMP_IRQn'
            : 'RTC_Alarm_IRQn';
    const saved = irqs.find((entry) => entry.source === spec.source);
    const paramEnabled =
      spec.source === 'RTC_IT_ALR' || spec.source === 'RTC_IT_ALRA'
        ? Boolean(params.alarmAInterrupt)
        : spec.source === 'RTC_IT_ALRB'
          ? Boolean(params.alarmBInterrupt)
          : false;
    return {
      name: spec.label,
      irq,
      source: spec.source,
      enabled: Boolean(saved?.enabled) || paramEnabled,
      preempt: saved?.preempt ?? (Number(params.alarmPreempt) || 0),
      sub: saved?.sub ?? (Number(params.alarmSub) || 0),
    };
  });

  const displayRtcIrqs = groupGlobalIrqs(rtcIrqs, 'RTC');

  const setRtcIrq = (source: string, patch: Partial<NvicEntry>) => {
    void onConfig?.('RTC', {
      irqs: rtcIrqs.map((row) => (row.source === source ? { ...row, ...patch } : row)),
    });
  };

  const setAlarmInterrupt = (source: string, param: string, next: boolean) => {
    setValue(param, next);
    setRtcIrq(source, { enabled: next });
  };

  const setAlarmPriority = (source: string, param: 'alarmPreempt' | 'alarmSub', value: number) => {
    setValue(param, value);
    setRtcIrq(source, param === 'alarmPreempt' ? { preempt: value } : { sub: value });
  };

  const updateRtcRow = (irq: NvicEntry, patch: Partial<NvicEntry>) => {
    void onConfig?.('RTC', { irqs: updateGlobalIrq(irqs, irq.irq, patch) });
    if (/alarm/i.test(irq.name)) {
      if (patch.enabled !== undefined) setValue('alarmAInterrupt', patch.enabled);
      if (patch.preempt !== undefined) setValue('alarmPreempt', patch.preempt);
      if (patch.sub !== undefined) setValue('alarmSub', patch.sub);
    } else if (/wakeup/i.test(irq.name) && patch.enabled !== undefined) {
      setValue('wakeupInterrupt', patch.enabled);
    } else if (/timestamp/i.test(irq.name) && patch.enabled !== undefined) {
      setValue('timestampInterrupt', patch.enabled);
    }
  };

  const sections: { id: Section; label: string; meta?: string }[] = isF1
    ? [
        { id: 'clock', label: 'Clock and Time Base', meta: 'LSE / LSI' },
        { id: 'alarmA', label: '闹钟', meta: params.alarmAEnable ? 'ON' : 'OFF' },
        { id: 'output', label: 'Output and Calibration' },
        { id: 'nvic', label: 'Interrupts / NVIC', meta: String(rtcIrqs.filter((row) => row.enabled).length) },
      ]
    : [
        { id: 'clock', label: 'Clock and Time Base', meta: String(params.clockSource).toUpperCase() },
        {
          id: 'datetime',
          label: 'Time and Date',
          meta: `${String(params.timeHour).padStart(2, '0')}:${String(params.timeMinute).padStart(2, '0')}`,
        },
        { id: 'alarmA', label: 'Alarm A', meta: params.alarmAEnable ? 'ON' : 'OFF' },
        ...(isF0 ? [] : [{ id: 'alarmB' as const, label: 'Alarm B', meta: params.alarmBEnable ? 'ON' : 'OFF' }]),
        { id: 'wakeup', label: 'Wakeup and Timestamp', meta: params.wakeupEnable ? 'ON' : 'OFF' },
        { id: 'output', label: 'Output and Calibration' },
        { id: 'nvic', label: 'Interrupts / NVIC', meta: String(rtcIrqs.filter((row) => row.enabled).length) },
      ];

  const renderClock = () => (
    <>
      <div className="rtc-form-grid">
        <label className="rtc-field">
          <span>Clock Source</span>
          <Dropdown
            value={String(params.clockSource)}
            options={[
              ...(hasLse ? [{ value: 'lse', label: 'LSE · 32.768 kHz' }] : []),
              { value: 'lsi', label: `LSI · ${isF0 || isF1 ? '40' : '32'} kHz` },
              ...(hasHse ? [{ value: 'hse', label: 'HSE' }] : []),
            ]}
            disabled={!enabled}
            onChange={(value) =>
              isF0
                ? onPeripheral('RTC', 'Enabled', f0RtcParams(value, state?.clock.hseHz ?? 8e6))
                : isF1
                  ? onPeripheral('RTC', 'Enabled', {
                      clockSource: value,
                      prescaler:
                        Math.round(
                          value === 'lse' ? 32768 : value === 'lsi' ? 40000 : (state?.clock.hseHz ?? 8e6) / 128,
                        ) - 1,
                    })
                  : setValue('clockSource', value)
            }
          />
        </label>
        {!isF1 && (
          <label className="rtc-field">
            <span>Hour Format</span>
            <Dropdown
              value={String(params.hourFormat)}
              options={[
                { value: '24', label: '24 Hour' },
                { value: '12', label: '12 Hour' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('hourFormat', value)}
            />
          </label>
        )}
      </div>
      {isF1 ? (
        <div className="rtc-form-grid">
          <label className="rtc-field">
            <span>Prescaler (20-bit PRL)</span>
            <input
              type="text"
              inputMode="numeric"
              value={Number(params.prescaler ?? 32767)}
              disabled={!enabled}
              onChange={(event) => setNumber('prescaler', event.target.value, 0, 0xfffff)}
            />
          </label>
        </div>
      ) : (
        <div className="rtc-form-grid">
          <label className="rtc-field">
            <span>Asynchronous Prescaler</span>
            <input
              type="text"
              inputMode="numeric"
              value={Number(params.asyncPrescaler)}
              disabled={!enabled}
              onChange={(event) => setNumber('asyncPrescaler', event.target.value, 0, 0x7f)}
            />
          </label>
          <label className="rtc-field">
            <span>Synchronous Prescaler</span>
            <input
              type="text"
              inputMode="numeric"
              value={Number(params.syncPrescaler)}
              disabled={!enabled}
              onChange={(event) => setNumber('syncPrescaler', event.target.value, 0, 0x7fff)}
            />
          </label>
        </div>
      )}
    </>
  );

  const renderDateTime = () => (
    <>
      <div className="rtc-form-grid">
        <label className="rtc-field">
          <span>Data Format</span>
          <Dropdown
            value={String(params.dataFormat)}
            options={[
              { value: 'bcd', label: 'BCD data format' },
              { value: 'bin', label: 'Binary data format' },
            ]}
            disabled={!enabled}
            onChange={(value) => setValue('dataFormat', value)}
          />
        </label>
      </div>
      <div className="rtc-field">
        <span>Time</span>
        <div className="rtc-time-row">
          <Dropdown
            value={String(params.timeHour)}
            options={HOURS}
            disabled={!enabled}
            onChange={(value) => setValue('timeHour', Number(value))}
          />
          <b>:</b>
          <Dropdown
            value={String(params.timeMinute)}
            options={MINUTES}
            disabled={!enabled}
            onChange={(value) => setValue('timeMinute', Number(value))}
          />
          <b>:</b>
          <Dropdown
            value={String(params.timeSecond)}
            options={MINUTES}
            disabled={!enabled}
            onChange={(value) => setValue('timeSecond', Number(value))}
          />
          {params.hourFormat === '12' && (
            <Dropdown
              value={String(params.timeAmPm)}
              options={[
                { value: 'am', label: 'AM' },
                { value: 'pm', label: 'PM' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('timeAmPm', value)}
            />
          )}
        </div>
      </div>
      <div className="rtc-form-grid rtc-date-grid">
        <label className="rtc-field">
          <span>Year (00–99)</span>
          <input
            type="text"
            inputMode="numeric"
            value={Number(params.dateYear)}
            disabled={!enabled}
            onChange={(event) => setNumber('dateYear', event.target.value, 0, 99)}
          />
        </label>
        <label className="rtc-field">
          <span>Month</span>
          <input
            type="text"
            inputMode="numeric"
            value={Number(params.dateMonth)}
            disabled={!enabled}
            onChange={(event) => setNumber('dateMonth', event.target.value, 1, 12)}
          />
        </label>
        <label className="rtc-field">
          <span>Day</span>
          <input
            type="text"
            inputMode="numeric"
            value={Number(params.dateDay)}
            disabled={!enabled}
            onChange={(event) => setNumber('dateDay', event.target.value, 1, 31)}
          />
        </label>
        <label className="rtc-field">
          <span>Weekday</span>
          <Dropdown
            value={String(params.dateWeekDay)}
            options={WEEKDAYS}
            disabled={!enabled}
            onChange={(value) => setValue('dateWeekDay', Number(value))}
          />
        </label>
      </div>
    </>
  );

  const renderAlarm = (prefix: 'A' | 'B') => {
    const isA = prefix === 'A';
    const enableKey = isA ? 'alarmAEnable' : 'alarmBEnable';
    const interruptKey = isA ? 'alarmAInterrupt' : 'alarmBInterrupt';
    const source = isA ? 'RTC_IT_ALRA' : 'RTC_IT_ALRB';
    const isEnabled = Boolean(params[enableKey]);
    return (
      <>
        <label className="rtc-alarm-toggle">
          <span>Enable Alarm {prefix}</span>
          <input
            type="checkbox"
            checked={isEnabled}
            disabled={!enabled}
            onChange={(event) => setValue(enableKey, event.target.checked)}
          />
        </label>
        {isEnabled && (
          <>
            <div className="rtc-card-title">Alarm {prefix} time</div>
            <AlarmFields
              prefix={isA ? 'alarmA' : 'alarmB'}
              params={params}
              enabled={enabled}
              setValue={setValue}
              setNumber={setNumber}
            />
            <div className="rtc-inline-checks" style={{ marginTop: 12 }}>
              <label className="dma-check">
                <span>Alarm {prefix} Interrupt</span>
                <input
                  type="checkbox"
                  checked={Boolean(params[interruptKey])}
                  disabled={!enabled}
                  onChange={(event) => setAlarmInterrupt(source, interruptKey, event.target.checked)}
                />
              </label>
              {isA && (
                <>
                  <label className="rtc-field rtc-small-field">
                    <span>Preemption</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={Number(params.alarmPreempt)}
                      disabled={!enabled}
                      onChange={(event) =>
                        setAlarmPriority(
                          'RTC_IT_ALRA',
                          'alarmPreempt',
                          Math.min(15, Math.max(0, Number(event.target.value) || 0)),
                        )
                      }
                    />
                  </label>
                  <label className="rtc-field rtc-small-field">
                    <span>Sub Priority</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={Number(params.alarmSub)}
                      disabled={!enabled}
                      onChange={(event) =>
                        setAlarmPriority(
                          'RTC_IT_ALRA',
                          'alarmSub',
                          Math.min(15, Math.max(0, Number(event.target.value) || 0)),
                        )
                      }
                    />
                  </label>
                </>
              )}
            </div>
          </>
        )}
      </>
    );
  };

  const renderWakeup = () => (
    <>
      <label className="rtc-alarm-toggle">
        <span>Enable Wake Up Timer</span>
        <input
          type="checkbox"
          checked={Boolean(params.wakeupEnable)}
          disabled={!enabled}
          onChange={(event) => setValue('wakeupEnable', event.target.checked)}
        />
      </label>
      {Boolean(params.wakeupEnable) && (
        <>
          <div className="rtc-form-grid">
            <label className="rtc-field">
              <span>Wake Up Clock</span>
              <Dropdown
                value={String(params.wakeupClock)}
                options={[
                  { value: 'ck_rtc_div2', label: 'RTC Clock / 2' },
                  { value: 'ck_rtc_div4', label: 'RTC Clock / 4' },
                  { value: 'ck_rtc_div8', label: 'RTC Clock / 8' },
                  { value: 'ck_rtc_div16', label: 'RTC Clock / 16' },
                  { value: 'ck_spre_16bits', label: 'CK_SPRE (16-bit)' },
                  { value: 'ck_spre_17bits', label: 'CK_SPRE (17-bit)' },
                ]}
                disabled={!enabled}
                onChange={(value) => setValue('wakeupClock', value)}
              />
            </label>
            <label className="rtc-field">
              <span>Wake Up Counter</span>
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.wakeupCounter)}
                disabled={!enabled}
                onChange={(event) => setNumber('wakeupCounter', event.target.value, 0, 0xffff)}
              />
            </label>
          </div>
          <div className="rtc-inline-checks">
            <label className="dma-check">
              <span>Wake Up Interrupt</span>
              <input
                type="checkbox"
                checked={Boolean(params.wakeupInterrupt)}
                disabled={!enabled}
                onChange={(event) => setValue('wakeupInterrupt', event.target.checked)}
              />
            </label>
          </div>
        </>
      )}
      <div className="rtc-card-title" style={{ marginTop: 18 }}>
        Timestamp
      </div>
      <div className="rtc-inline-checks">
        <label className="dma-check">
          <span>Timestamp Enable</span>
          <input
            type="checkbox"
            checked={Boolean(params.timestampEnable)}
            disabled={!enabled}
            onChange={(event) => setValue('timestampEnable', event.target.checked)}
          />
        </label>
        <label className="dma-check">
          <span>Timestamp Interrupt</span>
          <input
            type="checkbox"
            checked={Boolean(params.timestampInterrupt)}
            disabled={!enabled || !params.timestampEnable}
            onChange={(event) => setValue('timestampInterrupt', event.target.checked)}
          />
        </label>
      </div>
    </>
  );

  const renderOutput = () => (
    <>
      <div className="rtc-form-grid">
        <label className="rtc-field">
          <span>RTC Output</span>
          <Dropdown
            value={String(params.output)}
            options={[
              { value: 'disable', label: 'Disable' },
              { value: 'alarmA', label: 'Alarm A' },
              { value: 'alarmB', label: 'Alarm B' },
              { value: 'wakeup', label: 'Wake Up' },
            ]}
            disabled={!enabled}
            onChange={(value) => setValue('output', value)}
          />
        </label>
        <label className="rtc-field">
          <span>Output Polarity</span>
          <Dropdown
            value={String(params.outputPolarity)}
            options={[
              { value: 'high', label: 'High' },
              { value: 'low', label: 'Low' },
            ]}
            disabled={!enabled || params.output === 'disable'}
            onChange={(value) => setValue('outputPolarity', value)}
          />
        </label>
        <label className="rtc-field">
          <span>Calibration Sign</span>
          <Dropdown
            value={String(params.calibrationSign)}
            options={[
              { value: 'positive', label: 'Positive' },
              { value: 'negative', label: 'Negative' },
            ]}
            disabled={!enabled}
            onChange={(value) => setValue('calibrationSign', value)}
          />
        </label>
        <label className="rtc-field">
          <span>Calibration Value</span>
          <input
            type="text"
            inputMode="numeric"
            value={Number(params.calibrationValue)}
            disabled={!enabled}
            onChange={(event) => setNumber('calibrationValue', event.target.value, 0, 127)}
          />
        </label>
      </div>
      <div className="rtc-inline-checks">
        <label className="dma-check">
          <span>Calibration Output</span>
          <input
            type="checkbox"
            checked={Boolean(params.calibrationOutput)}
            disabled={!enabled}
            onChange={(event) => setValue('calibrationOutput', event.target.checked)}
          />
        </label>
      </div>
    </>
  );

  const renderNvic = () => (
    <div className="nvic-table">
      <div className="nvic-head">
        <span>Interrupt</span>
        <span>Enable</span>
        <span>Preemption</span>
        <span>Sub</span>
      </div>
      {displayRtcIrqs.map((irq) => (
        <div className="nvic-row" key={irq.source ?? irq.irq}>
          <span>{irq.name}</span>
          <input
            type="checkbox"
            checked={irq.enabled}
            disabled={!enabled}
            onChange={(event) => updateRtcRow(irq, { enabled: event.target.checked })}
          />
          <input
            type="text"
            value={irq.preempt}
            disabled={!enabled}
            onChange={(event) => updateRtcRow(irq, { preempt: Number(event.target.value) })}
          />
          <input
            type="text"
            value={irq.sub}
            disabled={!enabled}
            onChange={(event) => updateRtcRow(irq, { sub: Number(event.target.value) })}
          />
        </div>
      ))}
    </div>
  );

  const active = sections.find((item) => item.id === section) ?? sections[0]!;

  return (
    <div className="rtc-shell">
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onPeripheral('RTC', event.target.checked ? 'Enabled' : null, { ...params })}
        />
        <span>Enable RTC</span>
        <span className={`rtc-state ${enabled ? 'on' : ''}`}>{enabled ? 'RUNNING' : 'DISABLED'}</span>
      </label>

      {!isF1 && (
        <div className="rtc-summary">
          <div>
            <small>CLOCK</small>
            <b>{String(params.clockSource).toUpperCase()}</b>
            <span>
              {params.clockSource === 'lse'
                ? '32.768 kHz'
                : params.clockSource === 'lsi'
                  ? isF0 || isF1
                    ? '40 kHz'
                    : '32 kHz'
                  : 'HSE'}
            </span>
          </div>
          <div>
            <small>TIME</small>
            <b>
              {String(params.timeHour).padStart(2, '0')}:{String(params.timeMinute).padStart(2, '0')}:
              {String(params.timeSecond).padStart(2, '0')}
            </b>
            <span>{params.hourFormat === '12' ? '12-hour' : '24-hour'}</span>
          </div>
          <div>
            <small>DATE</small>
            <b>
              20{String(params.dateYear).padStart(2, '0')}-{String(params.dateMonth).padStart(2, '0')}-
              {String(params.dateDay).padStart(2, '0')}
            </b>
            <span>weekday {String(params.dateWeekDay)}</span>
          </div>
          <div>
            <small>ALARMS</small>
            <b>{[params.alarmAEnable, ...(isF0 ? [] : [params.alarmBEnable])].filter(Boolean).length} active</b>
            <span>Wakeup {params.wakeupEnable ? 'ON' : 'OFF'}</span>
          </div>
        </div>
      )}

      <div className="rtc-layout">
        <nav className="rtc-nav">
          {sections.map((item) => (
            <button
              key={item.id}
              className={section === item.id ? 'active' : ''}
              onClick={() => setSection(item.id)}
            >
              <span>{item.label}</span>
              {item.meta && <em>{item.meta}</em>}
            </button>
          ))}
        </nav>
        <section className="rtc-panel">
          <header className="rtc-panel-head">
            <div>
              <strong>{active.label}</strong>
              <span>{enabled ? 'RTC enabled' : 'RTC disabled'}</span>
            </div>
            <span className="rtc-panel-badge">{active.meta ?? '—'}</span>
          </header>
          <div className="rtc-panel-body">
            {section === 'clock' && renderClock()}
            {section === 'datetime' && !isF1 && renderDateTime()}
            {section === 'alarmA' &&
              (isF1 ? (
                <>
                  <label className="rtc-alarm-toggle">
                    <span>Enable Alarm</span>
                    <input
                      type="checkbox"
                      checked={Boolean(params.alarmAEnable)}
                      disabled={!enabled}
                      onChange={(event) => setValue('alarmAEnable', event.target.checked)}
                    />
                  </label>
                  <div className="rtc-form-grid">
                    <label className="rtc-field">
                      <span>Alarm Counter Value</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={Number(params.alarmValue ?? 0)}
                        disabled={!enabled || !params.alarmAEnable}
                        onChange={(event) => setNumber('alarmValue', event.target.value, 0, 0xffffffff)}
                      />
                    </label>
                  </div>
                  <div className="rtc-inline-checks">
                    <label className="dma-check">
                      <span>Alarm Interrupt</span>
                      <input
                        type="checkbox"
                        checked={Boolean(params.alarmAInterrupt)}
                        disabled={!enabled || !params.alarmAEnable}
                        onChange={(event) =>
                          setAlarmInterrupt('RTC_IT_ALR', 'alarmAInterrupt', event.target.checked)
                        }
                      />
                    </label>
                    {Boolean(params.alarmAInterrupt) && (
                      <>
                        <label className="rtc-field rtc-small-field">
                          <span>Preemption</span>
                          <input
                            type="text"
                            value={Number(params.alarmPreempt)}
                            disabled={!enabled}
                            onChange={(event) =>
                              setAlarmPriority(
                                'RTC_IT_ALR',
                                'alarmPreempt',
                                Math.min(15, Math.max(0, Number(event.target.value) || 0)),
                              )
                            }
                          />
                        </label>
                        <label className="rtc-field rtc-small-field">
                          <span>Sub Priority</span>
                          <input
                            type="text"
                            value={Number(params.alarmSub)}
                            disabled={!enabled}
                            onChange={(event) =>
                              setAlarmPriority(
                                'RTC_IT_ALR',
                                'alarmSub',
                                Math.min(15, Math.max(0, Number(event.target.value) || 0)),
                              )
                            }
                          />
                        </label>
                      </>
                    )}
                  </div>
                </>
              ) : (
                renderAlarm('A')
              ))}
            {section === 'alarmB' && !isF1 && renderAlarm('B')}
            {section === 'wakeup' && !isF1 && renderWakeup()}
            {section === 'output' && renderOutput()}
            {section === 'nvic' && renderNvic()}
          </div>
        </section>
      </div>
    </div>
  );
}
