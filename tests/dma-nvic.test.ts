import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFiles } from '../src/codegen/writer.js';
import { expect, it } from 'vitest';
import { f0TimerVector } from "../src/codegen/f0.js";
import { splVector, dmaVectors, routing, vectorNames } from '../src/core/routes.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import type { DmaConfig } from '../src/core/types.js';
import db from '../src/core/cube-routes.json' with { type: 'json' };

const rx = (stream: string): DmaConfig => ({ request:'USART1_RX', stream, priority:'low', direction:'p2m' });
const tx = (stream: string): DmaConfig => ({ request:'USART1_TX', stream, priority:'low', direction:'m2p' });
const vector = (irq:string) => ({ irq, name:irq, enabled:true, preempt:2, sub:0 });

it('maps every request slot to exactly one NVIC row on every device', () => {
  for (const id of Object.keys(db.devices)) {
    const profile = routing(id)!;
    for (const [request, slots] of Object.entries(profile.routes)) {
      if (request === 'MEMTOMEM') continue;
      for (const stream of Object.keys(slots)) {
        const rows = vectorNames(id,request.split('_')[0]!,[{...rx(stream),request}]);
        const dma = rows.filter(r=>/^DMA[12]_/.test(r.irq));
        if (dma.length!==1 || dma[0]?.irq!==profile.slots[stream]) throw Error([id,request,stream].join(' '));
      }
    }
  }
});

it('keeps an explicit off setting across DMA edits and removes the last released vector', async () => {
  const p=await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
  p.peripherals={USART1:{mode:'Asynchronous',dma:[rx('DMA2 Stream2')],irqs:[{...vector('DMA2_Stream2_IRQn'),enabled:false}]}};
  const rows=dmaVectors(p,'USART1',[{...rx('DMA2 Stream5'),irqTc:true}]);
  expect(rows).toMatchObject([{irq:'DMA2_Stream5_IRQn',enabled:false,preempt:2}]);
  expect(dmaVectors(p,'USART1',[])).toEqual([]);
});

it('inherits the priority of an active shared owner', async () => {
  const p=await loadProjectFile('workspace/STM32F072CBTx/STM32F072CBTx.mgproj');
  p.peripherals={USART1:{mode:'Asynchronous'},SPI1:{mode:'Master',dma:[{...tx('DMA1 Channel3'),request:'SPI1_TX'}],irqs:[vector('DMA1_Channel2_3_IRQn')]}};
  expect(dmaVectors(p,'USART1',[tx('DMA1 Channel2')])).toMatchObject([{enabled:true,preempt:2}]);
});

it.each([
  ['STM32F072CBTx','DMA1 Channel3','DMA1 Channel2','DMA1_IT_TC3','DMA1_IT_TC2'],
  ['STM32F103C8Tx','DMA1 Channel5','DMA1 Channel4','DMA1_IT_TC5','DMA1_IT_TC4'],
  ['STM32F407ZGTx','DMA2 Stream2','DMA2 Stream7','DMA2_Stream2, DMA_IT_TCIF2','DMA2_Stream7, DMA_IT_TCIF7'],
] as const)('generates SPL events and exactly one ISR per selected vector on %s',async(id,a,b,flagA,flagB)=>{
  const p=await loadProjectFile('workspace/'+id+'/'+id+'.mgproj');
  const slots=routing(id)!.slots;
  const names=[...new Set([slots[a]!,slots[b]!])];
  p.pins={PA9:{signal:'USART1_TX'},PA10:{signal:'USART1_RX'}};
  p.nvic={forceDma:false};
  p.peripherals={USART1:{mode:'Asynchronous',dma:[rx(a),tx(b)],irqs:names.map(vector)}};
  const render=async()=>{
    const files=renderProject(await resolveProject(p)).filter(f=>f.path.startsWith('Core/Src/')&&f.path.endsWith('.c'));
    const root=await mkdtemp(join(tmpdir(),'hicode-dma-'));
    try {
      await writeFiles(root,files);
      const sources=await Promise.all(files.map(f=>readFile(join(root,f.path),'utf8')));
      return sources.join('\n');
    } finally {
      await rm(root,{recursive:true,force:true});
    }
  };
  const source=await render();
  for(const irq of names) expect(source.split('void '+irq.replace('_IRQn','_IRQHandler')+'(void)').length).toBe(2);
  for(const flag of [flagA,flagB])expect(source).toContain('DMA_ClearITPendingBit('+flag+');');
  for(const slot of [a,b])expect(source).toContain('DMA_ITConfig('+slot.replace(' ','_')+', DMA_IT_TC, ENABLE);');
  p.peripherals.USART1!.irqs![0]!.enabled=false;
  p.peripherals.USART1!.dma![0]!.irqTc=true;
  const disabled=await render();
  expect(disabled).not.toContain('DMA_ClearITPendingBit('+flagA+');');
  expect(disabled).not.toContain('DMA_ITConfig('+a.replace(' ','_')+',');
  if(names.length>1)expect(disabled).toContain('DMA_ClearITPendingBit('+flagB+');');
});

it('uses the SPL vector names and fills only the x8 TIM6 startup entry',()=>{
  expect(splVector('STM32F101RFTx','TIM11_IRQn')).toBe('TIM1_TRG_COM_TIM11_IRQn');
  expect(splVector('STM32F102C8Tx','ADC1_IRQn')).toBe('ADC1_2_IRQn');
  expect(splVector('STM32F048C6Ux','VDDIO2_IRQn')).toBe('PVD_VDDIO2_IRQn');
  for(const op of ['DCD','.word']){
    const startup='  '+op+' TIM3_IRQHandler ; TIM3\n  '+op+' 0 ; Reserved\n  '+op+' 0\n';
    expect(f0TimerVector(startup,'STM32F030C8Tx',true)).toContain('TIM6_IRQHandler\n  '+op+' 0');
    expect(f0TimerVector(startup,'STM32F030C6Tx',true)).toBe(startup);
    expect(f0TimerVector(startup,'STM32F030C8Tx',false)).toBe(startup);
  }
});
