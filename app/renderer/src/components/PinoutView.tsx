import type { GuiPin } from '../../../shared/types';

interface Props {
  pins: GuiPin[];
  selected: string | null;
  onSelect: (name: string) => void;
}

const MODE_LABEL: Record<string, string> = {
  'gpio-out': 'GPIO 输出',
  'gpio-in': 'GPIO 输入',
  analog: '模拟',
  af: '复用',
  unused: '未分配',
};

export default function PinoutView({ pins, selected, onSelect }: Props) {
  const ports = [...new Set(pins.map((p) => p.port))].sort();
  const signalCount = new Map<string, number>();
  for (const p of pins) {
    if (p.signal && !p.signal.startsWith('GPIO_')) {
      signalCount.set(p.signal, (signalCount.get(p.signal) ?? 0) + 1);
    }
  }
  const conflict = new Set(
    [...signalCount.entries()].filter(([, n]) => n > 1).map(([signal]) => signal),
  );

  return (
    <div>
      <div className="pinout-head">
        <span>
          逻辑引脚矩阵 · {ports.length} 个端口 · {pins.length} 个 IO
        </span>
        <div className="legend">
          <span>
            <i style={{ background: '#1d4e73' }} /> 复用
          </span>
          <span>
            <i style={{ background: '#1f6049' }} /> GPIO
          </span>
          <span>
            <i style={{ background: '#47306e' }} /> 模拟
          </span>
          <span>
            <i style={{ background: '#b91c1c' }} /> 冲突
          </span>
        </div>
      </div>

      {ports.map((port) => (
        <div className="port-row" key={port}>
          <div className="port-label">P{port}</div>
          {pins
            .filter((p) => p.port === port)
            .sort((a, b) => a.index - b.index)
            .map((p) => {
              const isConflict = p.signal ? conflict.has(p.signal) : false;
              const cls = [
                'pin',
                p.mode,
                p.name === selected ? 'selected' : '',
                isConflict ? 'conflict' : '',
              ]
                .filter(Boolean)
                .join(' ');
              const title = [
                p.name,
                p.label ? `标签 ${p.label}` : '',
                p.signal ?? '未分配',
                p.af ? `复用 ${p.af}` : '',
                MODE_LABEL[p.mode] ?? '',
              ]
                .filter(Boolean)
                .join(' · ');
              const pinText = p.label?.trim() || shortSignal(p.signal);
              return (
                <button className={cls} key={p.name} title={title} onClick={() => onSelect(p.name)}>
                  <span className="num">{p.name}</span>
                  <span className="sig">{pinText}</span>
                </button>
              );
            })}
        </div>
      ))}

      <p className="hint">
        点击引脚查看可用功能；在右侧选择功能即可重新分配。当前器件包为 partial：按端口逻辑分组，物理封装引脚号待补全。
      </p>
    </div>
  );
}

function shortSignal(signal: string | null): string {
  if (!signal) return '';
  if (signal === 'GPIO_Output') return 'OUT';
  if (signal === 'GPIO_Input') return 'IN';
  if (signal === 'GPIO_Analog') return 'AIN';
  return signal.replace('USART', 'U').replace('TIM', 'T').replace('SPI', 'S');
}
