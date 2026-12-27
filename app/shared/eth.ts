import { ethSettings, validMac, type EthSettings } from '../../src/core/eth.js';
import type { GuiState, GuiPeripheral } from './types';

interface Field {
  key:string; label:string; hint:string; value:string|number;
  options?:{text:string;value:string|boolean}[]; min?:number; max?:number; textInput?:boolean;
}
export function ethModel(state:GuiState,port:GuiPeripheral) {
  const p=ethSettings(state.objectConfigs?.ETH?.params??port.params);
  const fields: {title:string;fields:Field[]}[]=[];
  const group=(title:string)=>{fields.push({title,fields:[]})};
  function add(f:Field){fields[fields.length-1]!.fields.push(f)}
  function choice(key:keyof EthSettings,label:string,hint:string,items:Record<string,string>|string[]){
    const options=Array.isArray(items)?items.map(value=>({value,text:value})):
      Object.entries(items).map(([value,text])=>({value,text}));
    add({key,label,hint,value:options.find(o=>o.value===p[key])?.text??options[0]!.text,options});
  }
  function flag(key:keyof EthSettings,label:string,hint:string) {
    add({key,label,hint,value:p[key]?'Enabled':'Disabled',options:[{text:'Disabled',value:false},{text:'Enabled',value:true}]});
  }
  function number(key:keyof EthSettings,label:string,hint:string,max:number,min=0) {
    add({key,label,hint,value:Number(p[key]),min,max});
  }
  const mii=p.interface==='mii';
  group('Media Interface');
  choice('interface','Media Interface','按原理图选择接口，修改时同步分配时钟和数据引脚。',{rmii:'RMII',mii:'MII'});
  add({key:'',label:'External Clock',hint:'由板上 PHY 或外部时钟源提供。请先核对实际接线。',value:mii?'RX_CLK / TX_CLK · 25 or 2.5 MHz':'REF_CLK · 50 MHz'});
  if(state.project.family==='STM32F1'&&state.pins.some(x=>x.name==='PD8'&&x.candidates.includes('ETH_RX_DV'))){
    const remap=state.pins.some(x=>x.name==='PD9'&&x.signal==='ETH_RXD0');
    add({key:'remap',label:'Receive Pins',hint:'F1 接收信号必须同时重映射。',value:remap?'Remap · Port D':'Default',options:[{text:'Default',value:false},{text:'Remap · Port D',value:true}]});
  }
  flag('autoNegotiation','Auto-Negotiation','启用后通过 PHY 状态寄存器确定链路速度和双工方式。');
  if(!p.autoNegotiation){
    choice('speed','Speed','手动设定链路速率。',{'10':'10 Mbps','100':'100 Mbps'});
    choice('duplex','Duplex','选择全双工或半双工。',{half:'Half Duplex',full:'Full Duplex'});
  }
  add({key:'macAddress',label:'MAC Address',hint:'填写唯一单播地址。默认值只用于单板调试，多块板必须分别设置。',value:p.macAddress,textInput:true});
  group('PHY Settings');
  choice('phyType','PHY','决定自动协商使用的状态寄存器和掩码。',{dp83848:'DP83848',...(!mii?{lan8720:'LAN8720'}:{}),ksz8081:'KSZ8081',generic:'Generic PHY'});
  number('phyAddress','PHY Address','选择由板上硬件决定的管理总线地址，范围 0 至 31。',31);
  const reset=p.phyReset?p.phyResetPin:'none';
  const routes=state.pins.filter(pin=>/^P[A-K]\d+$/.test(pin.name)&&(!pin.signal||pin.name===reset)&&pin.candidates.includes('GPIO_Output')).map(pin=>pin.name);
  add({key:'phyResetPin',label:'PHY Reset Pin',hint:'选择空闲 GPIO 为 PHY 提供低电平复位，禁用时释放该引脚。',value:reset==='none'?'Disabled':reset,
    options:[{text:'Disabled',value:'none'},...routes.map(value=>({text:value,value}))]});
  if(p.autoNegotiation&&p.phyType==='generic'){
    number('phyStatus','Status Register','输入 PHY 状态寄存器地址。',31);
    number('phySpeedMask','10 Mbps Mask','对应位置位代表 10 Mbps。使用十进制。',65535,1);
    number('phyDuplexMask','Full Duplex Mask','对应位置位代表全双工。使用十进制。',65535,1);
  }
  group('MAC Frame Filter');
  flag('receiveAll','Receive All','接收所有帧并保留过滤结果。');
  flag('promiscuous','Promiscuous Mode','忽略目的地址过滤。');
  flag('broadcast','Broadcast Frames','接收广播帧。');
  choice('multicast','Multicast Filter','选择多播地址匹配方式。',{none:'Perfect Filter',pass:'Pass All',hash:'Hash Filter',both:'Perfect and Hash'});
  choice('unicast','Unicast Filter','选择单播地址匹配方式。',{none:'Perfect Filter',hash:'Hash Filter',both:'Perfect and Hash'});
  if([p.multicast,p.unicast].some(x=>['hash','both'].includes(x))){
    number('hashHigh','Hash Table High','地址过滤表高 32 位，使用十进制。',4294967295);
    number('hashLow','Hash Table Low','地址过滤表低 32 位，使用十进制。',4294967295);
  }
  flag('vlanTag','VLAN Tag Comparison','比较 12 位 VLAN 标识。');
  if(p.vlanTag)number('vlanId','VLAN ID','配置 VLAN 标识。',4095);
  group('Flow Control');
  flag('receiveFlowControl','Receive Flow Control','接收对端暂停帧。');
  flag('transmitFlowControl','Transmit Flow Control','允许发送暂停帧。');
  number('pauseTime','Pause Time','设置暂停时间，单位为 512 个比特时间。',65535);
  choice('pauseLowThreshold','Pause Low Threshold','设置重复发送暂停帧的阈值。',['4','28','144','256']);
  flag('zeroQuantaPause','Zero Quanta Pause','允许发送暂停时间为零的控制帧。');
  flag('unicastPauseDetect','Unicast Pause Detection','识别发送至本机单播地址的暂停帧。');
  group('DMA Bus');
  flag('addressAlignedBeats','Address-Aligned Beats','按突发边界对齐总线访问。');
  flag('fixedBurst','Fixed Burst','使用固定长度的突发传输。');
  for(const dir of ['rx','tx'] as const)
    choice(dir==='rx'?'rxDMABurst':'txDMABurst',dir.toUpperCase()+' DMA Burst Length','每次突发传输的节拍数。',['1','2','4','8','16','32']);
  choice('dmaArbitration','DMA Arbitration','接收和发送共享总线时的仲裁比例。',{roundrobin:'Round-Robin · 1:1',rx2:'Round-Robin · 2:1',rx3:'Round-Robin · 3:1',rx4:'Round-Robin · 4:1',rxpriority:'RX Priority'});
  number('descriptorSkip','Descriptor Skip Length','描述符跳过的字数，仅用于环形布局，链式布局由指针定位。',31);
  group('DMA Frames');
  number('rxDescriptors','RX Descriptors','每个描述符需要一个完整的以太网帧缓冲区。',16,1);
  number('txDescriptors','TX Descriptors','配置发送描述符及缓冲区数量。',16,1);
  flag('receiveStoreForward','Receive Store and Forward','收到完整帧后再交给 DMA。');
  flag('transmitStoreForward','Transmit Store and Forward','缓冲完整帧后再发送。');
  flag('dropChecksum','Drop Checksum Errors','启用硬件校验并丢弃校验错误的帧。');
  flag('forwardErrorFrames','Forward Error Frames','允许转交错误帧。');
  flag('forwardUndersized','Forward Undersized Frames','允许转交无其他错误的短帧。');
  return fields;
}

export function ethChange(state:GuiState,{key,value}:{key:string;value:string|number}){
  const port=state.peripherals.find(p=>p.active&&p.instance==='ETH');
  if(!port)throw Error('请先启用 ETH');
  const f=ethModel(state,port).flatMap(g=>g.fields).find(x=>key&&x.key===key);
  if(!f)throw Error('当前接口不支持此设置');
  const v=f.options?f.options.find(o=>o.text===value)?.value:value;
  if(v===undefined)throw Error('无效的 ETH 选项');
  if(f.textInput && (typeof v!=='string'||!validMac(v)))throw Error('请填写有效的单播 MAC 地址，例如 02:00:00:00:00:01');
  if(f.min!==undefined && (typeof v!=='number'||!Number.isInteger(v)||v<f.min||v>f.max!))throw Error('ETH 参数超出范围');
  const params:Record<string,unknown>={[key]:v};
  if(key==='phyResetPin') params.phyReset=v!=='none';
  if(key==='interface'&&v==='mii'&&ethSettings(state.objectConfigs?.ETH?.params??port.params).phyType==='lan8720')throw Error('LAN8720 仅支持 RMII，请先更换 PHY 型号');
  return {instance:'ETH',mode:'Enabled',params};
}
