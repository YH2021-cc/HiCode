import { useEffect, useRef, useState } from 'react';
import type { GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import Dropdown from './Dropdown';
import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (instance: string, patch: { irqs?: NvicEntry[] }) => void | Promise<void>;
  onAssignMany: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
  onPinConfig: (
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';
    },
  ) => void;
  onLabel: (pin: string, label: string) => void;
}

const DEFAULTS: Record<string, unknown> = {
  interface: 'rmii',
  phyType: 'dp83848',
  phyAddress: 1,
  phyReset: false,
  phyResetPin: 'none',
  autoNegotiation: true,
  speed: '100',
  duplex: 'full',
  macAddress: '00:00:00:00:00:00',
  receiveAll: false,
  promiscuous: false,
  broadcast: true,
  multicast: 'none',
  unicast: 'none',
  pauseTime: 0,
  receiveFlowControl: false,
  transmitFlowControl: false,
  zeroQuantaPause: false,
  pauseLowThreshold: '28',
  unicastPauseDetect: false,
  vlanTag: false,
  vlanId: 0,
  dropChecksum: false,
  receiveStoreForward: true,
  transmitStoreForward: true,
  forwardErrorFrames: false,
  forwardUndersized: false,
  addressAlignedBeats: true,
  fixedBurst: false,
  rxDMABurst: '32',
  txDMABurst: '32',
  descriptorSkip: 0,
  dmaArbitration: 'roundrobin',
};

const RMII_PINS: Record<string, string> = {
  'ETH_REF_CLK': 'PA1',
  'ETH_MDIO': 'PA2',
  'ETH_CRS_DV': 'PA7',
  'ETH_MDC': 'PC1',
  'ETH_RXD0': 'PC4',
  'ETH_RXD1': 'PC5',
  'ETH_TX_EN': 'PB11',
  'ETH_TXD0': 'PB12',
  'ETH_TXD1': 'PB13',
};

const ENABLE = [
  { value: 'disabled', label: 'Disabled' },
  { value: 'enabled', label: 'Enabled' },
];

export default function EthPanel({
  peripheral,
  config,
  pins,
  busy,
  onPeripheral,
  onConfig,
  onAssignMany,
  onPinConfig,
  onLabel,
}: Props) {
  const [tab, setTab] = useState('params');
  const syncRunning = useRef(false);
  const syncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const syncPins = async (entries: { pin: string; signal: string | null }[]) => {
    if (syncRunning.current) {
      syncQueued.current = entries;
      return;
    }
    syncRunning.current = true;
    try {
      if (entries.length > 0) await onAssignMany(entries);
    } finally {
      syncRunning.current = false;
      const queued = syncQueued.current;
      syncQueued.current = null;
      if (queued) void syncPins(queued);
    }
  };

  useEffect(() => {
    if (!enabled || params.interface !== 'rmii') return;
    const entries: { pin: string; signal: string | null }[] = [];
    for (const [signal, pinName] of Object.entries(RMII_PINS)) {
      if (pins.some((pin) => pin.signal === signal)) continue;
      const pin = pins.find((candidate) => candidate.name === pinName);
      if (pin && (!pin.signal || pin.signal.startsWith('ETH_'))) {
        entries.push({ pin: pinName, signal });
      }
    }
    if (entries.length > 0) void syncPins(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, params.interface]);

  const ethPins = pins.filter((pin) => pin.signal?.startsWith('ETH_'));
  const defaultIrqs: NvicEntry[] = [
    {
      name: 'Ethernet global interrupt',
      irq: 'ETH_IRQn',
      enabled: false,
      preempt: 0,
      sub: 0,
    },
    {
      name: 'Ethernet wakeup interrupt',
      irq: 'ETH_WKUP_IRQn',
      enabled: false,
      preempt: 0,
      sub: 0,
    },
  ];
  const irqs = peripheral.irqs.length > 0 ? peripheral.irqs : defaultIrqs;
  const updateIrq = (irq: string, patch: Partial<NvicEntry>) => {
    onConfig(peripheral.instance, {
      irqs: irqs.map((entry) => (entry.irq === irq ? { ...entry, ...patch } : entry)),
    });
  };
  const toggle = (key: string) => (
    <Dropdown
      value={params[key] ? 'enabled' : 'disabled'}
      options={ENABLE}
      disabled={!enabled}
      onChange={(value) => setValue(key, value === 'enabled')}
    />
  );

  return (
    <div className="adc-config">
      <div className="uart-tabs">
        <button className={tab === 'params' ? 'active' : ''} onClick={() => setTab('params')}>
          Parameter Settings
        </button>
        <button className={tab === 'nvic' ? 'active' : ''} onClick={() => setTab('nvic')}>
          NVIC Settings
        </button>
        <button className={tab === 'gpio' ? 'active' : ''} onClick={() => setTab('gpio')}>
          GPIO Settings
        </button>
      </div>
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) =>
            onPeripheral(peripheral.instance, event.target.checked ? 'Enabled' : null, {
              ...params,
            })
          }
        />
        <span>Enable ETH</span>
      </label>

      {enabled && (
        <div className="eth-warning" role="status">
          <strong>ETH 当前为实验性功能，存在以下缺陷：</strong>
          <ul>
            <li>尚未生成 LwIP netif，不能直接使用 TCP/UDP、DHCP 或静态 IP 网络通信。</li>
            <li>尚未生成 ethernetif.c，LwIP 与 ETH DMA 之间没有收发适配层。</li>
            <li>PHY Link 状态、Auto Negotiation 结果没有周期轮询；PHY Type 仅作为配置记录，未加载厂商专用 PHY 驱动。</li>
            <li>代码生成目前固定为 RMII 引脚；选择 MII 不会生成对应 MII 引脚和时序。</li>
            <li>Receive All、Promiscuous、VLAN、Pause、Multicast/Unicast Filter 等高级 MAC 参数尚未全部写入初始化代码。</li>
            <li>ETH 中断只清除 DMA 挂起位，没有接入接收/错误回调。</li>
            <li>STM32F107 与 STM32F4 带 ETH 的型号支持；F105 和没有 ETH 的 F4 型号不生成。</li>
          </ul>
        </div>
      )}

      {tab === 'params' && (
        <>
          <div className="adc-group-title">PHY Interface</div>
          <div className="watchdog-row">
            <span className="uart-label">Interface</span>
            <Dropdown
              value={String(params.interface)}
              options={[
                { value: 'rmii', label: 'RMII' },
                { value: 'mii', label: 'MII' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('interface', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Auto Negotiation</span>
            {toggle('autoNegotiation')}
          </div>
          {!params.autoNegotiation && (
            <>
              <div className="watchdog-row">
                <span className="uart-label">Speed</span>
                <Dropdown
                  value={String(params.speed)}
                  options={[
                    { value: '10', label: '10 Mbps' },
                    { value: '100', label: '100 Mbps' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('speed', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Duplex Mode</span>
                <Dropdown
                  value={String(params.duplex)}
                  options={[
                    { value: 'half', label: 'Half Duplex' },
                    { value: 'full', label: 'Full Duplex' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('duplex', value)}
                />
              </div>
            </>
          )}
          <div className="watchdog-row">
            <span className="uart-label" data-tip="外部 PHY 型号；STM32F107/F4 只有 MAC，必须外接 PHY">PHY Type</span>
            <Dropdown
              value={String(params.phyType)}
              options={[
                { value: 'dp83848', label: 'DP83848' },
                { value: 'lan8720', label: 'LAN8720' },
                { value: 'generic', label: 'Generic PHY' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('phyType', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="PHY 的 MDIO 地址，ST 评估板 DP83848 默认为 0x01">PHY Address</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.phyAddress)}
                disabled={!enabled}
                onChange={(event) => setNumber('phyAddress', event.target.value, 0, 31)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="PHY 硬件复位引脚；未连接时由外部复位电路处理">PHY Reset</span>
            {toggle('phyReset')}
          </div>
          {Boolean(params.phyReset) && (
            <div className="watchdog-row">
              <span className="uart-label" data-tip="例如 PA0；必须与原理图一致">PHY Reset Pin</span>
              <div className="uart-control">
                <input
                  type="text"
                  value={String(params.phyResetPin)}
                  disabled={!enabled}
                  onChange={(event) => setValue('phyResetPin', event.target.value.toUpperCase())}
                />
              </div>
            </div>
          )}
          <div className="watchdog-row">
            <span className="uart-label">MAC Address</span>
            <div className="uart-control">
              <input
                type="text"
                value={String(params.macAddress)}
                disabled={!enabled}
                onChange={(event) => setValue('macAddress', event.target.value)}
              />
            </div>
          </div>

          <div className="adc-group-title">Receive Filters</div>
          <div className="watchdog-row">
            <span className="uart-label">Receive All</span>
            {toggle('receiveAll')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Promiscuous Mode</span>
            {toggle('promiscuous')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Broadcast Frames Reception</span>
            {toggle('broadcast')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Multicast Frames Filter</span>
            <Dropdown
              value={String(params.multicast)}
              options={[
                { value: 'none', label: 'None' },
                { value: 'pass', label: 'Pass All' },
                { value: 'hash', label: 'Hash Filter' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('multicast', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Unicast Frames Filter</span>
            <Dropdown
              value={String(params.unicast)}
              options={[
                { value: 'none', label: 'None' },
                { value: 'pass', label: 'Pass All' },
                { value: 'hash', label: 'Hash Filter' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('unicast', value)}
            />
          </div>

          <div className="adc-group-title">Flow Control</div>
          <div className="watchdog-row">
            <span className="uart-label">Pause Time</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.pauseTime)}
                disabled={!enabled}
                onChange={(event) => setNumber('pauseTime', event.target.value, 0, 0xffff)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Receive Flow Control</span>
            {toggle('receiveFlowControl')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Transmit Flow Control</span>
            {toggle('transmitFlowControl')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Zero Quanta Pause</span>
            {toggle('zeroQuantaPause')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Pause Low Threshold</span>
            <Dropdown
              value={String(params.pauseLowThreshold)}
              options={['4', '28', '144', '256'].map((value) => ({
                value,
                label: value,
              }))}
              disabled={!enabled}
              onChange={(value) => setValue('pauseLowThreshold', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Unicast Pause Frame Detect</span>
            {toggle('unicastPauseDetect')}
          </div>

          <div className="adc-group-title">VLAN / Checksum</div>
          <div className="watchdog-row">
            <span className="uart-label">VLAN Tag Comparison</span>
            {toggle('vlanTag')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">VLAN Tag Identifier</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.vlanId)}
                disabled={!enabled || !params.vlanTag}
                onChange={(event) => setNumber('vlanId', event.target.value, 0, 0xffff)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Drop TCP/IP Checksum Error</span>
            {toggle('dropChecksum')}
          </div>

          <div className="adc-group-title">DMA</div>
          <div className="watchdog-row">
            <span className="uart-label">Address Aligned Beats</span>
            {toggle('addressAlignedBeats')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Fixed Burst</span>
            {toggle('fixedBurst')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Rx DMA Burst Length</span>
            <Dropdown
              value={String(params.rxDMABurst)}
              options={['1', '2', '4', '8', '16', '32'].map((value) => ({
                value,
                label: value,
              }))}
              disabled={!enabled}
              onChange={(value) => setValue('rxDMABurst', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Tx DMA Burst Length</span>
            <Dropdown
              value={String(params.txDMABurst)}
              options={['1', '2', '4', '8', '16', '32'].map((value) => ({
                value,
                label: value,
              }))}
              disabled={!enabled}
              onChange={(value) => setValue('txDMABurst', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Descriptor Skip Length</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.descriptorSkip)}
                disabled={!enabled}
                onChange={(event) =>
                  setNumber('descriptorSkip', event.target.value, 0, 255)
                }
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">DMA Arbitration</span>
            <Dropdown
              value={String(params.dmaArbitration)}
              options={[
                { value: 'roundrobin', label: 'Round-Robin' },
                { value: 'rxpriority', label: 'Rx Priority' },
                { value: 'txpriority', label: 'Tx Priority' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('dmaArbitration', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Receive Store and Forward</span>
            {toggle('receiveStoreForward')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Transmit Store and Forward</span>
            {toggle('transmitStoreForward')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Forward Error Frames</span>
            {toggle('forwardErrorFrames')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Forward Undersized Good Frames</span>
            {toggle('forwardUndersized')}
          </div>
        </>
      )}

      {tab === 'nvic' && (
        <div className="nvic-table">
          <div className="nvic-head">
            <span>NVIC Interrupt Table</span>
            <span>Enable</span>
            <span>Preemption Priority</span>
            <span>Sub Priority</span>
          </div>
          {irqs.map((irq) => (
            <div className="nvic-row" key={irq.irq}>
              <span>{irq.name}</span>
              <input
                type="checkbox"
                checked={irq.enabled}
                disabled={busy || !enabled}
                onChange={(event) => updateIrq(irq.irq, { enabled: event.target.checked })}
              />
              <input
                type="text"
                value={irq.preempt}
                disabled={busy || !enabled}
                onChange={(event) =>
                  updateIrq(irq.irq, { preempt: Number(event.target.value) })
                }
              />
              <input
                type="text"
                value={irq.sub}
                disabled={busy || !enabled}
                onChange={(event) => updateIrq(irq.irq, { sub: Number(event.target.value) })}
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={ethPins}
          family="STM32F4"
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}
