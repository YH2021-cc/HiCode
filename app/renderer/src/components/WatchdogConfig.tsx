import PropertyPanel from './PropertyPanel';
import BooleanField from './BooleanField';
import Dropdown from './Dropdown';

interface Props {
  kind: 'IWDG' | 'WWDG';
  config?: { mode?: string; params?: Record<string, unknown> };
  family: string;
  pclk1: number;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
}

const IWDG_PRESCALERS = [
  { value: '4', label: '4' },
  { value: '8', label: '8' },
  { value: '16', label: '16' },
  { value: '32', label: '32' },
  { value: '64', label: '64' },
  { value: '128', label: '128' },
  { value: '256', label: '256' },
];

const WWDG_PRESCALERS = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '4', label: '4' },
  { value: '8', label: '8' },
];

const IWDG_DEFAULTS = { prescaler: '4', reload: 4095 };
const WWDG_DEFAULTS = { prescaler: '1', window: 80, counter: 127, ewi: false, ewiPreempt: 0, ewiSub: 0 };

const hex = (value: number) => `0x${value.toString(16).toUpperCase()}`;

export default function WatchdogConfig({ kind, config, family, pclk1, onPeripheral }: Props) {
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = {
    ...(kind === 'IWDG' ? IWDG_DEFAULTS : WWDG_DEFAULTS),
    ...(config?.params ?? {}),
  };
  const setValue = (key: string, value: unknown) => onPeripheral(kind, 'Enabled', { [key]: value });

  const isF4 = family.startsWith('STM32F4');
  const lsi = isF4 ? 32000 : 40000;

  const iwdgPrescaler = Number(params.prescaler) || 4;
  const iwdgReload = Number(params.reload ?? 4095);
  const iwdgTimeout = (iwdgPrescaler * (iwdgReload + 1) * 1000) / lsi;

  const wwdgPrescaler = Number(params.prescaler) || 1;
  const wwdgWindow = Number(params.window) || 80;
  const wwdgCounter = Number(params.counter) || 127;
  const wwdgEwi = Boolean(params.ewi);
  const wwdgTimeout = (4096 * wwdgPrescaler * Math.max(0, wwdgCounter - 63) * 1000) / pclk1;

  const iwdgWarning = iwdgReload < 1 || iwdgReload > 4095 ? 'Reload 必须在 1..4095 范围内。' : '';

  const wwdgWarning =
    wwdgCounter < 64 || wwdgCounter > 127
      ? 'Counter 必须在 0x40..0x7F 范围内。'
      : wwdgWindow < 64 || wwdgWindow > 127
        ? 'Window 必须在 0x40..0x7F 范围内。'
        : wwdgWindow > wwdgCounter
          ? 'Window 大于 Counter，窗口保护不会生效。'
          : '';

  return (
    <PropertyPanel className="watchdog-config">
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onPeripheral(kind, e.target.checked ? 'Enabled' : null, { ...params })}
        />
        <span>Enable {kind}</span>
      </label>

      <div className="kv">
        <span>Clock</span>
        <span>
          {kind === 'IWDG'
            ? `LSI ${(lsi / 1000).toFixed(1)} kHz (${isF4 ? 'F4' : family.startsWith('STM32F0') ? 'F0' : 'F1'})`
            : `PCLK1 ${(pclk1 / 1e6).toFixed(1)} MHz`}
        </span>
      </div>

      {kind === 'IWDG' ? (
        <>
          <div className="watchdog-row">
            <span className="uart-label">Prescaler</span>
            <Dropdown
              value={String(params.prescaler)}
              options={IWDG_PRESCALERS}
              context="IWDG Prescaler"
              disabled={!enabled}
              onChange={(value) => setValue('prescaler', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Reload (12-bit)</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={iwdgReload}
                disabled={!enabled}
                onChange={(e) => setValue('reload', Number(e.target.value))}
              />
              <small>{hex(iwdgReload)}</small>
            </div>
          </div>
          {family.startsWith('STM32F0') && <div className="watchdog-row">
            <span className="uart-label" title="计数器低于窗口值后才允许喂狗，4095 表示关闭窗口限制">Window (12-bit)</span>
            <div className="uart-control"><input type="number" min={0} max={4095}
              value={Number(params.window ?? 4095)} disabled={!enabled}
              onChange={e => setValue('window', Math.min(4095, Math.max(0, Number(e.target.value))))} /></div>
          </div>}
          <div className="kv">
            <span>Timeout</span>
            <strong>{iwdgTimeout.toFixed(2)} ms</strong>
          </div>
          {iwdgWarning && <p className="note">{iwdgWarning}</p>}
        </>
      ) : (
        <>
          <div className="watchdog-row">
            <span className="uart-label">Prescaler</span>
            <Dropdown
              value={String(params.prescaler)}
              options={WWDG_PRESCALERS}
              context="WWDG Prescaler"
              disabled={!enabled}
              onChange={(value) => setValue('prescaler', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Window (0x40..0x7F)</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={wwdgWindow}
                disabled={!enabled}
                onChange={(e) => setValue('window', Number(e.target.value))}
              />
              <small>{hex(wwdgWindow)}</small>
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Counter (0x40..0x7F)</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={wwdgCounter}
                disabled={!enabled}
                onChange={(e) => setValue('counter', Number(e.target.value))}
              />
              <small>{hex(wwdgCounter)}</small>
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Early Wakeup Interrupt</span>
            <div className="uart-control">
              <BooleanField
                checked={wwdgEwi}
                disabled={!enabled}
                onChange={(nextChecked) => setValue('ewi', nextChecked)}
              />
            </div>
          </div>
          {wwdgEwi && (
            <>
              <div className="watchdog-row">
                <span className="uart-label">Preemption Priority</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.ewiPreempt) || 0}
                    disabled={!enabled}
                    onChange={(e) => setValue('ewiPreempt', Number(e.target.value))}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Sub Priority</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.ewiSub) || 0}
                    disabled={!enabled}
                    onChange={(e) => setValue('ewiSub', Number(e.target.value))}
                  />
                </div>
              </div>
            </>
          )}
          <div className="kv">
            <span>Timeout (4096 × prescaler × (counter − 0x3F) / PCLK1)</span>
            <span>{wwdgTimeout.toFixed(2)} ms</span>
          </div>
          {wwdgWarning && <p className="note">{wwdgWarning}</p>}
        </>
      )}
    </PropertyPanel>
  );
}
