import { cecDivider } from '../core/f0aux.js';
import type { ResolvedProject } from '../core/types.js';

// Initialization only. Application keys, IVs and payloads remain in user code.
export function extraModules(r: ResolvedProject) {
  const modules: { id: string; name: string; driver?: string; source?: string }[] = [];
  const cfg = r.file.peripherals ?? {};
  if (r.device.family.startsWith('STM32F1')) {
    if (!cfg.HDMI_CEC?.mode || !r.device.id.includes('STM32F100')) return modules;
    const p = cfg.HDMI_CEC.params ?? {};
    const irq = cfg.HDMI_CEC.irqs?.find(q=>q.irq==='CEC_IRQn'&&q.enabled);
    const nvic = irq && r.file.nvic?.initEnabled?.CEC_IRQn!==false && !r.file.nvic?.order?.includes('CEC_IRQn') ? `
    NVIC_InitTypeDef nvic;
    nvic.NVIC_IRQChannel = CEC_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = ${irq.preempt}U;
    nvic.NVIC_IRQChannelSubPriority = ${irq.sub}U;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);` : '';
    const handler = irq ? '\nvoid CEC_IRQHandler(void)\n{\n' +
      ['CEC_IT_TERR','CEC_IT_TBTRF','CEC_IT_RERR','CEC_IT_RBTF'].map(it=>
        '    if (CEC_GetITStatus('+it+') != RESET) {\n        CEC_ClearITPendingBit('+it+');\n    }\n').join('') + '}\n' : '';
    const remap = r.pins.some(pin => pin.signal === 'CEC' && pin.name === 'PB10');
    modules.push({ id: 'HDMI_CEC', name: 'stl_cec', driver: 'stm32f10x_cec.c', source: `#include "stm32f10x.h"
#include "stm32f10x_cec.h"
#include "misc.h"
#include "stm32f10x_gpio.h"
#include "stm32f10x_rcc.h"
#include "stl_cec.h"
void STL_HDMI_CEC_Init(void)
{
    GPIO_InitTypeDef gpio;
    CEC_InitTypeDef init;
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOB | RCC_APB2Periph_AFIO, ENABLE);
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_CEC, ENABLE);
    GPIO_PinRemapConfig(GPIO_Remap_CEC, ${remap ? 'ENABLE' : 'DISABLE'});
    GPIO_StructInit(&gpio);
    gpio.GPIO_Pin = GPIO_Pin_${remap ? 10 : 8};
    gpio.GPIO_Mode = GPIO_Mode_AF_OD;
    gpio.GPIO_Speed = GPIO_Speed_2MHz;
    GPIO_Init(GPIOB, &gpio);
    init.CEC_BitTimingMode = CEC_BitTiming${p.timing === 'free' ? 'ErrFree' : 'Std'}Mode;
    init.CEC_BitPeriodMode = CEC_BitPeriod${p.period === 'flex' ? 'Flexible' : 'Std'}Mode;
    CEC_Init(&init);
    CEC_OwnAddressConfig(${Number(p.address) & 15}U);
    CEC_SetPrescaler(${Number(p.prescaler ?? cecDivider(r.clock.pclk1)) & 16383}U);
${irq ? '    CEC_ITConfig(ENABLE);' : ''}${nvic}
    CEC_Cmd(ENABLE);
}
${handler}` });
    return modules;
  }
  for (const id of ['DMA2D','LTDC','SAI1']) {
    if (cfg[id]?.mode) modules.push({id, name: 'stl_' + (id === 'SAI1' ? 'sai' : id.toLowerCase())});
  }
  for (const id of ['RNG','HASH','CRYP']) {
    if (!cfg[id]?.mode || !r.device.peripherals.some(d => d.instance === id)) continue;
    const p = cfg[id].params ?? {};
    const data = ['1b','8b','16b','32b'].find(v => v === p.dataType) ?? '32b';
    const legacy = /STM32F41[57]/.test(r.device.id);
    const hash = (legacy ? ['sha1','md5'] : ['sha256','sha224','sha1','md5']).find(v => v === p.algorithm)
      ?? (legacy ? 'sha1' : 'sha256');
    const cipher = ['des','tdes','aes'].find(v => v === p.algorithm) ?? 'aes';
    const mode = p.mode === 'ecb' ? 'ECB' : cipher === 'aes' && p.mode === 'ctr' ? 'CTR' : 'CBC';
    const size = ['192','256'].find(v => v === p.keySize) ?? '128';
    const name = 'stl_' + id.toLowerCase();
    const driver = 'stm32f4xx_' + id.toLowerCase();
    const init = id === 'RNG' ? '    RNG_Cmd(ENABLE);' : id === 'HASH' ?
      `    HASH_StructInit(&init);
    init.HASH_AlgoSelection = HASH_AlgoSelection_${hash.toUpperCase()};
    init.HASH_AlgoMode = HASH_AlgoMode_${p.hashMode === 'hmac' ? 'HMAC' : 'HASH'};
    init.HASH_DataType = HASH_DataType_${data};
    HASH_Init(&init);` :
      `    CRYP_StructInit(&init);
    init.CRYP_AlgoDir = CRYP_AlgoDir_${p.direction === 'decrypt' ? 'Decrypt' : 'Encrypt'};
    init.CRYP_AlgoMode = CRYP_AlgoMode_${cipher.toUpperCase()}_${mode};
    init.CRYP_KeySize = CRYP_KeySize_${size}b;
    init.CRYP_DataType = CRYP_DataType_${data};
    CRYP_Init(&init);
    /* Load the application key and IV before enabling the engine. */`;
    modules.push({ id, name, driver: driver + '.c', source: `#include "stm32f4xx.h"
#include "stm32f4xx_rcc.h"
#include "${driver}.h"
#include "${name}.h"
void STL_${id}_Init(void)
{
${id === 'RNG' ? '' : '    ' + id + '_InitTypeDef init;'}
    RCC_AHB2PeriphClockCmd(RCC_AHB2Periph_${id}, ENABLE);
${init}
}
` });
  }
  return modules;
}
