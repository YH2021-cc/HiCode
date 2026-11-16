import Dropdown from './Dropdown';
import type { NvicEntry } from '../../../shared/types';
import { INTERRUPT_SOURCES } from '../../../shared/interrupts';

interface Props {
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
      <div className="watchdog-row">
        <span className="uart-label">Hours</span>
        <Dropdown
          value={String(value('Hour'))}
          options={HOURS}
          disabled={!enabled}
          onChange={(next) => setValue(key('Hour'), Number(next))}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Minutes</span>
        <Dropdown
          value={String(value('Minute'))}
          options={MINUTES}
          disabled={!enabled}
          onChange={(next) => setValue(key('Minute'), Number(next))}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Seconds</span>
        <Dropdown
          value={String(value('Second'))}
          options={MINUTES}
          disabled={!enabled}
          onChange={(next) => setValue(key('Second'), Number(next))}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Sub Seconds</span>
        <div className="uart-control">
          <input
            type="text"
            inputMode="numeric"
            value={Number(value('SubSeconds'))}
            disabled={!enabled}
            onChange={(event) => setNumber(key('SubSeconds'), event.target.value, 0, 0x7fff)}
          />
        </div>
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Alarm Mask Date Week day</span>
        <Dropdown
          value={value('MaskDateWeekDay') ? 'enable' : 'disable'}
          options={[
            { value: 'disable', label: 'Disable' },
            { value: 'enable', label: 'Enable' },
          ]}
          disabled={!enabled}
          onChange={(next) => setValue(key('MaskDateWeekDay'), next === 'enable')}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Alarm Mask Hours</span>
        <Dropdown
          value={value('MaskHours') ? 'enable' : 'disable'}
          options={[
            { value: 'disable', label: 'Disable' },
            { value: 'enable', label: 'Enable' },
          ]}
          disabled={!enabled}
          onChange={(next) => setValue(key('MaskHours'), next === 'enable')}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Alarm Mask Minutes</span>
        <Dropdown
          value={value('MaskMinutes') ? 'enable' : 'disable'}
          options={[
            { value: 'disable', label: 'Disable' },
            { value: 'enable', label: 'Enable' },
          ]}
          disabled={!enabled}
          onChange={(next) => setValue(key('MaskMinutes'), next === 'enable')}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Alarm Mask Seconds</span>
        <Dropdown
          value={value('MaskSeconds') ? 'enable' : 'disable'}
          options={[
            { value: 'disable', label: 'Disable' },
            { value: 'enable', label: 'Enable' },
          ]}
          disabled={!enabled}
          onChange={(next) => setValue(key('MaskSeconds'), next === 'enable')}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Alarm Sub Second Mask</span>
        <Dropdown
          value={String(value('SubSecondMask'))}
          options={[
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
          ]}
          disabled={!enabled}
          onChange={(next) => setValue(key('SubSecondMask'), next)}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Alarm Date Week Day Sel</span>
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
      </div>
      <div className="watchdog-row">
        <span className="uart-label">
          {value('DateWeekDaySel') === 'weekday' ? 'Alarm Week Day' : 'Alarm Date'}
        </span>
        <div className="uart-control">
          <input
            type="text"
            inputMode="numeric"
            value={Number(value('Date'))}
            disabled={!enabled}
            onChange={(event) =>
              setNumber(
                key('Date'),
                event.target.value,
                1,
                value('DateWeekDaySel') === 'weekday' ? 7 : 31,
              )
            }
          />
        </div>
      </div>
    </>
  );
}

export default function RtcPanel({ config, family, onPeripheral, onConfig, irqs = [] }: Props) {
  const isF1 = Boolean(family?.startsWith('STM32F1'));
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) =>
    onPeripheral('RTC', 'Enabled', { [key]: value });

  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const rtcIrqs: NvicEntry[] = (INTERRUPT_SOURCES[isF1 ? 'RTC' : 'RTC_F4'] ?? []).map((spec) => {
    const irq = isF1
      ? spec.source === 'RTC_IT_ALR' ? 'RTCAlarm_IRQn' : 'RTC_IRQn'
      : spec.source === 'RTC_IT_WUT' ? 'RTC_WKUP_IRQn' : spec.source === 'RTC_IT_TS' || spec.source === 'RTC_IT_TAMP' ? 'TAMP_STAMP_IRQn' : 'RTC_Alarm_IRQn';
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

  const setRtcIrq = (source: string, patch: Partial<NvicEntry>) => {
    void onConfig?.('RTC', {
      irqs: rtcIrqs.map((row) => (row.source === source ? { ...row, ...patch } : row)),
    });
  };

  const setAlarmInterrupt = (source: string, param: string, enabled: boolean) => {
    setValue(param, enabled);
    setRtcIrq(source, { enabled });
  };

  const setAlarmPriority = (source: string, param: 'alarmPreempt' | 'alarmSub', value: number) => {
    setValue(param, value);
    setRtcIrq(source, param === 'alarmPreempt' ? { preempt: value } : { sub: value });
  };
  const updateRtcRow = (irq: NvicEntry, patch: Partial<NvicEntry>) => {
    void onConfig?.('RTC', {
      irqs: rtcIrqs.map((row) => (row.source === irq.source ? { ...row, ...patch } : row)),
    });
    if (irq.source === 'RTC_IT_ALR' || irq.source === 'RTC_IT_ALRA') {
      if (patch.enabled !== undefined) setValue('alarmAInterrupt', patch.enabled);
      if (patch.preempt !== undefined) setValue('alarmPreempt', patch.preempt);
      if (patch.sub !== undefined) setValue('alarmSub', patch.sub);
    } else if (irq.source === 'RTC_IT_ALRB') {
      if (patch.enabled !== undefined) setValue('alarmBInterrupt', patch.enabled);
    }
  };


  return (
    <div className="adc-config">
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) =>
            onPeripheral('RTC', event.target.checked ? 'Enabled' : null, { ...params })
          }
        />
        <span>Enable RTC</span>
      </label>

      <div className="adc-group-title">Clock Configuration</div>
      <div className="watchdog-row">
        <span className="uart-label">Clock Source</span>
        <Dropdown
          value={String(params.clockSource)}
          options={[
            { value: 'lse', label: 'LSE' },
            { value: 'lsi', label: 'LSI' },
            { value: 'hse', label: 'HSE' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('clockSource', value)}
        />
      </div>
      {!isF1 && (
        <div className="watchdog-row">
          <span className="uart-label">Hour Format</span>
          <Dropdown
            value={String(params.hourFormat)}
            options={[
              { value: '24', label: '24 Hour' },
              { value: '12', label: '12 Hour' },
            ]}
            disabled={!enabled}
            onChange={(value) => setValue('hourFormat', value)}
          />
        </div>
      )}
      {isF1 ? (
        <div className="watchdog-row">
          <span className="uart-label">Prescaler (20-bit PRL)</span>
          <div className="uart-control">
            <input
              type="text"
              inputMode="numeric"
              value={Number(params.prescaler ?? 32767)}
              disabled={!enabled}
              onChange={(event) => setNumber('prescaler', event.target.value, 0, 0xfffff)}
            />
          </div>
        </div>
      ) : (
        <>
          <div className="watchdog-row">
            <span className="uart-label">Asynchronous Prescaler</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.asyncPrescaler)}
                disabled={!enabled}
                onChange={(event) => setNumber('asyncPrescaler', event.target.value, 0, 0x7f)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Synchronous Prescaler</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.syncPrescaler)}
                disabled={!enabled}
                onChange={(event) => setNumber('syncPrescaler', event.target.value, 0, 0x7fff)}
              />
            </div>
          </div>
        </>
      )}

      {!isF1 && (
        <>
          <div className="adc-group-title">Time and Date</div>
      <div className="watchdog-row">
        <span className="uart-label">Data Format</span>
        <Dropdown
          value={String(params.dataFormat)}
          options={[
            { value: 'bcd', label: 'BCD data format' },
            { value: 'bin', label: 'Binary data format' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('dataFormat', value)}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Time</span>
        <div className="uart-control rtc-inline">
          <Dropdown
            value={String(params.timeHour)}
            options={HOURS}
            disabled={!enabled}
            onChange={(value) => setValue('timeHour', Number(value))}
          />
          <span>:</span>
          <Dropdown
            value={String(params.timeMinute)}
            options={MINUTES}
            disabled={!enabled}
            onChange={(value) => setValue('timeMinute', Number(value))}
          />
          <span>:</span>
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
      <div className="watchdog-row">
        <span className="uart-label">Date (YY-MM-DD)</span>
        <div className="uart-control rtc-inline">
          <span className="rtc-field-tag">YY</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="YY"
            value={Number(params.dateYear)}
            disabled={!enabled}
            onChange={(event) => setNumber('dateYear', event.target.value, 0, 99)}
          />
          <span>-</span>
          <span className="rtc-field-tag">MM</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="MM"
            value={Number(params.dateMonth)}
            disabled={!enabled}
            onChange={(event) => setNumber('dateMonth', event.target.value, 1, 12)}
          />
          <span>-</span>
          <span className="rtc-field-tag">DD</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="DD"
            value={Number(params.dateDay)}
            disabled={!enabled}
            onChange={(event) => setNumber('dateDay', event.target.value, 1, 31)}
          />
          <span className="rtc-field-tag">Weekday</span>
          <Dropdown
            value={String(params.dateWeekDay)}
            options={[
              { value: '1', label: 'Monday' },
              { value: '2', label: 'Tuesday' },
              { value: '3', label: 'Wednesday' },
              { value: '4', label: 'Thursday' },
              { value: '5', label: 'Friday' },
              { value: '6', label: 'Saturday' },
              { value: '7', label: 'Sunday' },
            ]}
            disabled={!enabled}
            onChange={(value) => setValue('dateWeekDay', Number(value))}
          />
        </div>
      </div>

        </>
      )}

      {!isF1 && (
        <>
          <div className="adc-group-title">Alarm A</div>
      <div className="watchdog-row">
        <span className="uart-label">Enable Alarm A</span>
        <div className="uart-control">
          <input
            type="checkbox"
            checked={Boolean(params.alarmAEnable)}
            disabled={!enabled}
            onChange={(event) => setValue('alarmAEnable', event.target.checked)}
          />
        </div>
      </div>
      {Boolean(params.alarmAEnable) && (
        <>
          <AlarmFields
            prefix="alarmA"
            params={params}
            enabled={enabled}
            setValue={setValue}
            setNumber={setNumber}
          />
          <div className="watchdog-row">
            <span className="uart-label">Alarm A Interrupt</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.alarmAInterrupt)}
                disabled={!enabled}
                onChange={(event) => setAlarmInterrupt(isF1 ? 'RTC_IT_ALR' : 'RTC_IT_ALRA', 'alarmAInterrupt', event.target.checked)}
              />
            </div>
          </div>
        </>
      )}

      <div className="adc-group-title">Alarm B</div>
      <div className="watchdog-row">
        <span className="uart-label">Enable Alarm B</span>
        <div className="uart-control">
          <input
            type="checkbox"
            checked={Boolean(params.alarmBEnable)}
            disabled={!enabled}
            onChange={(event) => setValue('alarmBEnable', event.target.checked)}
          />
        </div>
      </div>
      {Boolean(params.alarmBEnable) && (
        <>
          <AlarmFields
            prefix="alarmB"
            params={params}
            enabled={enabled}
            setValue={setValue}
            setNumber={setNumber}
          />
          <div className="watchdog-row">
            <span className="uart-label">Alarm B Interrupt</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.alarmBInterrupt)}
                disabled={!enabled}
                onChange={(event) => setAlarmInterrupt('RTC_IT_ALRB', 'alarmBInterrupt', event.target.checked)}
              />
            </div>
          </div>
        </>
      )}

        </>
      )}

      {isF1 && (
        <>
          <div className="adc-group-title">Alarm</div>
          <div className="watchdog-row">
            <span className="uart-label">Enable Alarm</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.alarmAEnable)}
                disabled={!enabled}
                onChange={(event) => setValue('alarmAEnable', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Alarm Counter Value</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.alarmValue ?? 0)}
                disabled={!enabled || !params.alarmAEnable}
                onChange={(event) => setNumber('alarmValue', event.target.value, 0, 0xffffffff)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Alarm Interrupt</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.alarmAInterrupt)}
                disabled={!enabled || !params.alarmAEnable}
                onChange={(event) => setAlarmInterrupt(isF1 ? 'RTC_IT_ALR' : 'RTC_IT_ALRA', 'alarmAInterrupt', event.target.checked)}
              />
            </div>
          </div>
          {isF1 && Boolean(params.alarmAInterrupt) && (
            <>
              <div className="watchdog-row">
                <span className="uart-label">Alarm Preemption Priority</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.alarmPreempt)}
                    disabled={!enabled}
                    onChange={(event) => setAlarmPriority('RTC_IT_ALR', 'alarmPreempt', Math.min(15, Math.max(0, Number(event.target.value) || 0)))}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Alarm Sub Priority</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.alarmSub)}
                    disabled={!enabled}
                    onChange={(event) => setAlarmPriority('RTC_IT_ALR', 'alarmSub', Math.min(15, Math.max(0, Number(event.target.value) || 0)))}
                  />
                </div>
              </div>
            </>
          )}
        </>
      )}

      {!isF1 && (
        <>
      <div className="adc-group-title">Wake Up Timer</div>
      <div className="watchdog-row">
        <span className="uart-label">Enable Wake Up</span>
        <div className="uart-control">
          <input
            type="checkbox"
            checked={Boolean(params.wakeupEnable)}
            disabled={!enabled}
            onChange={(event) => setValue('wakeupEnable', event.target.checked)}
          />
        </div>
      </div>
      {Boolean(params.wakeupEnable) && (
        <>
          <div className="watchdog-row">
            <span className="uart-label">Wake Up Clock</span>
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
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Wake Up Counter</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.wakeupCounter)}
                disabled={!enabled}
                onChange={(event) => setNumber('wakeupCounter', event.target.value, 0, 0xffff)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Wake Up Interrupt</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.wakeupInterrupt)}
                disabled={!enabled}
                onChange={(event) => setValue('wakeupInterrupt', event.target.checked)}
              />
            </div>
          </div>
        </>
      )}

      {!isF1 && (
        <>
          <div className="adc-group-title">Timestamp</div>
          <div className="watchdog-row">
            <span className="uart-label">Timestamp Enable</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.timestampEnable)}
                disabled={!enabled}
                onChange={(event) => setValue('timestampEnable', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Timestamp Interrupt</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.timestampInterrupt)}
                disabled={!enabled || !params.timestampEnable}
                onChange={(event) => setValue('timestampInterrupt', event.target.checked)}
              />
            </div>
          </div>
        </>
      )}

      <div className="adc-group-title">Output and Calibration</div>
      <div className="watchdog-row">
        <span className="uart-label">RTC Output</span>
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
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Output Polarity</span>
        <Dropdown
          value={String(params.outputPolarity)}
          options={[
            { value: 'high', label: 'High' },
            { value: 'low', label: 'Low' },
          ]}
          disabled={!enabled || params.output === 'disable'}
          onChange={(value) => setValue('outputPolarity', value)}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Calibration Sign</span>
        <Dropdown
          value={String(params.calibrationSign)}
          options={[
            { value: 'positive', label: 'Positive' },
            { value: 'negative', label: 'Negative' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('calibrationSign', value)}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Calibration Value</span>
        <div className="uart-control">
          <input
            type="text"
            inputMode="numeric"
            value={Number(params.calibrationValue)}
            disabled={!enabled}
            onChange={(event) => setNumber('calibrationValue', event.target.value, 0, 127)}
          />
        </div>
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Calibration Output</span>
        <div className="uart-control">
          <input
            type="checkbox"
            checked={Boolean(params.calibrationOutput)}
            disabled={!enabled}
            onChange={(event) => setValue('calibrationOutput', event.target.checked)}
          />
        </div>
      </div>
        </>
      )}
      <div className="adc-group-title">NVIC Settings</div>
      <div className="nvic-table">
        <div className="nvic-head">
          <span>NVIC Interrupt Table</span>
          <span>Enable</span>
          <span>Preemption Priority</span>
          <span>Sub Priority</span>
        </div>
        {rtcIrqs.map((irq) => (
          <div className="nvic-row" key={irq.source ?? irq.irq}>
            <span>{irq.name}</span>
            <input type="checkbox" checked={irq.enabled} disabled={!enabled} onChange={(event) => updateRtcRow(irq, { enabled: event.target.checked })} />
            <input type="text" value={irq.preempt} disabled={!enabled} onChange={(event) => updateRtcRow(irq, { preempt: Number(event.target.value) })} />
            <input type="text" value={irq.sub} disabled={!enabled} onChange={(event) => updateRtcRow(irq, { sub: Number(event.target.value) })} />
          </div>
        ))}
      </div>
    </div>
  );
}
