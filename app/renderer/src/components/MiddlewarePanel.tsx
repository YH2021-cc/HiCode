import type { FreeRtosConfig, LvglConfig, MiddlewareConfig } from '../../../shared/types';
import { MIDDLEWARE_CATALOG } from '../middleware';
import Dropdown from './Dropdown';

interface Props {
  config: MiddlewareConfig;
  onFreeRtos: (patch: Partial<FreeRtosConfig>) => void;
  onLvgl: (patch: Partial<LvglConfig>) => void;
}

export default function MiddlewarePanel({ config, onFreeRtos, onLvgl }: Props) {
  const freertosVersions = [
    ...new Set(MIDDLEWARE_CATALOG.filter((item) => item.category === 'FreeRTOS').map((item) => item.version)),
  ];
  const lvglVersions = MIDDLEWARE_CATALOG.filter((item) => item.category === 'LVGL').map((item) => item.version);
  const fr = config.freertos;
  const lvgl = config.lvgl;

  return (
    <div className="middleware-config">
      <div className="cfg-head">
        <strong>Middleware</strong>
        <span className="badge middleware">Middleware</span>
      </div>

      <section className="mw-card">
        <div className="mw-card-head">
          <strong>FreeRTOS</strong>
          <label className="mw-switch">
            <input type="checkbox" checked={fr.enabled} onChange={(e) => onFreeRtos({ enabled: e.target.checked })} />
            <span>启用</span>
          </label>
        </div>
        <p className="hint">启用后生成 FreeRTOS 配置；CMSIS-RTOS v2 会额外生成 CMSIS 封装层配置。</p>
        <div className={`mw-body ${fr.enabled ? '' : 'disabled'}`}>
          <label className="field">
            <span>版本</span>
            <Dropdown value={fr.version} options={freertosVersions.map((value) => ({ value, label: value }))} onChange={(value) => onFreeRtos({ version: value })} />
          </label>
          <label className="mw-check">
            <input type="checkbox" checked={fr.cmsisV2} onChange={(e) => onFreeRtos({ cmsisV2: e.target.checked })} />
            <span>使用 CMSIS-RTOS v2 封装层</span>
          </label>
          <div className="field-row">
            <label className="field grow"><span>Total Heap Size (bytes)</span><input type="number" value={fr.heapSize} onChange={(e) => onFreeRtos({ heapSize: Number(e.target.value) || 0 })} /></label>
            <label className="field grow"><span>Tick Rate (Hz)</span><input type="number" value={fr.tickRate} onChange={(e) => onFreeRtos({ tickRate: Number(e.target.value) || 0 })} /></label>
          </div>
          <label className="field"><span>Max Priorities</span><input type="number" value={fr.maxPriorities} onChange={(e) => onFreeRtos({ maxPriorities: Number(e.target.value) || 0 })} /></label>

          {fr.cmsisV2 && (
            <div className="mw-cmsis">
              <div className="mw-cmsis-title">CMSIS-RTOS v2 属性</div>
              <p className="hint">使用 osThreadNew / osDelay / osMessageQueue 等 CMSIS-RTOS v2 API。</p>
              <label className="field"><span>Default Thread Stack (bytes)</span><input type="number" value={fr.cmsisStackSize} onChange={(e) => onFreeRtos({ cmsisStackSize: Number(e.target.value) || 0 })} /></label>
              <div className="mw-readout"><span>Kernel</span><b>CMSIS-RTOS2</b></div>
              <div className="mw-readout"><span>API Prefix</span><b>os*</b></div>
            </div>
          )}
        </div>
      </section>

      <section className="mw-card">
        <div className="mw-card-head">
          <strong>LVGL</strong>
          <label className="mw-switch">
            <input type="checkbox" checked={lvgl.enabled} onChange={(e) => onLvgl({ enabled: e.target.checked })} />
            <span>启用</span>
          </label>
        </div>
        <p className="hint">启用后按所选版本生成 LVGL 配置和显示/输入驱动接口。</p>
        <div className={`mw-body ${lvgl.enabled ? '' : 'disabled'}`}>
          <label className="field">
            <span>版本</span>
            <Dropdown value={lvgl.version} options={lvglVersions.map((value) => ({ value, label: value }))} onChange={(value) => onLvgl({ version: value })} />
          </label>
          <div className="field-row">
            <label className="field grow"><span>Color Depth</span>
              <Dropdown value={String(lvgl.options?.LV_COLOR_DEPTH ?? 16)} options={[{ value: '16', label: '16 bit RGB565' }, { value: '32', label: '32 bit ARGB8888' }, { value: '8', label: '8 bit' }]} onChange={(value) => onLvgl({ options: {...lvgl.options, LV_COLOR_DEPTH: Number(value)} })} />
            </label>
            <label className="field grow"><span>Memory (KB)</span><input type="number" value={Number(lvgl.options?.LV_MEM_SIZE ?? 49152)/1024} onChange={(e) => onLvgl({ options: {...lvgl.options, LV_MEM_SIZE: Number(e.target.value) * 1024} })} /></label>
          </div>
          <div className="mw-readout"><span>LVGL 版本</span><b>{lvgl.version}</b></div>
        </div>
      </section>
    </div>
  );
}
