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
  const setTick = (patch: Partial<NonNullable<GuiState['sys']['systick']>>) =>
    onSys({ systick: { ...tick, ...patch } });

  return (
    <div className="uart-config">
      <div className="cfg-head">
        <strong>SysTick</strong>
        <span className="badge">System Core</span>
      </div>
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => void setTick({ enabled: event.target.checked })}
        />
        <span>Enable SysTick</span>
      </label>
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
      <p className="hint">
        开启后生成 Core/Inc/mg_delay.h 与 Core/Src/mg_delay.c，提供轮询式 MG_DelayUs / MG_DelayMs。
      </p>
      <p className="hint">
        SysTick 在 MG_System_Init 中初始化，中断服务函数位于 mg_system_config.c。
      </p>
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
          disabled={busy || !enabled}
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
          disabled={busy || !enabled}
          onChange={(event) => void setTick({ sub: Math.max(0, Math.min(15, Number(event.target.value) || 0)) })}
        />
      </div>
    </div>
  );
}
