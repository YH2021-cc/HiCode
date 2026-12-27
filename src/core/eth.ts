import type { ProjectFile } from './types.js';

export const ethDefaults = {
  interface:'rmii', phyType:'dp83848', phyAddress:1, phyReset:false, phyResetPin:'none',
  autoNegotiation:true, speed:'100', duplex:'full', macAddress:'02:00:00:00:00:01',
  receiveAll:false, promiscuous:false, broadcast:true, multicast:'none', unicast:'none',
  hashHigh:0, hashLow:0, pauseTime:0, receiveFlowControl:false, transmitFlowControl:false,
  zeroQuantaPause:false, pauseLowThreshold:'28', unicastPauseDetect:false, vlanTag:false, vlanId:0,
  dropChecksum:false, receiveStoreForward:true, transmitStoreForward:true, forwardErrorFrames:false,
  forwardUndersized:false, addressAlignedBeats:true, fixedBurst:false, rxDMABurst:'32', txDMABurst:'32',
  descriptorSkip:0, dmaArbitration:'roundrobin', rxDescriptors:4, txDescriptors:2,
  phyStatus:16, phySpeedMask:2, phyDuplexMask:4
};
export type EthSettings = typeof ethDefaults;
export function ethSettings(params:Record<string,unknown>={}) {
  const p:EthSettings & {remap?:boolean}={...ethDefaults};
  if(typeof params.remap==='boolean')p.remap=params.remap;
  for(const key of Object.keys(p) as (keyof EthSettings)[]){
    const v=params[key];
    if(typeof p[key]===typeof v) Object.assign(p,{[key]:v});
  }
  // Legacy projects may store numbers instead of option IDs.
  for(const k of ['rxDMABurst','txDMABurst','pauseLowThreshold','speed'] as const){
    if(typeof params[k]==='number')p[k]=String(params[k]);
  }
  if(p.macAddress==='00:00:00:00:00:00') p.macAddress=ethDefaults.macAddress;
  return p;
}

// Keep legacy files editable even if a saved value needs correction before generation.
export function checkedEthSettings(params?:Record<string,unknown>) {
  const p=ethSettings(params);
  for(const k of ['rxDMABurst','txDMABurst'] as const)
    if(!['1','2','4','8','16','32'].includes(p[k]))throw Error('无效的 ETH DMA 突发长度');
  if(!['4','28','144','256'].includes(p.pauseLowThreshold))throw Error('无效的 ETH 暂停阈值');
  if(!['dp83848','lan8720','ksz8081','generic'].includes(p.phyType))throw Error('无效的 PHY 型号');
  const limits={phyAddress:31,phyStatus:31,phySpeedMask:65535,phyDuplexMask:65535,
    hashHigh:0xffffffff,hashLow:0xffffffff,pauseTime:65535,vlanId:4095,descriptorSkip:31,rxDescriptors:16,txDescriptors:16};
  for(const k of Object.keys(limits) as (keyof typeof limits)[]){
    const min=['rxDescriptors','txDescriptors','phySpeedMask','phyDuplexMask'].includes(k)?1:0;
    if(!Number.isInteger(p[k])||p[k]<min||p[k]>limits[k])throw Error('ETH 参数超出范围 '+k);
  }
  if(!validMac(p.macAddress)) throw Error('请输入 6 组十六进制数构成的单播 MAC 地址');
  return p;
}
export function validMac(v:string) {
  return /^[\da-f]{2}(:[\da-f]{2}){5}$/i.test(v) && !(parseInt(v.slice(0,2),16)&1) && v!=='00:00:00:00:00:00';
}
export function ethSignals(media:string) {
  const common=['MDIO','MDC','RXD0','RXD1','TX_EN','TXD0','TXD1'];
  const extra=media==='mii'?['RX_CLK','TX_CLK','RX_DV','RX_ER','CRS','COL','RXD2','RXD3','TXD2','TXD3']:['REF_CLK','CRS_DV'];
  return [...common,...extra].map(x=>'ETH_'+x);
}
export const ethGroup:Record<string,string[]> = {
  ETH_CRS_DV:['PA7','PD8'],ETH_RX_DV:['PA7','PD8'],ETH_RXD0:['PC4','PD9'],
  ETH_RXD1:['PC5','PD10'],ETH_RXD2:['PB0','PD11'],ETH_RXD3:['PB1','PD12']
};
export function checkEthEdit(project:ProjectFile,before:ProjectFile['pins']){
  const cfg=project.peripherals?.ETH;
  if(!cfg?.mode||cfg.mode==='Disabled')return;
  const p=ethSettings(cfg.params);
  const needed=ethSignals(p.interface);
  const now=project.pins??{};
  const signals=Object.values(now).map(pin=>pin.signal);
  for(const {signal} of Object.values(before??{})){
    if(needed.includes(signal)&&!signals.includes(signal))throw Error(signal+' 已由 ETH 占用，请先更换接口或关闭 ETH');
  }
  const groups=new Set<number>();
  for(const [name,pin] of Object.entries(now)){
    if(!pin.signal?.startsWith('ETH_'))continue;
    if(!needed.includes(pin.signal)&&pin.signal!=='ETH_PPS_OUT'&&before?.[name]?.signal!==pin.signal)
      throw Error(pin.signal+' 与当前以太网接口不匹配');
    if(project.device.id.includes('STM32F1')&&ethGroup[pin.signal])groups.add(ethGroup[pin.signal]!.indexOf(name));
  }
  if(groups.size>1)throw Error('F1 接收引脚必须成组重映射，请在 ETH 参数页切换');
  if(p.phyReset && p.phyResetPin!=='none' && before?.[p.phyResetPin]?.label==='ETH_PHY_RESET'){
    const reset=now[p.phyResetPin];
    if(reset?.signal!=='GPIO_Output'||reset.label!=='ETH_PHY_RESET'||reset.init!=='high')
      throw Error(p.phyResetPin+' 已用于 PHY 复位，请先在 ETH 参数页解除绑定');
  }
}
