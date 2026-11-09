import type { GuiDiagnostic, GuiPin } from '../../../shared/types';

interface Props {
  pin: GuiPin | null;
  diagnostics: GuiDiagnostic[];
  outputDir: string;
  deviceId: string;
  packageName: string;
  coverage: string;
  busy: boolean;
  onAssign: (signal: string | null) => void;
}

export default function Inspector({
  pin,
  diagnostics,
  outputDir,
  deviceId,
  packageName,
  coverage,
  busy,
  onAssign,
}: Props) {
  const errors = diagnostics.filter((d) => d.severity === 'error').length;

  return (
    <aside className="inspector">
      {pin ? (
        <>
          <div className="insp-title">
            <h2>{pin.name}</h2>
            <span className="chip">{pin.af ?? 'GPIO'}</span>
          </div>
          <div className="insp-sub">端口 P{pin.port} · 位 {pin.index}</div>

          <div className="kv">
            <span>当前功能</span>
            <span>{pin.signal ?? '未分配'}</span>
          </div>
          <div className="kv">
            <span>模式</span>
            <span>{pin.mode}</span>
          </div>
          <div className="kv">
            <span>候选功能</span>
            <span>{pin.candidates.length}</span>
          </div>

          <div className="section-title">可用功能</div>
          <div className="candidates">
            {pin.candidates.map((signal) => (
              <button
                key={signal}
                className={`cand ${pin.signal === signal ? 'active' : ''}`}
                disabled={busy}
                onClick={() => onAssign(signal)}
              >
                <span>{signal}</span>
                <span className="badge">{signal.startsWith('GPIO_') ? '通用' : '复用'}</span>
              </button>
            ))}
          </div>

          {pin.signal && (
            <button
              className="btn"
              style={{ marginTop: 12, width: '100%' }}
              disabled={busy}
              onClick={() => onAssign(null)}
            >
              解除分配
            </button>
          )}

          <p className="hint">
            分配会立即写回工程模型并重新求解：时钟、其他引脚、代码预览会同步更新。若分配导致冲突，问题面板会给出原因。
          </p>
        </>
      ) : (
        <>
          <div className="insp-title">
            <h2>工程概览</h2>
          </div>
          <div className="insp-sub">{deviceId}</div>
          <div className="kv">
            <span>封装</span>
            <span>{packageName}</span>
          </div>
          <div className="kv">
            <span>数据完整度</span>
            <span>{coverage}</span>
          </div>
          <div className="kv">
            <span>输出目录</span>
            <span title={outputDir}>{outputDir}</span>
          </div>
          <p className="hint">
            在左侧引脚矩阵中选择一个引脚，即可查看并修改它的复用功能。
          </p>
        </>
      )}

      <div className="section-title">问题（{errors} 错误 / {diagnostics.length} 条）</div>
      {diagnostics.length === 0 ? (
        <p className="hint">没有发现问题。</p>
      ) : (
        diagnostics.map((d, index) => (
          <div className={`diag ${d.severity}`} key={`${d.code}-${index}`}>
            <span className="sev">{d.severity}</span>
            <span>
              <b>{d.code}</b>
              <br />
              {d.message}
            </span>
          </div>
        ))
      )}
    </aside>
  );
}
