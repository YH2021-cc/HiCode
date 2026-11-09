import { useState } from 'react';
import type { GuiPin } from '../../../shared/types';
import Dropdown from './Dropdown';
import HelpTip from './HelpTip';

export type DebugMode = 'none' | 'swd' | 'jtag4' | 'jtag5' | 'trace';

interface Props {
  debug: DebugMode;
  pins: GuiPin[];
  onChange: (debug: DebugMode) => void;
}

const SIGNALS: Record<Exclude<DebugMode, 'none'>, string[]> = {
  swd: ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK'],
  jtag4: ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK', 'SYS_JTDI', 'SYS_JTDO-TRACESWO'],
  jtag5: ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK', 'SYS_JTDI', 'SYS_JTDO-TRACESWO', 'SYS_NJTRST'],
  trace: ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK', 'SYS_JTDO-TRACESWO'],
};

export default function DebugConfig({ debug, pins, onChange }: Props) {
  const [pending, setPending] = useState<DebugMode | null>(null);
  const needed = debug === 'none' ? [] : SIGNALS[debug];
  const preview = needed.length > 0 ? needed : SIGNALS.swd;
  return (
    <div className="debug-config">
      <div className="cfg-head">
        <strong>Debug</strong>
        <span className="badge">System Core</span>
      </div>
      <p className="hint">选择调试接口后会自动占用对应调试引脚；切换到其它模式会释放不再使用的调试引脚。</p>
      <HelpTip
        label="Debug"
        tip="STM32 的调试接口：Serial Wire 使用 SWDIO/SWCLK；JTAG 4/5 引脚使用 JTMS/JTCK/JTDI/JTDO，5 针额外使用 NJTRST；Trace 增加 TRACESWO。"
      >
        <Dropdown
          value={debug}
          options={[
            { value: 'none', label: 'No Debug', description: '不占用任何调试引脚，释放 SWD/JTAG/Trace' },
            { value: 'swd', label: 'Serial Wire', description: 'Serial Wire：SWDIO + SWCLK，最常用的两线调试' },
            { value: 'jtag4', label: 'JTAG (4 pins)', description: 'JTAG 4 针：JTMS/JTCK/JTDI/JTDO' },
            { value: 'jtag5', label: 'JTAG (5 pins)', description: 'JTAG 5 针：在 4 针基础上增加 NJTRST' },
            { value: 'trace', label: 'Trace Asynchronous Sw', description: 'SWD + TRACESWO 异步跟踪输出' },
          ]}
          onChange={(value) => setPending(value as DebugMode)}
        />
      </HelpTip>
      <p className="note">调试接口只配置 GPIO 复用引脚，不生成额外 SPL 初始化代码。</p>
      {pending && (
        <div className="debug-confirm-backdrop">
          <div className="debug-confirm">
            <h4>切换调试接口？</h4>
            <p>切换后会释放当前调试引脚并重新分配新接口所需引脚。PA13/PA14 被释放后 SWD 将失效。</p>
            <div className="debug-confirm-actions">
              <button className="btn" onClick={() => setPending(null)}>取消</button>
              <button className="btn primary" onClick={() => { onChange(pending); setPending(null); }}>确认切换</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
