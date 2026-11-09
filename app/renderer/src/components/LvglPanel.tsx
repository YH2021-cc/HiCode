import type { LvglConfig } from '../../../shared/types';
import { MIDDLEWARE_CATALOG } from '../middleware';
import Dropdown from './Dropdown';

interface Props {
  config: LvglConfig;
  onChange: (patch: Partial<LvglConfig>) => void;
}

export default function LvglPanel({ config, onChange }: Props) {
  const versions = MIDDLEWARE_CATALOG.filter((item) => item.category === 'LVGL').map((item) => item.version);
  return (
    <div className="middleware-config">
      <div className="cfg-head">
        <strong>LVGL</strong>
        <span className="badge middleware">middleware</span>
      </div>
      <section className="mw-card">
        <div className="mw-card-head">
          <strong>LVGL</strong>
          <label className="mw-switch">
            <input type="checkbox" checked={config.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} />
            <span>启用</span>
          </label>
        </div>
        <p className="hint">启用后按所选版本生成 LVGL 配置和显示/输入驱动接口。</p>
        <div className={`mw-body ${config.enabled ? '' : 'disabled'}`}>
          <label className="field">
            <span>版本</span>
            <Dropdown value={config.version} options={versions.map((value) => ({ value, label: value }))} onChange={(value) => onChange({ version: value })} />
          </label>
          <div className="field-row">
            <label className="field grow"><span>Color Depth</span>
              <Dropdown value={String(config.colorDepth)} options={[{ value: '16', label: '16 bit RGB565' }, { value: '32', label: '32 bit ARGB8888' }, { value: '8', label: '8 bit' }]} onChange={(value) => onChange({ colorDepth: Number(value) })} />
            </label>
            <label className="field grow"><span>Memory (KB)</span><input type="number" value={config.memKB} onChange={(e) => onChange({ memKB: Number(e.target.value) || 0 })} /></label>
          </div>
          <div className="mw-readout"><span>LVGL 版本</span><b>{config.version}</b></div>
          <div className="mw-readout"><span>颜色深度</span><b>{config.colorDepth} bit</b></div>
        </div>
      </section>
    </div>
  );
}
