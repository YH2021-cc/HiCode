import { sdioClocks, sdioModes, sdioSettings, sdioSignals } from '../../src/core/sdio.js';
import type { GuiState, GuiPeripheral } from './types';

interface Field {
  label: string;
  key?: string;
  value: string | number;
  options?: {text: string; value: string | boolean}[];
  hint: string;
  min?: number;
  max?: number;
  bad?: boolean;
}

export function sdioModel(state: GuiState, port: GuiPeripheral) {
  const p = sdioSettings({mode:port.mode??'Enabled',params:port.params});
  const c = state.clock;
  const f1 = state.project.family === 'STM32F1';
  const clocks = sdioClocks(f1 ? c.hclk : c.inputHz*c.pllN/c.pllM/c.pllQ,p);
  const frequency = (hz:number) => !Number.isFinite(hz)||hz<=0 ? 'Unavailable' :
    hz>=1e6 ? Number((hz/1e6).toFixed(4))+' MHz' : Number((hz/1e3).toFixed(3))+' kHz';
  const modes = sdioModes.filter(m=>sdioSignals(sdioSettings({mode:m}).busWidth)
    .every(s=>state.pins.some(pin=>pin.candidates.includes(s))));
  const toggle = (key:string,label:string,on:boolean,hint:string): Field => ({
    key,label,hint,value:on?'Enabled':'Disabled',options:[{value:false,text:'Disabled'},{value:true,text:'Enabled'}]
  });
  const bus:Field[] = [
    {key:'mode',label:'Mode',value:p.mode,options:modes.map(text=>({value:text,text})),hint:'根据 SD 卡或 MMC 选择总线宽度。改变模式会同步分配或释放数据引脚。'},
    toggle('flowControl','Hardware Flow Control',p.flowControl,'在接收或发送缓冲区需要等待时暂停卡时钟。'),
    {label:'Data Lines',value:sdioSignals(p.busWidth).slice(2).map(s=>state.pins.find(pin=>pin.signal===s)?.name??'—').join(' · '),hint:'按 D0 到 D7 顺序列出当前数据引脚。'},
    {label:'Identification Clock · 1 bit',value:frequency(clocks.identification),hint:'初始化先使用单线低速时钟。应用程序完成卡识别和位宽协商后调用 STL_SDIO_ApplyTransferSettings 切换到传输配置。'},
    {label:'Transfer Clock',value:frequency(clocks.transfer),hint:'使用旁路时直通输入时钟，否则按分频值加二进行分频。请根据卡和板级布线选择速度。'}
  ];
  const clock:Field[] = [
    {label:f1?'SDIOCLK · HCLK':'SDIOCLK · PLLQ',value:frequency(clocks.input),hint:'来自时钟树的 SDIO 输入时钟。'},
    {key:'clockEdge',label:'Clock Edge',value:p.clockEdge==='falling'?'Falling Edge':'Rising Edge',hint:'选择锁存命令与数据的时钟边沿。',
      options:[{text:'Rising Edge',value:'rising'},{text:'Falling Edge',value:'falling'}]},
    toggle('clockBypass','Clock Divider Bypass',p.clockBypass,'旁路分频器时保留原分频值，仅在关闭旁路后生效。'),
    ...(!p.clockBypass?[{key:'clockDiv',label:'Clock Divider',value:p.clockDiv,min:0,max:255,options:[],hint:'输入 0 至 255，实际分频系数为该值加二。'}]:[]),
    toggle('clockPowerSave','Clock Power Save',p.clockPowerSave,'使能后在总线空闲时停止输出卡时钟。')
  ];
  return [{title:'SDIO Bus',fields:bus},{title:'SDIO Clock',fields:clock}];
}

export function sdioChange(state:GuiState,{key,value}:{key:string;value:string|number}) {
  const port = state.peripherals.find(p=>p.instance==='SDIO'&&p.active);
  if (!port) throw Error('请先启用 SDIO');
  const field = sdioModel(state,port).flatMap(g=>g.fields).find(f=>key&&key===f.key);
  if (!field) throw Error('当前模式不支持此设置');
  const chosen = field.options?.length ? field.options.find(o=>o.text===value)?.value : value;
  if (chosen===undefined || (!field.options?.length && (typeof chosen!=='number'||!Number.isInteger(chosen)||chosen<0||chosen>255)))
    throw Error('无效的 SDIO 选项或分频值');
  const mode = key==='mode'?String(chosen):sdioSettings({mode:port.mode??'Enabled',params:port.params}).mode;
  return {instance:'SDIO',mode,params:key==='mode'?{}:{[key]:chosen}};
}
