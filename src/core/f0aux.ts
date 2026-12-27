import { limits, vectorNames } from './routes.js';
import type { ProjectFile } from './types.js';

export const comparator = /^COMP[12]$/;
export const cec = /^(HDMI_CEC|CEC)$/;
export const auxiliary = /^(COMP[12]|HDMI_CEC|CEC|IRTIM)$/;
export const hasIrMux = (device:string) => /STM32F0(91|98)/.test(device);
export const cecDivider = (pclk:number) => Math.min(16383,Math.max(0,Math.round(pclk/20000)-1));
export const compInput = (id:string) => id==='COMP1'?'PA0':'PA2';

// Pinout edits must not disconnect an enabled function. Compare the final
// assignment so moving a signal between pads in a single edit stays possible.
export function validateAuxPins(project:ProjectFile,before:ProjectFile['pins']) {
  const pins=project.pins??{};
  for(const [id,cfg] of Object.entries(project.peripherals??{})){
    if(cfg.mode!=='Enabled'||!auxiliary.test(id))continue;
    const signals=comparator.test(id)?[id+'_INP',id+'_INM']:[id==='IRTIM'?'IR_OUT':'CEC'];
    for(const signal of signals){
      const old=Object.keys(before??{}).find(k=>before?.[k]?.signal===signal);
      const next=Object.keys(pins).find(k=>pins[k]?.signal===signal);
      if(old===next)continue;
      if(signal.endsWith('_INM')){
        if(next!==compInput(id)||cfg.params?.inverting&&cfg.params.inverting!=='io')
          throw Error('请先在 '+id+' 的 Inverting Input 中更换 '+signal+' 输入源');
      }else if(!next)throw Error(signal+' 正由 '+id+' 使用，请先更换引脚或关闭该外设');
    }
  }
}

// A shared vector has one priority, but the comparator EXTI and CEC interrupt
// sources are independently switchable. Do not change peer interrupt enables.
export function syncAuxIrq(project:ProjectFile, instance:string) {
  const cfg=project.peripherals?.[instance];
  if(!cfg || cfg.mode!=='Enabled' || !(comparator.test(instance)||cec.test(instance)))return;
  const id=project.device.id;
  const spec=vectorNames(id,instance,[])[0];
  if(!spec)return;
  const prev=cfg.irqs?.find(r=>r.irq===spec.irq);
  const peer=Object.entries(project.peripherals??{}).filter(([key,c])=>key!==instance&&c.mode&&c.mode!=='Disabled')
    .flatMap(([,c])=>c.irqs??[]).find(r=>r.irq===spec.irq&&r.enabled);
  const priority=peer??prev;
  const max=limits(id,project.nvic?.priorityGroup??4);
  const enabled=Boolean(cfg.params?.interrupt??prev?.enabled);
  cfg.irqs=[{...spec,enabled,preempt:Math.max(0,Math.min(max.preempt,priority?.preempt??0)),
    sub:Math.max(0,Math.min(max.sub,priority?.sub??0))}];
}
