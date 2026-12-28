import { f0Branches } from '../../src/solver/f0Profile';
import type { GuiState, RccConfig } from './types';
import type { ProjectFile, PinConfig } from '../../src/core/types';

export function oscillatorRoute(state:GuiState,rcc:RccConfig) {
  const {family,deviceName}=state.project;
  const rtc=state.objectConfigs.RTC;
  const lse=rcc.lse || (family==='STM32F0'
    ? f0Branches(deviceName,state.clockOverrides,rcc,rtc?.params?.clockSource,id=>!!state.objectConfigs[id]?.mode).lse
    : (rtc?.mode&&(rtc.params?.clockSource??'lse')==='lse') || (family==='STM32F4'&&rcc.mco==='lse'));
  const required:Record<string,boolean>={
    RCC_OSC_IN:rcc.hse!=='off', RCC_OSC_OUT:rcc.hse==='on'||(family==='STM32F1'&&rcc.hse==='bypass'),
    RCC_OSC32_IN:!!lse, RCC_OSC32_OUT:!!lse,
  };
  const entries:{pin:string;signal:string|null}[]=[];
  for(const [signal,wanted] of Object.entries(required)){
    const pin=state.pins.find(p=>p.candidates.includes(signal));
    if(!pin)continue;
    if(wanted&&pin.signal!==signal)entries.push({pin:pin.name,signal});
    if(!wanted&&pin.signal===signal)entries.push({pin:pin.name,signal:null});
  }
  return entries;
}

const debugPads = [
  ['SYS_JTMS-SWDIO','SYS_SWDIO'], ['SYS_JTCK-SWCLK','SYS_SWCLK'],
  ['SYS_JTDI'], ['SYS_JTDO-TRACESWO','SYS_JTDO-SWO'], ['SYS_NJTRST','SYS_JTRST'],
];
const modes = {
  none: [], swd: [0,1], jtag4: [0,1,2,3], jtag5: [0,1,2,3,4], trace: [0,1,3],
};
export function debugRoute(state:GuiState, mode:keyof typeof modes) {
  const route = (modes[mode]??[]).map(index=>{
    const signals=debugPads[index]!;
    const pin=state.pins.find(p=>signals.some(s=>p.candidates.includes(s)));
    return pin && {pin:pin.name,signal:signals.find(s=>pin.candidates.includes(s))!};
  });
  return Object.hasOwn(modes,mode)&&route.every(Boolean) ? route as {pin:string;signal:string}[] : null;
}
export function setDebugPins(project:ProjectFile,state:GuiState,mode:keyof typeof modes) {
  const route=debugRoute(state,mode);
  if(!route)throw new Error('当前封装不支持所选调试接口');
  const pins={...project.pins};
  for(const [name,cfg] of Object.entries(pins))if(debugPads.some(signals=>signals.includes(cfg.signal)))delete pins[name];
  for(const {pin,signal} of route){
    if(pins[pin])throw new Error('引脚冲突：'+pin+' 已用于 '+pins[pin]!.signal);
    pins[pin]={signal};
  }
  project.pins=pins;
}

export type LineChange={fromPin?:boolean;line:number;pin:string;mode:'interrupt'|'event'|'disable';edge:'rising'|'falling'|'both'};
export function setExtiLine(project:ProjectFile,state:GuiState,{line,pin,mode,edge,fromPin}:LineChange) {
  if(!Number.isInteger(line)||line<0||line>15||!['interrupt','event','disable'].includes(mode)||
     !['rising','falling','both'].includes(edge))throw new Error('无效的 EXTI 配置');
  const pins:Record<string,PinConfig>={...project.pins};
  const previous=state.pins.find(p=>p.extiMode && p.index===line);
  if(fromPin&&previous&&previous.name!==pin)throw new Error('EXTI'+line+' 已由 '+previous.name+' 占用');
  const next=mode==='disable'?'':pin;
  if(previous&&previous.name!==next){
    const prior=pins[previous.name];
    if(!prior||prior.signal!=='GPIO_Input'||prior.label==='DAC_EXTI9')throw new Error('引脚冲突：请先修改关联外设配置');
    // Release an automatically allocated input, retaining a user-labeled or customized GPIO.
    if(!prior.extiAutoInput||prior.label||prior.pull||prior.locked){
      const clean={...prior};
      delete clean.extiAutoInput;delete clean.extiLine;delete clean.extiMode;delete clean.extiEdge;delete clean.extiPreempt;delete clean.extiSub;
      pins[previous.name]=clean;
    }else delete pins[previous.name];
  }
  if(mode!=='disable'){
    const p=state.pins.find(p=>p.name===pin && p.index===line && p.candidates.includes('GPIO_Input'));
    if(!p)throw new Error('当前封装不支持该 EXTI 引脚');
    if((p.signal&&p.signal!=='GPIO_Input')||p.label==='DAC_EXTI9'||p.signal&&pins[pin]?.locked)
      throw new Error('引脚冲突：'+pin+' 已用于 '+(p.label||p.signal));
    pins[pin]={...pins[pin],...(!pins[pin]?{extiAutoInput:true}:{}),signal:'GPIO_Input',extiLine:line,extiMode:mode,extiEdge:edge};
  }
  project.pins=pins;
}
