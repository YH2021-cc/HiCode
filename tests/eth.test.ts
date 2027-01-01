import { expect, it } from 'vitest';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';
import { checkedEthSettings, ethSettings } from '../src/core/eth.js';

it.each(['STM32F107VCTx','STM32F407ZGTx'])('applies the PHY and buffer settings to the project driver on %s',async chip=>{
  const f1=chip.includes('F107');
  const pack=f1?'st.stm32f1':'st.stm32f4';
  const r=await resolveProject({
    schema:'mgcode.project/v2',name:'ethernet',
    device:{id:pack+'/'+chip,pack,package:f1?'LQFP100':'LQFP144'},
    sdk:{adapter:f1?'st-spl-f1':'st-spl-f4',mode:'reference',path:'packages/st.spl.f'+chip[6]},
    toolchain:{id:'cmake-gcc',compiler:'gcc'},
    clocks:{sources:{HSE:{enabled:true,freq:8000000}},targets:{SYSCLK:f1?72000000:168000000}},
    codegen:{outputDir:'out',generateProject:true,structure:'current'},
    pins:{},peripherals:{ETH:{mode:'Enabled',params:{
    interface:'rmii',phyType:'lan8720',phyAddress:0,rxDescriptors:7,txDescriptors:3,
    macAddress:'02:12:34:56:78:99',broadcast:false,receiveFlowControl:true
    }}}
  });
  const vendor=await planSdkFiles(r);
  const h=vendor.find(f=>f.path.endsWith(f1?'stm32_eth.h':'stm32f4x7_eth_conf.h'))!.content!;
  expect(h).toContain('#define PHY_SR 31U');
  expect(h).toContain(f1?'#define PHY_Speed_Status 4U':'#define PHY_SPEED_STATUS 4U');
  expect(h).toContain(f1?'#define PHY_Duplex_Status 16U':'#define PHY_DUPLEX_STATUS 16U');
  const files=renderProject(r);
  const src=files.find(f=>f.path.endsWith('/stl_eth.c'))!.content;
  if(!f1)expect(h).toMatch(/^#define CUSTOM_DRIVER_BUFFERS_CONFIG\s*\n#endif\s*\n#ifdef\s+CUSTOM_DRIVER_BUFFERS_CONFIG/m);
  expect(f1?src:h).toContain('#define ETH_RXBUFNB 7U');
  expect(f1?src:h).toContain('#define ETH_TXBUFNB 3U');
  expect(src).toContain('ETH_Init(&eth, 0U)');
  expect(src).toContain('ETH_BroadcastFramesReception_Disable');
  expect(src).toContain('ETH_ReceiveFlowControl_Enable');
  expect(src).not.toContain('NVIC_Init(');
  expect(files.find(f=>f.path.endsWith('/stl_eth_irq.c'))!.content).not.toContain('void ETH_IRQHandler');
});

it('keeps legacy ETH parameters editable and blocks invalid settings at generation',()=>{
  const legacy={macAddress:'01:00:00:00:00:aa',rxDMABurst:16};
  expect(ethSettings(legacy).rxDMABurst).toBe('16');
  expect(()=>checkedEthSettings(legacy)).toThrow(/MAC/);
  expect(()=>checkedEthSettings({rxDescriptors:0})).toThrow(/rxDescriptors/);
  expect(()=>checkedEthSettings({rxDMABurst:'3'})).toThrow(/DMA/);
  expect(checkedEthSettings({macAddress:'00:00:00:00:00:00'}).macAddress).toBe('02:00:00:00:00:01');
});
