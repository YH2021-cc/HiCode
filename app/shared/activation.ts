import {canRemaps,networkPins} from '../../src/core/networkPins.js';
import {serialGroups, serialRoles} from '../../src/core/serial.js';
import {cameraSignals} from '../../src/core/camera';
import { ethGroup, ethSettings, ethSignals } from '../../src/core/eth.js';
import { sdioSettings, sdioSignals } from '../../src/core/sdio.js';
import { checkTscGroups, tscGroups, tscPad, tscPort } from '../../src/core/tsc.js';
import { i2cSignals } from '../../src/core/i2c';
import { busSignals } from '../../src/core/spi';
import { f4Signals, otgSignals, usbConflict } from '../../src/core/f1Usb';
import type { ProjectFile, PeripheralConfig } from '../../src/core/types';
import type { GuiState } from './types';
import { auxiliary, comparator, compInput } from '../../src/core/f0aux.js';
import { autoRoute, requirements, match } from './pinRoutes';

type Change = { routeDacChannels?: boolean; routeAdcChannels?: boolean; routeTimerChannels?: boolean; instance: string; mode: string | null; params?: Record<string, unknown> };
const controller = /^F(S)?MC$/;
const bank = /^FSMC_(NOR[1-4]|NAND[1-4]|CF|SDRAM[12])$/;
const bus = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => prefix + i);

// AFIO selects a complete timer route on F1. Independent per-pin matches can
// otherwise combine, for example, a fully remapped CH1 with a default CH1N.
const timerRoutes: Record<string, string[][]> = {
  TIM1: [
    ['PA8','PA9','PA10','PA11','PB13','PB14','PB15','PB12','PA12'],
    ['PA8','PA9','PA10','PA11','PA7','PB0','PB1','PA6','PA12'],
    ['PE9','PE11','PE13','PE14','PE8','PE10','PE12','PE15','PE7'],
  ],
  TIM2: [
    ['PA0','PA1','PA2','PA3'], ['PA15','PB3','PA2','PA3'],
    ['PA0','PA1','PB10','PB11'], ['PA15','PB3','PB10','PB11'],
  ],
  TIM3: [['PA6','PA7','PB0','PB1'], ['PB4','PB5','PB0','PB1'], ['PC6','PC7','PC8','PC9']],
  TIM9: [['PA2','PA3'], ['PE5','PE6']],
  TIM12: [['PC4','PC5'], ['PB12','PB13'], ['PB14','PB15']],
  TIM15: [['PA2','PA3','','','PB15'], ['PB14','PB15']],
  TIM4: [['PB6','PB7','PB8','PB9'], ['PD12','PD13','PD14','PD15']],
};

function timerSlot(id: string) {
  const slot = (signal: string) => {
    const key = signal.slice(id.length + 1);
    // On TIM15 the remap bit selects the main pair only. CH1N is on
    // PB15 in the default layout, which becomes CH2 with remapping.
    if (id === 'TIM15' && key === 'BKIN') return -1;
    if (key === 'ETR' && id === 'TIM2') return 0;
    if (key === 'ETR' && id !== 'TIM1') return -1;
    return ['CH1','CH2','CH3','CH4','CH1N','CH2N','CH3N','BKIN','ETR'].indexOf(key);
  };
  return slot;
}

function timerSignals(k: string, params: Record<string,unknown>) {
    const wanted = new Set<string>();
    const channel = (n: number) => k + '_CH' + n;
    const trigger = params.triggerSource;
    if (params.encoderMode && params.encoderMode !== 'disable') {
      wanted.add(channel(1));
      wanted.add(channel(2));
    }
    if (params.clockSource === 'etr' || trigger === 'etrf') wanted.add(k + '_ETR');
    if (trigger === 'ti1fp1' || trigger === 'ti1f_ed') wanted.add(channel(1));
    if (trigger === 'ti2fp2') wanted.add(channel(2));
    if (params.breakEnable) wanted.add(k + '_BKIN');
    for (let ch = 1; ch <= 4; ch++) {
      const field = 'ch' + ch;
      const mode = params[field + 'Mode'];
      if (!mode || mode === 'disable') continue;
      if (mode === 'input') {
        const selection = params[field + 'InputSelection'];
        if (selection === 'trc') continue;
        wanted.add(channel(selection === 'indirect' ? (ch % 2 ? ch + 1 : ch - 1) : ch));
      } else {
        wanted.add(channel(ch));
        if (mode !== 'pwmi' && params[field + 'Complementary']) wanted.add(channel(ch) + 'N');
      }
    }
    return wanted;
}

// The inspector and the project writer must agree about channel ownership.
export function syncTimerPins(id: string, params: Record<string,unknown>, f1: boolean,
    before: Map<string,string>, after: Map<string,string>) {
  const groups = f1 && timerRoutes[id];
  const slot = timerSlot(id);
  if (groups && !groups.some(group => [...after].every(([x,pin]) => slot(x)<0 || group[slot(x)]===pin)))
    throw new Error(id+' 需要使用同一组 AFIO 重映射');
  const changed = (s:string) => before.has(id+'_'+s)!==after.has(id+'_'+s);
  const has = (s:string) => after.has(id+'_'+s);
  if (changed('BKIN')) {
    if (!/^TIM(1|8|15|16|17)$/.test(id)) throw new Error(id+' 不支持刹车输入');
    params.breakEnable=has('BKIN');
  }
  if (changed('ETR')) {
    if (params.triggerSource==='etrf') throw new Error('请先更换 ETR 触发源');
    if (has('ETR') && (!/^TIM[123458]$/.test(id) || params.clockSource==='itr'
      || (params.encoderMode && params.encoderMode!=='disable') || params.ch1Mode==='pwmi' || params.ch2Mode==='pwmi'))
      throw new Error('当前模式不支持外部时钟');
    params.clockSource=has('ETR')?'etr':'internal';
  }
  for(let n=1;n<=4;n++){
    const ch='CH'+n, field='ch'+n;
    if(!changed(ch)&&!changed(ch+'N'))continue;
    const mode=params[field+'Mode'];
    if (has(ch+'N') && (!has(ch) || !['pwm','output'].includes(String(mode))))
      throw new Error('请先配置 '+ch+' 为 PWM 或输出比较');
    if (changed(ch+'N'))params[field+'Complementary']=has(ch+'N');
    if(!changed(ch))continue;
    if(n<=2 && params.encoderMode && params.encoderMode!=='disable')throw new Error('请先关闭编码器模式');
    if(n<=2 && (params.ch1Mode==='pwmi'||params.ch2Mode==='pwmi'))throw new Error('请先关闭 PWM 输入');
    if(has(ch)){
      if(!mode || mode==='disable')params[field+'Mode']='pwm';
      else if(mode==='input' && params[field+'InputSelection'] && params[field+'InputSelection']!=='direct')
        throw new Error('请先切换为直接输入');
    }else if(mode!=='input'||!params[field+'InputSelection']||params[field+'InputSelection']==='direct'){
      params[field+'Mode']='disable';
    }
  }
  const needed=timerSignals(id,params);
  for(const x of before.keys())if(!after.has(x)&&needed.has(x))throw new Error(x+' 正被触发源或其他通道使用');
  for(const x of after.keys())if(!before.has(x)&&!needed.has(x))throw new Error('请在定时器参数页配置 '+x);
}

function timerRoutePins(id: string, signals: string[], pins: GuiState['pins']) {
  const routes = timerRoutes[id];
  if (!routes) return pins;
  const slot = timerSlot(id);
  const route = routes.find(group => signals.every(signal => {
    const index = slot(signal);
    if (index < 0) return true;
    const assigned = pins.find(p => p.signal === signal);
    return assigned ? assigned.name === group[index]
      : pins.some(p => p.name === group[index] && p.candidates.includes(signal));
  }));
  if (!route) throw new Error('引脚冲突：' + id + ' 无法使用同一组 AFIO 重映射，请先调整已有引脚。');
  return pins.map(p => ({ ...p, candidates: p.candidates.filter(signal =>
    !signals.includes(signal) || slot(signal) < 0 || route[slot(signal)] === p.name) }));
}

function bankSignals(id: string, config: PeripheralConfig, prefix: string) {
  const p = config.params ?? {},
    n = id.slice(-1);
  let names: string[];
  if (id.startsWith('FSMC_NOR')) {
    names = ['NE' + (p.bank ?? n), 'NOE', 'NWE', ...bus('D', p.dataWidth === '8' ? 8 : 16)];
    if ((p.memoryType ?? 'lcd') === 'lcd') {
      if (/^A\d+$/.test(String(p.lcdRegisterSelect))) names.push(String(p.lcdRegisterSelect));
    } else {
      names.push(...bus('A', Number(p.addressWidth) || 0));
      if (p.byteEnable) names.push('NBL0', 'NBL1');
      if (p.waitMode && p.waitMode !== 'disable') names.push('NWAIT');
      if (p.clockMode && p.clockMode !== 'disable') names.push('CLK');
    }
  } else if (id.startsWith('FSMC_SDRAM')) {
    const sel = String(p.bank ?? Number(n) - 1);
    names = [
      'SDCLK',
      'SDNRAS',
      'SDNCAS',
      'SDNWE',
      'SDNE' + sel,
      'SDCKE' + sel,
      ...bus('D', Number(p.dataWidth) || 16),
      ...bus('A', Number(p.rowBits) || 12),
      'BA0',
      'BA1',
    ];
  } else if (id.startsWith('FSMC_NAND')) {
    names = ['NCE' + n, 'NOE', 'NWE', 'CLE', 'ALE', 'NWAIT', ...bus('D', p.dataWidth === '16' ? 16 : 8)];
  } else names = ['NCE4_1', 'NCE4_2', 'NIORD', 'NIOWR', 'NREG', 'INTR', 'NWAIT', ...bus('D', 16), ...bus('A', 11)];
  return names.map((x) => prefix + '_' + x);
}

function memorySignals(project: ProjectFile, prefix: string) {
  return new Set(
    Object.entries(project.peripherals ?? {}).flatMap(([id, c]) =>
      bank.test(id) && c.mode === 'Enabled' ? bankSignals(id, c, prefix) : [],
    ),
  );
}

// Manual pin edits may remap an entire signal but must not leave a live bus incomplete.
const busGroups: Record<string, string[][]> = {
  ...serialGroups, ...canRemaps,
  I2C1: [['PB6','PB7','PB5'], ['PB8','PB9','PB5']],
  SPI1: [['PA4','PA5','PA6','PA7'], ['PA15','PB3','PB4','PB5']],
  SPI3: [['PA15','PB3','PB4','PB5','PC7'], ['PA4','PC10','PC11','PC12','PC7']],
};
busGroups.I2S3 = busGroups.SPI3!;

// On small F0 packages, USB remaps PA11/12 onto the PA9/10 pads.
export function checkUsbPads(project: ProjectFile) {
  const mode = project.peripherals?.USB?.mode;
  if (!mode || mode === 'Disabled' || !project.device.id.includes('STM32F0') ||
      !/^(TSSOP20|UFQFPN28)$/.test(project.device.package)) return;
  for (const pin of ['PA9', 'PA10']) {
    const signal = project.pins?.[pin]?.signal;
    if (signal) throw new Error('引脚冲突：USB 与 ' + pin + ' 共用封装引脚，不能同时使用 ' + signal + '。');
  }
}

export function checkBusEdit(project:ProjectFile, before:ProjectFile['pins']) {
  checkUsbPads(project);
  const old = new Set(Object.values(before ?? {}).map(p=>p.signal));
  const now = new Set(Object.values(project.pins ?? {}).map(p=>p.signal));
  for (const [id,config] of Object.entries(project.peripherals ?? {})) {
    if (!config.mode || config.mode === 'Disabled') continue;
    const params = config.params ?? {};
    const protectedPins=networkPins(id,project.device.id,config,[...old].some(x=>x?.startsWith(id+'_ULPI_')));
    if(id==='ETH'||id==='SDIO')continue; // Validated by checkEthEdit and checkSdioEdit.
    const roles = protectedPins ? protectedPins.map(x=>x.slice(id.length+1)) : /^U(S)?ART\d+$/.test(id) ? serialRoles(config.mode,params)
      : /^I2C\d+$/.test(id) ? i2cSignals(params)
      : /^(SPI|I2S)\d+$/.test(id) ? busSignals(id,params) : undefined;
    if (!roles) continue;
    const owner = String(params.spiMode).startsWith('i2s') ? id.replace('SPI','I2S') : id;
    const required = roles.map(role=>owner+'_'+role);
    for (const signal of required) if(old.has(signal)&&!now.has(signal))
      throw new Error('引脚冲突：'+signal+' 正在使用，请先修改 '+id+' 模式或关闭外设。');
    const assigned=Object.entries(project.pins??{}).filter(([,pin])=>match(owner,pin.signal));
    if (id.startsWith('USB')) {
      const control = id==='USB' ? params.disconnectPin : ['host','otg'].includes(String(params.usbRole)) ? params.vbusPin : null;
      if(typeof control==='string' && before?.[control]?.signal==='GPIO_Output' && project.pins?.[control]?.signal!=='GPIO_Output')
        throw new Error(control+' 正由 '+id+' 使用，请先解除控制引脚绑定');
    }
    for(const [,pin] of assigned) if(!old.has(pin.signal)&&!required.includes(pin.signal!))
      throw new Error('当前 '+id+' 模式未启用 '+pin.signal+'，请先修改外设参数。');
    const groups = busGroups[owner];
    if(project.device.id.includes('STM32F1') && groups && !groups.some(group=>assigned.every(([name])=>group.includes(name))))
      throw new Error('引脚冲突：'+id+' 必须使用同一组 AFIO 重映射。');
  }
  const dcmi = project.peripherals?.DCMI;
  const needed = dcmi?.mode && dcmi.mode!=='Disabled' ? cameraSignals(dcmi.params??{}) : [];
  for (const prefix of ['FSMC','FMC']) needed.push(...memorySignals(project,prefix));
  for (const signal of needed) {
    if (old.has(signal) && !now.has(signal))
      throw new Error('引脚冲突：'+signal+' 已被启用的外设占用，请先修改外设模式或关闭对应的存储区。');
  }
}

// Validate the complete pin plan before committing any of it to the project.
import {saiSignals} from '../../src/core/sai.js';
export function planActivation(project: ProjectFile, state: GuiState, change: Change) {
  const k = change.instance,
    enable = !!change.mode && change.mode !== 'Disabled';
  if (enable && /^TIM\d+$/.test(k) && !state.peripherals.some(p => p.instance === k)) {
    throw new Error('当前芯片不支持 ' + k);
  }
  const memory = controller.test(k) || bank.test(k);
  const prefix = state.pins.some((p) => p.candidates.includes('FMC_NE1')) ? 'FMC' : 'FSMC';
  const current = project.peripherals ?? {};
  const next = { ...current };
  const pins = { ...project.pins };
  let needed: string[] = [];
  const message = (text: string) => new Error('引脚冲突：' + k + ' 未启用。' + text);
  if (memory) {
    const prior = memorySignals(project, prefix);
    delete next.FMC;
    delete next.FSMC;
    if (controller.test(k)) {
      if (!enable) {
        for (const id of Object.keys(next)) if (bank.test(id)) delete next[id];
      } else if (!prior.size)
        next.FSMC_NOR1 = {
          mode: 'Enabled',
          params: { bank: '1', chipSelect: 'NE1', dataWidth: '16', memoryType: 'lcd' },
        };
    } else if (!enable) delete next[k];
    else next[k] = { ...current[k], mode: 'Enabled', params: { ...current[k]?.params, ...change.params } };
    const used = new Set<string>();
    for (const [id,c] of Object.entries(next)) {
      if (!bank.test(id) || c.mode!=='Enabled') continue;
      const select = bankSignals(id,c,prefix).find(s=>/_(NE|SDNE)[0-4]$/.test(s));
      if (!select) continue;
      if (used.has(select)) throw message(select+' 已被其他存储区占用');
      used.add(select);
    }
    const selected = memorySignals({ ...project, peripherals: next }, prefix);
    for (const [pin, c] of Object.entries(pins)) {
      if (
        c.signal &&
        match(prefix, c.signal) &&
        !selected.has(c.signal) &&
        (!selected.size || prior.has(c.signal))
      )
        delete pins[pin];
    }
    needed = [...selected];
  } else if (enable && (!current[k]?.mode || current[k]?.mode === 'Disabled')) {
    const other = k.replace(/^(SPI|I2S)(\d+)$/, (_, kind, n) => (kind === 'SPI' ? 'I2S' : 'SPI') + n);
    if (other !== k && current[other]?.mode && current[other]?.mode !== 'Disabled')
      throw message(other + ' 已使用同一硬件接口，请先停用 ' + other + '。');
    needed = requirements(state, k);
  }
  if (enable && project.device.id.includes('STM32F0') && /^(TSSOP20|UFQFPN28)$/.test(project.device.package)) {
    if (k === 'USB' && (pins.PA9?.signal || pins.PA10?.signal)) throw message('USB 与 PA9、PA10 共用封装引脚，请先解除冲突。');
  }
  if (enable && ['USB','CAN','CAN1'].includes(k) && usbConflict(project.device.id, id =>
    id === k || Boolean(current[id]?.mode && current[id]?.mode !== 'Disabled'))) {
    throw message('USB 和 CAN 共用专用 SRAM，重映射引脚后仍不能同时使用。');
  }
  if(enable && k==='SAI1'){
    const params={...current[k]?.params,...change.params};
    needed=saiSignals(params);
    for(const [name,pin] of Object.entries(pins)){
      if(pin.signal?.startsWith('SAI1_')&&!needed.includes(pin.signal)
         && !pin.signal.startsWith('SAI1_MCLK_'+(params.block==='B'?'B':'A')))delete pins[name];
    }
  }
  if (enable && k === 'USB_OTG_FS' && project.device.id.includes('STM32F1')) {
    needed = otgSignals({...current[k]?.params, ...change.params});
    for (const [name,cfg] of Object.entries(pins))
      if (match(k,cfg.signal) && !needed.includes(cfg.signal)) delete pins[name];
  }
  if (enable && /^USB_OTG_(FS|HS)$/.test(k) && project.device.id.includes('STM32F4')) {
    const other = k === 'USB_OTG_FS' ? 'USB_OTG_HS' : 'USB_OTG_FS';
    if (current[other]?.mode && current[other]?.mode !== 'Disabled')
      throw message('当前工程使用单个 USB 协议栈，请先关闭 ' + other + '。');
    const phy = Object.values(pins).some(p=>p.signal?.startsWith(k+'_ULPI_')) ? 'ulpi' : 'internal';
    needed = f4Signals(k, {phy, ...current[k]?.params, ...change.params});
    for (const [name,cfg] of Object.entries(pins))
      if (match(k,cfg.signal) && !needed.includes(cfg.signal)) delete pins[name];
  }
  if (enable && /^U(S)?ART\d+$/.test(k)) {
    needed = serialRoles(change.mode!, {...current[k]?.params,...change.params}).map(role=>k+'_'+role);
    for(const [name,pin] of Object.entries(pins))
      if (pin.signal?.startsWith(k+'_') && !needed.includes(pin.signal)) delete pins[name];
  }
  if (enable && /^I2C\d+$/.test(k)) {
    needed = i2cSignals({ ...current[k]?.params, ...change.params }).map(signal => k + '_' + signal);
    for (const [name, pin] of Object.entries(pins)) {
      if (pin.signal === k + '_SMBA' && !needed.includes(pin.signal)) delete pins[name];
    }
  }
  if (k === 'RTC') {
    const p = { ...current.RTC?.params, ...change.params };
    const lse = enable && (p.clockSource ?? 'lse') === 'lse';
    if (lse && state.pins.some(pin => pin.candidates.includes('RCC_OSC32_IN')))
      needed = ['RCC_OSC32_IN', 'RCC_OSC32_OUT'];
    const useOutput = p.calibrationOutput || (p.output && p.output !== 'disable');
    if (enable && (useOutput || p.timestampEnable)) {
      needed.push(project.device.id.includes('STM32F4') ? 'RTC_AF1' :
        project.device.id.includes('STM32F1') ? 'RTC_OUT' :
        p.timestampEnable ? 'RTC_TS' : p.calibrationOutput ? 'RTC_OUT_CALIB' : 'RTC_OUT_ALARM');
    }
    for (const [name,pin] of Object.entries(pins)) {
      if (!pin.signal || needed.includes(pin.signal)) continue;
      if (/^RTC_(OUT|OUT_CALIB|OUT_ALARM|TS|AF1)$/.test(pin.signal)) delete pins[name];
      if (current.RTC?.mode && (current.RTC.params?.clockSource ?? 'lse') === 'lse' &&
          !project.rcc?.lse && project.rcc?.mco !== 'lse' && /^RCC_OSC32_(IN|OUT)$/.test(pin.signal)) delete pins[name];
    }
  }
  if (k==='ETH') {
    const previous=current.ETH?.params;
    const p=ethSettings(enable?{...previous,...change.params}:{});
    const old=String(previous?.phyResetPin??'none');
    const target=enable&&p.phyReset?p.phyResetPin:'none';
    if(previous?.phyReset&&old!==target&&pins[old]?.label==='ETH_PHY_RESET'&&pins[old]?.signal==='GPIO_Output')delete pins[old];
    if(target!=='none'){
      const existing=pins[target];
      if(!state.pins.some(pin=>pin.name===target&&pin.candidates.includes('GPIO_Output')))
        throw message(target+' 不是有效的复位引脚');
      if(existing&&!(old===target&&previous?.phyReset&&existing.label==='ETH_PHY_RESET'&&existing.signal==='GPIO_Output'))
        throw message(target+' 已被 '+existing.signal+' 占用');
      pins[target]={...existing,signal:'GPIO_Output',init:'high',label:'ETH_PHY_RESET'};
    }
    if(enable){
      needed=ethSignals(p.interface);
      const remap=p.remap??(pins.PD9?.signal==='ETH_RXD0');
      const f1=state.project.family==='STM32F1';
      const removed=new Map<string,typeof pins[string]>();
      for(const [name,pin] of Object.entries(pins)){
        if(!pin.signal?.startsWith('ETH_')||pin.signal==='ETH_PPS_OUT')continue;
        if(!needed.includes(pin.signal)||(f1&&ethGroup[pin.signal]&&ethGroup[pin.signal]![Number(remap)]!==name)){
          removed.set(pin.signal,pin);
          delete pins[name];
        }
      }
      if(f1)for(const signal of needed){
        const target=ethGroup[signal]?.[Number(remap)];
        if(!target||pins[target]?.signal===signal)continue;
        if(!state.pins.some(pin=>pin.name===target&&pin.candidates.includes(signal)))throw message('当前封装不支持 '+target+' 的 '+signal);
        if(pins[target])throw message(target+' 已被 '+pins[target]!.signal+' 占用');
        pins[target]={...removed.get(signal),signal};
      }
    }
  }
  if (enable && k==='DCMI') {
    needed = cameraSignals({...current[k]?.params,...change.params});
    for (const [name,pin] of Object.entries(pins)) {
      if(pin.signal?.startsWith('DCMI_')&&!needed.includes(pin.signal))delete pins[name];
    }
  }
  if (enable && k==='SDIO') {
    const params={...current[k]?.params,...change.params};
    const bus=sdioSettings({mode:change.mode!,params});
    needed=sdioSignals(bus.busWidth);
    for(const [name,pin] of Object.entries(pins))
      if(pin.signal?.startsWith('SDIO_')&&!needed.includes(pin.signal))delete pins[name];
  }
  if (enable && tscPort.test(k)) {
    const params={...current[k]?.params,...change.params};
    const pads=state.pins.flatMap(p=>p.candidates.filter(s=>tscPad.test(s)).map(signal=>({name:p.name,signal})))
      .sort((a,b)=>a.signal.localeCompare(b.signal));
    const assigned=()=>Object.values(pins).map(p=>p.signal);
    // Freeze inferred roles before adding pads to an older project.
    for(const g of tscGroups(assigned(),params))params['sample'+g.group]=g.sample;
    const put=(signal:string,name?:string)=>{
      const target=state.pins.find(p=>(!name||p.name===name)&&p.candidates.includes(signal));
      if(!target)throw message('当前封装不支持 '+signal);
      const old=pins[target.name];
      if(old&&old.signal!==signal)throw message(target.name+' 已被 '+(old.signal||old.label||'GPIO')+' 占用');
      pins[target.name]={...old,signal};
    };
    const drop=(signal:string)=>{
      for(const [name,p] of Object.entries(pins))if(p.signal===signal)delete pins[name];
    };
    if(!current[k]?.mode||current[k]?.mode==='Disabled'){
      if(!assigned().some(s=>tscPad.test(s))){
        put('TSC_G1_IO1');
        put('TSC_G1_IO4');
      }
      for(const g of tscGroups(assigned(),params)){
        if(!g.channels.length){
          const pair=pads.find(p=>p.signal.startsWith('TSC_G'+g.group+'_')&&p.signal!==g.sample&&!pins[p.name]);
          if(!pair)throw message('G'+g.group+' 没有配对引脚');
          put(pair.signal);
        }
      }
    }
    const key=String(change.params?.tscRoute??'');
    const value=String(change.params?.tscValue??'');
    if(key==='sync'){
      drop('TSC_SYNC');
      if(value!=='none')put('TSC_SYNC',value);
    }else if(/^sample[1-8]$/.test(key)){
      const group=Number(key.slice(-1));
      const row=tscGroups(assigned(),params).find(g=>g.group===group);
      if(value==='none'){
        row?.ios.forEach(drop);
        delete params[key];
      }else{
        const prefix='TSC_G'+group+'_';
        if(!value.startsWith(prefix)||!tscPad.test(value))throw message('采样引脚不属于当前组');
        if(row&&!row.ios.includes(value))drop(row.sample);
        put(value);
        if(!row){
          const peer=pads.find(p=>p.signal.startsWith(prefix)&&p.signal!==value&&!pins[p.name]);
          if(!peer)throw message('同组没有可用的电极引脚');
          put(peer.signal);
        }
        params[key]=value;
      }
    }else if(tscPad.test(key)){
      if(value==='true')put(key);
      else drop(key);
    }
    delete params.tscRoute;
    delete params.tscValue;
    const groups=tscGroups(assigned(),params);
    checkTscGroups(groups);
    for(const g of groups)params['sample'+g.group]=g.sample;
    next[k]={...current[k],mode:'Enabled',params};
    needed=[];
  }
  if (enable && auxiliary.test(k)) {
    // Work on the cloned pin plan. Replace a route only after checking its new pad.
    const assigned = (signal:string) => Object.keys(pins).find(n=>pins[n]?.signal===signal);
    const route = (signal:string, target:string) => {
      const old = assigned(signal);
      if (old === target) return;
      if (target !== 'none') {
        if (!state.pins.some(p=>p.name===target&&p.candidates.includes(signal)))
          throw message(target+' 不支持 '+signal);
        const used = pins[target];
        if (used) throw message(target+' 已被 '+(used.signal||used.label||'GPIO')+' 占用');
        pins[target] = { ...(old ? pins[old] : {}), signal };
      }
      if (old) delete pins[old];
    };
    const target = change.params?.routePin;
    const params = { ...current[k]?.params, ...change.params };
    if (comparator.test(k)) {
      const input = params.inverting ?? (current[k]?.mode && !assigned(k+'_INM') ? '1_4vref' : 'io');
      const out = String(target ?? assigned(k+'_OUT') ?? 'none');
      if (out === 'none') route(k+'_OUT','none');
      route(k+'_INP',k==='COMP1'?'PA1':'PA3');
      route(k+'_INM',input==='io'?compInput(k):'none');
      route(k+'_OUT',out);
    } else {
      const signal = k==='IRTIM'?'IR_OUT':'CEC';
      const options = state.pins.filter(p=>p.candidates.includes(signal)).map(p=>p.name);
      const defaultPin = k==='IRTIM'?'PB9':'PB8';
      const pin = String(target ?? assigned(signal) ?? (options.includes(defaultPin)?defaultPin:options[0]));
      if (pin==='none') throw message('必须选择 '+signal+' 引脚');
      route(signal,pin);
    }
    needed = [];
  }
  const serialBus = /^(SPI|I2S)\d+$/.test(k);
  if (enable && serialBus) {
    const params = { ...current[k]?.params, ...change.params };
    const owner = String(params.spiMode).startsWith('i2s') ? k.replace('SPI', 'I2S') : k;
    needed = busSignals(k, params).map(signal => owner + '_' + signal);
    for (const [name, pin] of Object.entries(pins)) {
      if (pin.signal?.startsWith(owner + '_') && !needed.includes(pin.signal)) delete pins[name];
    }
  }
  // Native editors have no React pin-sync effect. Validate channel changes
  // together with activation so a failed route never saves a partial edit.
  if (enable && change.routeAdcChannels && /^ADC\d*$/.test(k)) {
    const params = { ...current[k]?.params, ...change.params };
    const channels = Array.isArray(params.channels) ? params.channels.map(r => String(r.channel)) : [];
    for (let rank = 1; rank <= Number(params.injectedCount ?? 0); rank++) {
      channels.push(String(params['injectedChannel' + rank] ?? rank - 1));
    }
    needed = [...new Set(channels.filter(ch => /^\d+$/.test(ch)).map(ch => k + '_IN' + ch))];
    for (const [name, pin] of Object.entries(pins)) {
      if (pin.signal?.startsWith(k + '_IN') && !needed.includes(pin.signal)) delete pins[name];
    }
  }
  if (enable && change.routeTimerChannels && /^TIM\d+$/.test(k)) {
    const params = { ...current[k]?.params, ...change.params };
    const wanted = timerSignals(k, params);
    needed = [...wanted];
    for (const [name, pin] of Object.entries(pins)) {
      if (pin.signal?.startsWith(k + '_') && !wanted.has(pin.signal)) delete pins[name];
    }
  }
  if (change.routeDacChannels && /^DAC1?$/.test(k)) {
    const params = { ...current[k]?.params, ...change.params };
    needed = enable ? [1,2].filter(n => n === 1 ? params.out1 !== false : params.out2)
      .map(n => k + '_OUT' + n) : [];
    for (const [name, pin] of Object.entries(pins)) {
      if (pin.signal?.startsWith(k + '_OUT') && !needed.includes(pin.signal)) delete pins[name];
    }
    const old = String(current[k]?.params?.extiPin ?? 'PF9');
    const prev = pins[old];
    const owned = current[k]?.params?.externalTrigger && prev?.label === 'DAC_EXTI9' && prev.signal === 'GPIO_Input';
    const target = enable && params.externalTrigger ? String(params.extiPin ?? old) : '';
    if (owned && old !== target) delete pins[old];
    if (target) {
      if (!state.pins.some(pin => pin.name === target && pin.candidates.includes(k + '_EXTI9')))
        throw message('当前封装不支持 ' + target + ' 作为 DAC 触发源。');
      if (pins[target] && !(owned && old === target) || Object.entries(pins).some(([name,pin]) =>
          name !== target && pin.extiMode && /^P[A-Z]9$/.test(name)))
        throw message(target + ' 或 EXTI9 已被占用。');
      pins[target] = { ...pins[target], signal: 'GPIO_Input', label: 'DAC_EXTI9', extiLine: 9,
        extiMode: 'event', extiEdge: params.extiEdge === 'falling' || params.extiEdge === 'both' ? params.extiEdge : 'rising' };
    }
  }
  if (needed.length) {
    const live = state.pins.map((p) => ({
      ...p,
      signal: pins[p.name]?.signal ?? null,
      label: pins[p.name]?.label,
      extiMode: pins[p.name]?.extiMode,
    }));
    // Select the default route independently of other functions. Never silently
    // move a requested connection to a different physical pin to avoid a conflict.
    const defaults = live.map((p) =>
      p.signal && needed.includes(p.signal) ? p : { ...p, signal: null, label: undefined, extiMode: undefined },
    );
    let routed = change.routeTimerChannels && state.project.family === 'STM32F1'
      ? timerRoutePins(k, needed, defaults) : defaults;
    // F1 has a single AFIO selection per bus. Never mix the two pin groups,
    // including when only SCK and one data line are required.
    const groups = busGroups[k];
    if (project.device.id.includes('STM32F1') && groups) {
      const group = groups.find(names => needed.every(signal => {
        const existing = defaults.find(p => p.signal === signal);
        return existing ? names.includes(existing.name)
          : defaults.some(p => names.includes(p.name) && p.candidates.includes(signal));
      }));
      if (!group) throw message('所选信号不属于同一组 AFIO 映射，请检查时钟、数据与片选引脚。');
      routed = defaults.filter(p => group.includes(p.name));
    }
    const planned = autoRoute({ ...state, pins: routed }, k, needed);
    const conflicts: string[] = [];
    for (const [pin, signal] of planned) {
      const used = pins[pin.name];
      const owner = used?.signal || used?.extiMode || used?.label;
      if (owner) conflicts.push(signal + '：' + pin.name + ' 已被 ' + owner + ' 占用');
    }
    if (conflicts.length) throw message(conflicts.join('；') + '。请先释放引脚或调整配置。');
    const assigned = new Set([...live.map((p) => p.signal), ...planned.values()]);
    const missing = needed.filter((x) => !assigned.has(x));
    if (missing.length)
      throw message(
        missing
          .map((x) => {
            const options = live.filter((p) => p.candidates.includes(x));
            return (
              x +
              '：' +
              (options.length
                ? options
                    .map(
                      (p) =>
                        p.name +
                        ' 已被 ' +
                        (p.signal ?? p.label ?? p.extiMode ?? planned.get(p) ?? '其他功能') +
                        ' 占用',
                    )
                    .join('、')
                : '当前封装无可用引脚')
            );
          })
          .join('；') + '。请先释放引脚或调整配置。',
      );
    for (const [p, signal] of planned) pins[p.name] = { ...pins[p.name], signal };
  }
  return { pins, peripherals: next, memory };
}
