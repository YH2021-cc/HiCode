import { useMemo } from 'react';
import type { GuiPin, GuiState } from '../../../shared/types';
import Dropdown from './Dropdown';
import HelpTip from './HelpTip';

interface Props {
  state: GuiState;
  family?: string;
  busy: boolean;
  onAssign: (pin: string, signal: string | null) => void | Promise<void>;
  onPinConfig: (
    pin: string,
    patch: {
      extiLine?: number;
      extiMode?: 'interrupt' | 'event';
      extiEdge?: 'rising' | 'falling' | 'both';
    },
  ) => void;
}

export default function ExtiConfig({ state, family = 'STM32F4', busy, onAssign, onPinConfig }: Props) {
  const isF4 = family.startsWith('STM32F4');
  const configured = useMemo(() => {
    const map = new Map<number, GuiPin>();
    for (const pin of state.pins) {
      if (pin.extiLine !== undefined && pin.extiMode) map.set(pin.extiLine, pin);
    }
    return map;
  }, [state.pins]);

  const setLine = async (
    line: number,
    pin: GuiPin | null,
    mode: 'interrupt' | 'event',
    edge: 'rising' | 'falling' | 'both',
  ) => {
    const previous = configured.get(line);
    if (previous && previous.name !== pin?.name) {
      await onAssign(previous.name, null);
    }
    if (!pin) return;
    if (!pin.signal) await onAssign(pin.name, 'GPIO_Input');
    onPinConfig(pin.name, { extiLine: line, extiMode: mode, extiEdge: edge });
  };

  return (
    <div className="exti-config">
      <div className="cfg-head">
        <strong>外部中断 EXTI</strong>
        <span className="badge">System Core</span>
      </div>
      <p className="hint">
        {isF4
          ? 'F4 使用 SYSCFG_EXTICR 把 EXTI0–15 映射到 GPIO，不存在 AFIO；EXTI16–22 为内部唤醒/系统事件。'
          : 'F1 使用 AFIO 把 EXTI0–15 映射到 GPIO。'}{' '}
        每个 EXTI 线只能选择一个带 GPIO 功能的引脚，切换引脚会自动释放原引脚。
      </p>
      <div className="exti-table">
        <div className="exti-head">
          <span>EXTI Line</span>
          <span>GPIO Pin</span>
          <span>Mode</span>
          <span>Trigger</span>
        </div>
        {Array.from({ length: 16 }, (_, line) => {
          const active = configured.get(line);
          const candidates = state.pins.filter((pin) => {
            if (pin.index !== line) return false;
            if (pin.extiLine !== undefined && pin.extiLine !== line) return false;
            return true;
          });
          const mode = active?.extiMode ?? 'disable';
          const edge = active?.extiEdge ?? 'rising';
          return (
            <div className="exti-row" key={line}>
              <span className="exti-line">EXTI{line}</span>
              <Dropdown
                value={active?.name ?? ''}
                options={[
                  {
                    value: '',
                    label: candidates.length ? '未选择' : '无可用引脚',
                    description: candidates.length
                      ? '不把该 EXTI 线分配给任何引脚'
                      : '当前封装没有可映射到该线的已分配引脚',
                  },
                  ...candidates.map((pin) => ({
                    value: pin.name,
                    label: `${pin.name}${pin.signal ? ` · ${pin.signal}` : ' · 空闲'}`,
                    description: pin.signal
                      ? `把 ${pin.name} 映射到 EXTI${line}，当前信号 ${pin.signal}`
                      : `把空闲引脚 ${pin.name} 设为 GPIO 输入并映射到 EXTI${line}`,
                  })),
                ]}
                disabled={busy || candidates.length === 0}
                onChange={(name) => {
                  const pin = candidates.find((item) => item.name === name) ?? null;
                  if (!pin) {
                    if (active) void onAssign(active.name, null);
                    return;
                  }
                  void setLine(line, pin, mode === 'disable' ? 'interrupt' : mode, edge);
                }}
              />
              <Dropdown
                value={mode}
                options={[
                  { value: 'disable', label: 'Disable', description: '关闭该 EXTI 线，不产生中断或事件' },
                  { value: 'interrupt', label: 'Interrupt', description: '边沿触发后进入 EXTI 中断服务函数' },
                  { value: 'event', label: 'Event', description: '边沿触发后产生事件，不进入中断' },
                ]}
                disabled={busy || !active}
                onChange={(value) => {
                  if (!active) return;
                  if (value === 'disable') {
                    void onAssign(active.name, null);
                  } else {
                    onPinConfig(active.name, {
                      extiLine: line,
                      extiMode: value as 'interrupt' | 'event',
                      extiEdge: edge,
                    });
                  }
                }}
              />
              <Dropdown
                value={edge}
                options={[
                  { value: 'rising', label: 'Rising edge', description: '上升沿触发' },
                  { value: 'falling', label: 'Falling edge', description: '下降沿触发' },
                  { value: 'both', label: 'Both edges', description: '上升沿和下降沿都触发' },
                ]}
                disabled={busy || !active || mode === 'disable'}
                onChange={(value) => {
                  if (active)
                    onPinConfig(active.name, {
                      extiLine: line,
                      extiMode: mode as 'interrupt' | 'event',
                      extiEdge: value as 'rising' | 'falling' | 'both',
                    });
                }}
              />
            </div>
          );
        })}
      </div>
      <HelpTip
        label="中断优先级"
        tip="EXTI 的 NVIC 抢占/子优先级在 NVIC 页面统一配置；这里只管理中断线、引脚、模式和边沿。"
      />
    </div>
  );
}
