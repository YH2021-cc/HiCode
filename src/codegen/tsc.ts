import {checkTscGroups,tscGroups,tscTiming} from '../core/tsc.js';
import type {PeripheralConfig, ResolvedProject} from '../core/types.js';

function mask(signals:string[]){
  return signals.reduce((bits,s)=>{
    const [,group,io]=/^TSC_G(\d+)_IO(\d+)$/.exec(s)!;
    return bits|(1<<((Number(group)-1)*4+Number(io)-1));
  },0);
}
const hex=(n:number)=>'0x'+(n>>>0).toString(16).toUpperCase()+'U';

export function touchSource(cfg:PeripheralConfig,pins:ResolvedProject['pins'],gpio:{clocks:string;lines:string}){
  const p=cfg.params??{};
  const t=tscTiming(p);
  const groups=tscGroups(pins.map(pin=>pin.signal),p);
  checkTscGroups(groups);
  const count=Math.max(...groups.map(g=>g.channels.length));
  const samples=mask(groups.map(g=>g.sample));
  const all=mask(groups.flatMap(g=>g.ios));
  const banks=Array.from({length:count},(_,index)=>{
    const used=groups.filter(g=>g.channels.length>index);
    const bits=mask(used.map(g=>g.channels[index]!));
    const enabled=used.reduce((v,g)=>v|(1<<(g.group-1)),0);
    const labels=used.map(g=>g.channels[index]).join(', ');
    return `    { ${hex(bits)}, ${hex(enabled)} }, /* Bank ${index}: ${labels} */`;
  });
  const control=1 | ((t.ctph-1)<<28) | ((t.ctpl-1)<<24) | ((t.pgpsc-1)<<12) | (t.mcv<<5)
    | (t.spread? (1<<16)|(t.ssd<<17)|(Number(t.sspsc)<<15):0)
    | (t.floating?16:0) | (pins.some(pin=>pin.signal==='TSC_SYNC')?(t.rising?12:4):0);
  const interrupt=cfg.irqs?.some(r=>r.enabled&&/^TSC?_IRQn$/.test(r.irq));
  const api=`#include <stdint.h>
#define STL_TSC_BANK_COUNT ${count}U
#define STL_TSC_COMPLETE 1U
#define STL_TSC_MAX_COUNT_ERROR 2U
/* Bank and group numbers are zero-based. Change bank only while idle. */
uint8_t STL_TSC_SelectBank(uint8_t bank);
void STL_TSC_Start(void);
uint32_t STL_TSC_Status(void);
uint32_t STL_TSC_Read(uint8_t group);
${interrupt?'/* Called by the TSC interrupt handler to latch and acknowledge events. */\nvoid STL_TSC_SaveEvents(void);\n':''}`;
  const source=`#include "stm32f0xx.h"
#include "stm32f0xx_gpio.h"
#include "stm32f0xx_rcc.h"
#include "stl_tsc.h"

/* One electrode per group per acquisition. See RM0091, TSC. */
static const struct { uint32_t channels, groups; } banks[STL_TSC_BANK_COUNT] = {
${banks.join('\n')}
};
${interrupt?'static volatile uint32_t events;\n':''}
uint8_t STL_TSC_SelectBank(uint8_t bank)
{
    if (bank >= STL_TSC_BANK_COUNT || (TSC->CR & 2U)) return 0U;
    TSC->IOCCR = banks[bank].channels;
    TSC->IOGCSR = banks[bank].groups;
    return 1U;
}

void STL_TSC_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
${gpio.clocks}
    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_TS, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    TSC->IER = 0U;
    TSC->CR = 0U;
    /* PGCLK /${t.divider}, high ${t.ctph} cycles, low ${t.ctpl} cycles. */
    TSC->CR = ${hex(control)};
    TSC->ICR = 3U;
    TSC->IOHCR &= ~${hex(all)};
    TSC->IOSCR = ${hex(samples)};
    (void)STL_TSC_SelectBank(0U);
${interrupt?'    events = 0U;\n    TSC->IER = 3U;\n':''}}

/* Allow the external capacitors to discharge before starting a new bank. */
void STL_TSC_Start(void)
{
    if (TSC->CR & 2U) return;
    TSC->ICR = 3U;
${interrupt?'    events = 0U;\n':''}    TSC->CR |= 2U;
}
${interrupt?`
void STL_TSC_SaveEvents(void)
{
    uint32_t pending = TSC->ISR & TSC->IER & 3U;
    events |= pending;
    TSC->ICR = pending;
}
`:''}
uint32_t STL_TSC_Status(void)
{
    return ${interrupt?'events | ':''}(TSC->ISR & 3U);
}

/* Read after completion and before switching banks. Group 1 is index 0. */
uint32_t STL_TSC_Read(uint8_t group)
{
    if (group >= 8U || !(TSC->IOGCSR & (1U << group))) return 0U;
    return TSC->IOGXCR[group];
}
`;
  return {source,api};
}
