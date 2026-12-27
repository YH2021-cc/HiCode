import type { PeripheralConfig, ProjectFile } from './types.js';

export const tscPad = /^TSC_G([1-8])_IO([1-4])$/;
export const tscPort = /^(TSC|TOUCHSENSING)$/;
export const tscCounts = [255,511,1023,2047,4095,8191,16383];

export function tscTiming(p:Record<string,unknown>={}) {
  const number=(key:string,fallback:number,min:number,max:number)=>{
    const n=Number(p[key]??fallback);
    return Number.isInteger(n)?Math.min(max,Math.max(min,n)):fallback;
  };
  // The file stores the original one-based PGPSC selector and zero-based MCV.
  const pgpsc=number('pgpsc',1,1,8);
  const minLow=pgpsc===1?3:pgpsc===2?2:1;
  return {pgpsc,minLow,divider:2**(pgpsc-1),ctph:number('ctph',8,1,16),
    ctpl:number('ctpl',8,minLow,16),mcv:number('mcv',0,0,6),
    spread:!!p.spread,ssd:number('ssd',0,0,127),sspsc:!!p.sspsc,
    floating:!!p.floating,rising:!!p.rising};
}

export function tscIrq(cfg:PeripheralConfig) {
  const prev=cfg.irqs?.find(r=>r.irq==='TSC_IRQn'||r.irq==='TS_IRQn');
  return {irq:'TSC_IRQn',name:'Touch sensing controller interrupt',
    enabled:Boolean(cfg.params?.interrupt??prev?.enabled??false),
    preempt:Math.max(0,Math.min(3,prev?.preempt??1)),sub:0};
}

// Legacy projects stored pads but no capacitor role. Use the highest assigned
// IO in each group unless the user has explicitly picked one.
export function tscGroups(signals:string[],p:Record<string,unknown>={}) {
  const grouped=new Map<number,string[]>();
  for(const signal of signals){
    const match=tscPad.exec(signal);
    if(!match)continue;
    const group=Number(match[1]);
    if(!grouped.has(group))grouped.set(group,[]);
    grouped.get(group)!.push(signal);
  }
  return [...grouped].sort(([a],[b])=>a-b).map(([group,ios])=>{
    ios.sort();
    const sample=String(p['sample'+group]??ios.at(-1));
    return {group,ios,sample,channels:ios.filter(s=>s!==sample)};
  });
}

export function checkTscGroups(groups:ReturnType<typeof tscGroups>){
  if(!groups.length)throw Error('请在 Touch Channels 中至少配置一组采样电容和触摸电极');
  for(const g of groups)if(!g.ios.includes(g.sample)||!g.channels.length)
    throw Error('TSC G'+g.group+' 需要一个采样电容和至少一个触摸电极，请在 Touch Channels 中调整');
}

export function checkTscPinEdit(project:ProjectFile,before:ProjectFile['pins']){
  const cfg=project.peripherals?.TSC??project.peripherals?.TOUCHSENSING;
  if(cfg?.mode!=='Enabled')return;
  const collect=(pins:ProjectFile['pins'])=>Object.values(pins??{}).map(x=>x.signal).filter(s=>tscPad.test(s)).sort();
  const old=collect(before), next=collect(project.pins);
  if(old.join()===next.join())return;
  const groups=tscGroups(next,cfg.params);
  checkTscGroups(groups);
  for(const g of tscGroups(old,cfg.params)){
    if(groups.find(row=>row.group===g.group)?.sample!==g.sample)
      throw Error('请在 Touch Channels 中更换或移除 TSC G'+g.group+' 的采样电容');
  }
}
