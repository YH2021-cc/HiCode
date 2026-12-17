import { Icon } from './PackageDrawing';
import { routes } from '../../../shared/pinRoutes';
import type { GuiState } from '../../../shared/types';
type Props = {
  state: GuiState;
  k: string;
  onAssign: (pin: string, signal: string | null) => void;
  choose: (name: string) => void;
};
export function Choices({ state, k, onAssign, choose }: Props) {
  const { options, missing } = routes(state, k);
  return (
    <div className="route-choices">
      {missing.length > 0 && <div className="missing">待分配 · {missing.join('、')}</div>}
      {options.length > 0 ? (
        <>
          <h4>候选引脚</h4>
          {options.map(({ p, x }) => (
            <button
              key={p.name + x}
              disabled={!!p.signal || !!p.extiMode}
              onClick={() => {
                onAssign(p.name, x);
                choose(p.name);
              }}
            >
              <b>{p.name}</b>
              <span>
                {x}
                {(p.signal || p.extiMode) && <small>已占用 · {p.signal || 'EXTI'}</small>}
              </span>
              <Icon n={p.signal ? 'pin' : 'plus'} s={14} />
            </button>
          ))}
        </>
      ) : missing.length ? (
        <p>当前封装没有匹配的空闲引脚。</p>
      ) : null}
    </div>
  );
}
export function Empty({
  state,
  k,
  enabled,
  open,
  onAssign,
  choose,
}: Props & { enabled: boolean; open: (id: string) => void }) {
  const { options, missing } = routes(state, k);
  const name = k === 'Debug' ? 'SYS' : k;
  return (
    <aside className="pin-panel blank-pin">
      <div className="bar">
        <h3>引脚配置</h3>
        <span className="grow" />
        <small>{state.project.packageName}</small>
      </div>
      <div className="scroll details" key={k}>
        <div className="row heading">
          <div className="square">
            <Icon n="pin" s={22} />
          </div>
          <div>
            <h2>{name}</h2>
            <small>{!enabled ? '未启用' : options.length || missing.length ? '未分配引脚' : '已启用'}</small>
          </div>
        </div>
        <hr />
        <p>
          {!enabled
            ? '打开左侧 ' + name + ' 开关后，可在这里配置引脚。'
            : options.length
              ? '选择空闲引脚分配信号，已占用的引脚会保留原有功能。'
              : missing.length
                ? '请检查引脚占用和封装支持情况。'
                : k === 'EXTI'
                  ? '请在下方配置中选择中断线与 GPIO 引脚。'
                  : '当前配置无需分配外部引脚。'}
        </p>
        {enabled && <Choices {...{ state, k, onAssign, choose }} />}
      </div>
      <div className="bottom">
        <button className="primary" disabled={!enabled} onClick={() => open(k)}>
          <Icon n="sliders" />
          配置 {name}
          <Icon n="arrow" />
        </button>
      </div>
    </aside>
  );
}
