import PropertyPanel from './PropertyPanel';
import type { GuiState } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  state: GuiState;
  busy: boolean;
  onSys: (patch: Partial<import('../../../shared/types').SysConfig>) => void | Promise<void>;
}

export default function SysTickConfig({ state, busy, onSys }: Props) {
  const tick = state.sys.systick ?? {};
  const enabled = tick.enabled === true;
  const freq = Number(tick.freq) || 1000;
  const interrupt = tick.interrupt === true;
  const setTick = (patch: Partial<NonNullable<GuiState['sys']['systick']>>) =>
    onSys({ systick: { ...tick, ...patch } });
  const setEnabled = (next: boolean) => {
    if (!next) {
      onSys({ systick: { enabled: false, freq: 1000, preempt: 0, sub: 0, delay: false, interrupt: false } });
      return;
    }
    onSys({ systick: { ...tick, enabled: true } });
  };

  return (
    <PropertyPanel className="uart-config">
      <div className="cfg-head">
        <strong>SysTick</strong>
        <span className="badge">System Core</span>
      </div>
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => void setEnabled(event.target.checked)}
        />
        <span>Enable SysTick</span>
      </label>
      <div className="watchdog-row">
        <span className="uart-label">Interrupt</span>
        <button
          type="button"
          role="switch"
          aria-checked={interrupt}
          aria-label="SysTick 中断"
          className={`update-switch ${interrupt ? 'on' : ''}`}
          disabled={busy || !enabled}
          onClick={() => void setTick({ interrupt: !interrupt })}
        >
          <i />
        </button>
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Generate Delay Files</span>
        <button
          type="button"
          role="switch"
          aria-checked={tick.delay === true}
          aria-label="生成 mg_delay 文件"
          className={`update-switch ${tick.delay ? 'on' : ''}`}
          disabled={busy || !enabled}
          onClick={() => void setTick({ delay: !tick.delay })}
        >
          <i />
        </button>
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Tick frequency</span>
        <Dropdown
          value={String(freq)}
          options={[
            { value: '100', label: '100 Hz (10 ms)' },
            { value: '1000', label: '1000 Hz (1 ms)' },
            { value: '10000', label: '10000 Hz (100 us)' },
          ]}
          disabled={busy || !enabled}
          onChange={(value) => void setTick({ freq: Number(value) })}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Preemption priority</span>
        <input
          type="number"
          min={0}
          max={15}
          value={tick.preempt ?? 0}
          disabled={busy || !enabled || !interrupt}
          onChange={(event) => void setTick({ preempt: Math.max(0, Math.min(15, Number(event.target.value) || 0)) })}
        />
      </div>
      <div className="watchdog-row">
        <span className="uart-label">Sub priority</span>
        <input
          type="number"
          min={0}
          max={15}
          value={tick.sub ?? 0}
          disabled={busy || !enabled || !interrupt}
          onChange={(event) => void setTick({ sub: Math.max(0, Math.min(15, Number(event.target.value) || 0)) })}
        />
      </div>
    </PropertyPanel>
  );
}
