import PropertyPanel from './PropertyPanel';
import { useState } from 'react';
import type { GuiPin } from '../../../shared/types';
import Dropdown from './Dropdown';
import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  id: string;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  family?: string;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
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
  memoryType: 'lcd',
  bank: '1',
  chipSelect: 'NE1',
  lcdRegisterSelect: 'disable',
  dataAddressMux: false,
  addressValid: false,
  byteEnable: false,
  writeOperation: false,
  extendedMode: false,
  dataWidth: 'disable',
  addressSetup: 15,
  addressHold: 0,
  dataSetup: 255,
  busTurnAround: 15,
  clkDivision: '2',
  dataLatency: '2',
  writeAddressSetup: 15,
  writeAddressHold: 0,
  writeDataSetup: 255,
  writeBusTurnAround: 15,
  writeClkDivision: '2',
  writeDataLatency: '2',
  readAccessMode: 'A',
  writeAccessMode: 'A',
  burstAccess: false,
  asyncWait: false,
  waitSignal: false,
  waitPolarity: 'low',
  waitActive: 'before',
  wrapMode: false,
  waitFeature: false,
  ecc: false,
  eccPage: '512',
  tclr: 2,
  tar: 2,
  commonSetup: 15,
  commonHold: 0,
  commonData: 255,
  commonHiz: 0,
  attrSetup: 15,
  attrHold: 0,
  attrData: 255,
  attrHiz: 0,
  ioSetup: 15,
  ioHold: 0,
  ioData: 255,
  ioHiz: 0,
};

const ENABLE = [
  { value: 'disabled', label: 'Disabled' },
  { value: 'enabled', label: 'Enabled' },
];

const fsmcKind = (id: string) => {
  if (id.startsWith('FSMC_NOR')) return 'nor';
  if (id.startsWith('FSMC_NAND')) return 'nand';
  if (id === 'FSMC_CF') return 'cf';
  if (id.startsWith('NOR Flash')) return 'nor';
  if (id.startsWith('NAND Flash')) return 'nand';
  if (id === 'Compact Flash') return 'cf';
  return 'nor';
};

export default function FsmcSection(props: Props) {
  const [tab, setTab] = useState('params');
  return fsmcView(props,tab,setTab);
}

export function fsmcView({
  id,
  config,
  pins,
  family,
  onPeripheral,
  onAssignMany,
  onPinConfig,
  onLabel,
}: Props, tab: string, setTab:(v:string)=>void) {
  const kind = fsmcKind(id);
  const prefix = family?.startsWith('STM32F1')
    ? 'FSMC'
    : pins.some((pin) => pin.candidates.some((signal) => signal.startsWith('FMC_')))
      ? 'FMC'
      : 'FSMC';
  const native = (signal: string) => signal.replace(/^FSMC/, prefix);
  const enabled = config?.mode === 'Enabled';
  const defaultBank = id.startsWith('FSMC_NOR') ? id.slice(-1) : '1';
  const params: Record<string, unknown> = {
    ...DEFAULTS,
    // Older LCD projects omit this flag. Both SPL templates enable writes in that case.
    writeOperation: kind === 'nor' && enabled,
    bank: defaultBank,
    chipSelect: `NE${defaultBank}`,
    ...(config?.params ?? {}),
  };
  const selectNe = (value: string) => {
    const bank = value.replace('NE', '');
    onPeripheral(id, 'Enabled', { bank, chipSelect: `NE${bank}` });
  };

  const setValue = (key: string, value: unknown) => onPeripheral(id, 'Enabled', { [key]: value });
  const memoryType = String(params.memoryType ?? 'lcd');
  const isLcd = memoryType === 'lcd';
  const isSram = memoryType === 'sram';
  const isPsram = memoryType === 'psram';
  const isNor = memoryType === 'nor';
  const isSync = isPsram || isNor;
  const addressWidth = String(params.addressWidth ?? 'disable');
  const clockMode = String(params.clockMode ?? 'disable');
  const waitMode = String(params.waitMode ?? 'disable');
  const lcdRegisterSelect = String(params.lcdRegisterSelect ?? 'disable');
  const addressBits = addressWidth === 'disable' ? 0 : Number(addressWidth);
  const dataLocked = isLcd ? lcdRegisterSelect === 'disable' : addressWidth === 'disable';
  const dataChoices = isLcd
    ? lcdRegisterSelect === 'disable'
      ? [{ value: '16', label: '16 bits' }]
      : [
          { value: '8', label: '8 bits' },
          { value: '16', label: '16 bits' },
        ]
    : addressBits === 0
      ? [{ value: 'disable', label: 'Disable' }]
      : [
          { value: 'disable', label: 'Disable' },
          { value: '8', label: '8 bits' },
          ...(addressBits === 26 ? [] : [{ value: '16', label: '16 bits' }]),
        ];
  const clockChoices =
    addressBits === 0 || isLcd || isSram
      ? [{ value: 'disable', label: 'Disable' }]
      : isNor
        ? [
            { value: 'disable', label: 'Disable' },
            { value: 'burstRead', label: 'Burst Read' },
          ]
        : [
            { value: 'disable', label: 'Disable' },
            { value: 'burstRead', label: 'Burst Read' },
            { value: 'burstWrite', label: 'Burst Write' },
            { value: 'burstReadWrite', label: 'Burst Read Write' },
          ];
  const waitChoices =
    addressBits === 0 || isLcd
      ? [{ value: 'disable', label: 'Disable' }]
      : [
          { value: 'disable', label: 'Disable' },
          { value: 'async', label: 'Asynchronous' },
        ];
  const hasPinSignal = (signal: string) =>
    pins.some((pin) => pin.signal === native(signal) || pin.candidates.includes(native(signal)));
  const can16Bit = ['D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'D14', 'D15'].every((data) =>
    hasPinSignal(`FSMC_${data}`),
  );
  const addressOptions = Array.from({ length: 26 }, (_, index) => index)
    .filter((index) => hasPinSignal(`FSMC_A${index}`))
    .map((index) => ({ value: `A${index}`, label: `A${index}` }));
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const fsmcPins = pins.filter((pin) => pin.signal?.startsWith(prefix));
  const enableSelect = (key: string, forceDisabled = false) => (
    <Dropdown
      value={params[key] ? 'enabled' : 'disabled'}
      options={ENABLE}
      disabled={!enabled || forceDisabled}
      onChange={(value) => setValue(key, value === 'enabled')}
    />
  );

  return (
    <PropertyPanel className="adc-config">
      <div className="uart-tabs">
        <button className={tab === 'params' ? 'active' : ''} onClick={() => setTab('params')}>
          Parameter Settings
        </button>
        <button className={tab === 'gpio' ? 'active' : ''} onClick={() => setTab('gpio')}>
          GPIO Settings
        </button>
      </div>
      <label className="bank-state">
        <span>{id.replace('FSMC_', '')} Bank</span>
        <select
          value={enabled ? '1' : '0'}
          onChange={(e) => onPeripheral(id, e.target.value === '1' ? 'Enabled' : null, { ...params })}
        >
          <option value="0">Disabled</option>
          <option value="1">Enabled</option>
        </select>
      </label>

      {tab === 'params' && (
        <>
          <div className="adc-group-title">
            {kind === 'nor' ? 'NOR/PSRAM control' : kind === 'nand' ? 'NAND control' : 'Compact Flash control'}
          </div>
          {kind === 'nor' && (
            <>
              <div className="watchdog-row">
                <span className="uart-label">Memory type</span>
                <Dropdown
                  value={String(params.memoryType)}
                  options={[
                    { value: 'lcd', label: 'LCD Interface' },
                    { value: 'sram', label: 'SRAM' },
                    { value: 'psram', label: 'PSRAM' },
                    { value: 'nor', label: 'NOR Flash' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => {
                    const nextAddress = 'disable';
                    const nextClock = 'disable';
                    const nextDataWidth = 'disable';
                    onPeripheral(id, 'Enabled', {
                      ...params,
                      memoryType: value,
                      addressWidth: nextAddress,
                      clockMode: nextClock,
                      waitMode: 'disable',
                      dataWidth: nextDataWidth,
                      lcdRegisterSelect: 'disable',
                    });
                  }}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Chip Select</span>
                <Dropdown
                  value={String(params.chipSelect)}
                  options={[
                    { value: 'NE1', label: 'NE1' },
                    { value: 'NE2', label: 'NE2' },
                    { value: 'NE3', label: 'NE3' },
                    { value: 'NE4', label: 'NE4' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => selectNe(value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Address</span>
                <Dropdown
                  value={isLcd ? 'disable' : addressWidth}
                  options={
                    isLcd
                      ? [{ value: 'disable', label: 'Disable' }]
                      : [
                          { value: 'disable', label: 'Disable' },
                          ...Array.from({ length: 24 }, (_, index) => index + 3).map((bits) => ({
                            value: String(bits),
                            label: bits + ' bits',
                          })),
                        ]
                  }
                  disabled={!enabled || isLcd}
                  onChange={(value) =>
                    onPeripheral(id, 'Enabled', {
                      ...params,
                      addressWidth: value,
                      ...(value === '26' && String(params.dataWidth) === '16' ? { dataWidth: '8' } : {}),
                    })
                  }
                />
              </div>
              {isLcd && (
                <div className="watchdog-row">
                  <span className="uart-label">LCD Register Select</span>
                  <Dropdown
                    value={String(params.lcdRegisterSelect)}
                    options={[{ value: 'disable', label: 'Disable' }, ...addressOptions]}
                    disabled={!enabled}
                    onChange={(value) => setValue('lcdRegisterSelect', value)}
                  />
                </div>
              )}
              <div className="watchdog-row">
                <span className="uart-label">Data</span>
                <Dropdown
                  value={String(params.dataWidth ?? (isNor ? 'disable' : '16'))}
                  options={dataChoices}
                  disabled={!enabled || dataLocked}
                  onChange={(value) => setValue('dataWidth', value)}
                />
              </div>
              {!isLcd && (
                <>
                  <div className="watchdog-row">
                    <span className="uart-label">Data/Address</span>
                    {enableSelect('dataAddressMux', !isLcd)}
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Address valid</span>
                    {enableSelect('addressValid', isSram)}
                  </div>
                </>
              )}
              <div className="watchdog-row">
                <span className="uart-label">Clock</span>
                <Dropdown
                  value={clockMode}
                  options={clockChoices}
                  disabled={!enabled || isLcd || isSram || addressBits === 0}
                  onChange={(value) => setValue('clockMode', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Wait</span>
                <Dropdown
                  value={waitMode}
                  options={waitChoices}
                  disabled={!enabled || isLcd || addressBits === 0}
                  onChange={(value) => setValue('waitMode', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Byte enable</span>
                {enableSelect('byteEnable', true)}
              </div>
            </>
          )}
          <div className="watchdog-row">
            <span className="uart-label">Write operation</span>
            {enableSelect('writeOperation')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Extended mode</span>
            {enableSelect('extendedMode')}
          </div>
          {kind === 'nor' && (
            <>
              <div className="adc-group-title">NOR/PSRAM timing</div>
              <div className="watchdog-row">
                <span className="uart-label">Address setup time in HCLK clock cycles</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.addressSetup)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('addressSetup', event.target.value, 0, 15)}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Address hold time</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.addressHold)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('addressHold', event.target.value, 0, 15)}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Data setup time in HCLK clock cycles</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.dataSetup)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('dataSetup', event.target.value, 0, 255)}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Bus turn around time in HCLK clock cycles</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.busTurnAround)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('busTurnAround', event.target.value, 0, 15)}
                  />
                </div>
              </div>
              {isSync && (
                <>
                  <div className="watchdog-row">
                    <span className="uart-label">CLK division</span>
                    <Dropdown
                      value={String(params.clkDivision)}
                      options={['2', '3', '4', '5'].map((value) => ({
                        value,
                        label: value,
                      }))}
                      disabled={!enabled}
                      onChange={(value) => setValue('clkDivision', value)}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Data latency</span>
                    <Dropdown
                      value={String(params.dataLatency)}
                      options={['2', '3', '4', '5'].map((value) => ({
                        value,
                        label: value,
                      }))}
                      disabled={!enabled}
                      onChange={(value) => setValue('dataLatency', value)}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Burst access mode</span>
                    {enableSelect('burstAccess')}
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Asynchronous wait</span>
                    {enableSelect('asyncWait')}
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Wait signal</span>
                    {enableSelect('waitSignal')}
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Wait signal polarity</span>
                    <Dropdown
                      value={String(params.waitPolarity)}
                      options={[
                        { value: 'low', label: 'Low' },
                        { value: 'high', label: 'High' },
                      ]}
                      disabled={!enabled || !params.waitSignal}
                      onChange={(value) => setValue('waitPolarity', value)}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Wait signal active</span>
                    <Dropdown
                      value={String(params.waitActive)}
                      options={[
                        { value: 'before', label: 'Before wait state' },
                        { value: 'during', label: 'During wait state' },
                      ]}
                      disabled={!enabled || !params.waitSignal}
                      onChange={(value) => setValue('waitActive', value)}
                    />
                  </div>
                </>
              )}
              {params.extendedMode && (
                <>
                  <div className="adc-group-title">NOR/PSRAM write timing</div>
                  {[
                    ['writeAddressSetup', 'Write address setup time', 0, 15],
                    ['writeAddressHold', 'Write address hold time', 0, 15],
                    ['writeDataSetup', 'Write data setup time', 0, 255],
                    ['writeBusTurnAround', 'Write bus turn around time', 0, 15],
                  ].map(([key, label, min, max]) => (
                    <div className="watchdog-row" key={String(key)}>
                      <span className="uart-label">{String(label)}</span>
                      <div className="uart-control">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={Number(params[String(key)])}
                          disabled={!enabled}
                          onChange={(event) =>
                            setNumber(String(key), event.target.value, Number(min), Number(max))
                          }
                        />
                      </div>
                    </div>
                  ))}
                  <div className="watchdog-row">
                    <span className="uart-label">Write CLK division</span>
                    <Dropdown
                      value={String(params.writeClkDivision)}
                      options={['2', '3', '4', '5'].map((value) => ({ value, label: value }))}
                      disabled={!enabled}
                      onChange={(value) => setValue('writeClkDivision', value)}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Write data latency</span>
                    <Dropdown
                      value={String(params.writeDataLatency)}
                      options={['2', '3', '4', '5'].map((value) => ({ value, label: value }))}
                      disabled={!enabled}
                      onChange={(value) => setValue('writeDataLatency', value)}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Read access mode</span>
                    <Dropdown
                      value={String(params.readAccessMode ?? 'A')}
                      options={['A', 'B', 'C', 'D'].map((value) => ({ value, label: value }))}
                      disabled={!enabled}
                      onChange={(value) => setValue('readAccessMode', value)}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Write access mode</span>
                    <Dropdown
                      value={String(params.writeAccessMode ?? 'A')}
                      options={['A', 'B', 'C', 'D'].map((value) => ({ value, label: value }))}
                      disabled={!enabled}
                      onChange={(value) => setValue('writeAccessMode', value)}
                    />
                  </div>
                </>
              )}
            </>
          )}

          {kind !== 'nor' && (
            <>
              <div className="adc-group-title">Timing</div>
              <div className="watchdog-row">
                <span className="uart-label">Wait feature</span>
                {enableSelect('waitFeature')}
              </div>
              {kind === 'nand' && (
                <>
                  <div className="watchdog-row">
                    <span className="uart-label">ECC</span>
                    {enableSelect('ecc')}
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">ECC page size</span>
                    <Dropdown
                      value={String(params.eccPage)}
                      options={[
                        { value: '256', label: '256 bytes' },
                        { value: '512', label: '512 bytes' },
                        { value: '1024', label: '1024 bytes' },
                        { value: '2048', label: '2048 bytes' },
                        { value: '4096', label: '4096 bytes' },
                        { value: '8192', label: '8192 bytes' },
                      ]}
                      disabled={!enabled || !params.ecc}
                      onChange={(value) => setValue('eccPage', value)}
                    />
                  </div>
                </>
              )}
              <div className="watchdog-row">
                <span className="uart-label">TCLR setup time</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.tclr)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('tclr', event.target.value, 0, 15)}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">TAR setup time</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.tar)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('tar', event.target.value, 0, 15)}
                  />
                </div>
              </div>
              {[
                ['commonSetup', 'Common space setup time', 0, 255],
                ['commonHold', 'Common space hold time', 0, 255],
                ['commonData', 'Common space data setup time', 0, 255],
                ['commonHiz', 'Common space HiZ setup time', 0, 255],
                ['attrSetup', 'Attribute space setup time', 0, 255],
                ['attrHold', 'Attribute space hold time', 0, 255],
                ['attrData', 'Attribute space data setup time', 0, 255],
                ['attrHiz', 'Attribute space HiZ setup time', 0, 255],
              ].map(([key, label, min, max]) => (
                <div className="watchdog-row" key={String(key)}>
                  <span className="uart-label">{String(label)}</span>
                  <div className="uart-control">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={Number(params[String(key)])}
                      disabled={!enabled}
                      onChange={(event) => setNumber(String(key), event.target.value, Number(min), Number(max))}
                    />
                  </div>
                </div>
              ))}
              {kind === 'cf' &&
                [
                  ['ioSetup', 'IO space setup time'],
                  ['ioHold', 'IO space hold time'],
                  ['ioData', 'IO space data setup time'],
                  ['ioHiz', 'IO space HiZ setup time'],
                ].map(([key, label]) => (
                  <div className="watchdog-row" key={String(key)}>
                    <span className="uart-label">{String(label)}</span>
                    <div className="uart-control">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={Number(params[String(key)])}
                        disabled={!enabled}
                        onChange={(event) => setNumber(String(key), event.target.value, 0, 255)}
                      />
                    </div>
                  </div>
                ))}
            </>
          )}
        </>
      )}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={fsmcPins}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </PropertyPanel>
  );
}
