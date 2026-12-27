import { checkedEthSettings, ethSignals, ethGroup } from '../core/eth.js';
import type { ResolvedProject } from '../core/types.js';

// Apply only to the project's private copy. The two SPL drivers use different macro names.
export function ethDriverConfig(r:ResolvedProject,header:string){
  const p=checkedEthSettings(r.file.peripherals?.ETH?.params);
  const f1=r.device.family==='STM32F1';
  const [reg,speed,duplex]=p.phyType==='lan8720'?[31,4,16]:p.phyType==='ksz8081'?[30,1,4]:
    p.phyType==='generic'?[p.phyStatus,p.phySpeedMask,p.phyDuplexMask]:[16,2,4];
  const macros:Record<string,number>=f1?
    {PHY_SR:reg,PHY_Speed_Status:speed,PHY_Duplex_Status:duplex}:
    {PHY_SR:reg,PHY_SPEED_STATUS:speed,PHY_DUPLEX_STATUS:duplex,ETH_RXBUFNB:p.rxDescriptors,ETH_TXBUFNB:p.txDescriptors};
  // The F4 header otherwise falls back to five buffers in both directions.
  if(!f1&&/#ifdef\s+CUSTOM_DRIVER_BUFFERS_CONFIG\b/.test(header)){
    header=header.replace(/^([ \t]*)#ifdef\s+CUSTOM_DRIVER_BUFFERS_CONFIG\b/m,
      '#ifndef CUSTOM_DRIVER_BUFFERS_CONFIG\n#define CUSTOM_DRIVER_BUFFERS_CONFIG\n#endif\n$&');
  }
  for(const [key,value] of Object.entries(macros)){
    const pattern=new RegExp('^[ \\t]*#define[ \\t]+'+key+'[ \\t]+[^\\r\\n]*','m');
    if(!pattern.test(header))throw Error('ETH 驱动缺少 '+key);
    header=header.replace(pattern,'#define '+key+' '+value+'U');
  }
  return header;
}

export function renderEth(r:ResolvedProject,nvic:{irq:string;preempt:number;sub:number}[]){
  const cfg=r.file.peripherals!.ETH!;
  const p=checkedEthSettings(cfg.params);
  const f1=r.device.family==='STM32F1';
  if(p.interface==='mii'&&p.phyType==='lan8720')throw Error('LAN8720 仅支持 RMII，请先更换 PHY 型号');
  const driver=f1?'stm32_eth.h':'stm32f4x7_eth.h';
  const family=f1?'stm32f10x':'stm32f4xx';
  const media=p.interface==='mii'?'MII':'RMII';
  const enabled=(irq:string)=>!!cfg.irqs?.some(x=>x.enabled&&x.irq===irq)||nvic.some(x=>x.irq===irq);
  const irq=enabled('ETH_IRQn'), wake=enabled('ETH_WKUP_IRQn');
  const reset=p.phyReset&&p.phyResetPin!=='none'?p.phyResetPin:'';
  const pins=r.pins.filter(x=>x.signal.startsWith('ETH_'));
  const remap=f1&&(p.remap??pins.some(x=>ethGroup[x.signal]?.[1]===x.name));
  const used=new Set(r.pins.map(x=>x.name));
  const signals=ethSignals(p.interface);
  if(pins.some(x=>x.signal==='ETH_PPS_OUT'))signals.push('ETH_PPS_OUT');
  const ports=new Set<string>();
  const gpio=signals.map(signal=>{
    const configured=pins.find(x=>x.signal===signal);
    const group=f1?ethGroup[signal]?.[Number(remap)]:undefined;
    const pad=r.pkg.pins.find(x=>x.mux?.some(m=>m.signal===signal)&&(!group||x.name===group)&&
      (configured?x.name===configured.name:!used.has(x.name)&&x.name!==reset));
    if(!pad||!/^P[A-K]\d+$/.test(pad.name))throw Error('ETH 缺少可用的 '+signal+' 引脚，请检查接口和重映射');
    used.add(pad.name);
    const port='GPIO'+pad.name[1], n=Number(pad.name.slice(2));
    ports.add(port);
    const input=/^ETH_(REF_CLK|RX.*|TX_CLK|CRS.*|COL)$/.test(signal);
    const pull=configured?.pull??'none';
    const speed=({low:2,medium:f1?10:25,high:50,veryhigh:f1?50:100})[configured?.speed??'high'];
    const mode=input?({up:'IPU',down:'IPD',none:'IN_FLOATING'})[pull]:'AF_PP';
    return `    /* ${pad.name} · ${signal} */
    gpio.GPIO_Pin = GPIO_Pin_${n};
    gpio.GPIO_Speed = GPIO_Speed_${speed}MHz;
${f1?'    gpio.GPIO_Mode = GPIO_Mode_'+mode+';':`    GPIO_PinAFConfig(${port}, GPIO_PinSource${n}, GPIO_AF_ETH);
    gpio.GPIO_Mode = GPIO_Mode_AF;
    gpio.GPIO_OType = GPIO_OType_PP;
    gpio.GPIO_PuPd = GPIO_PuPd_${({none:'NOPULL',up:'UP',down:'DOWN'})[pull]};`}
    GPIO_Init(${port}, &gpio);`;
  }).join('\n');
  let pulse='';
  if(reset){
    const pin=r.pins.find(x=>x.name===reset);
    if(!/^P[A-K]\d+$/.test(reset)||!r.pkg.pins.some(x=>x.name===reset&&x.type==='io')||
      (pin&&(pin.signal!=='GPIO_Output'||pin.label!=='ETH_PHY_RESET')))throw Error(reset+' 不可用作 PHY 复位引脚');
    const port='GPIO'+reset[1], mask='GPIO_Pin_'+Number(reset.slice(2));
    ports.add(port);
    pulse=`    GPIO_SetBits(${port}, ${mask});
    gpio.GPIO_Pin = ${mask};
    gpio.GPIO_Speed = GPIO_Speed_2MHz;
${f1?'    gpio.GPIO_Mode = GPIO_Mode_Out_PP;':`    gpio.GPIO_Mode = GPIO_Mode_OUT;
    gpio.GPIO_OType = GPIO_OType_PP;
    gpio.GPIO_PuPd = GPIO_PuPd_NOPULL;`}
    GPIO_Init(${port}, &gpio);
    GPIO_ResetBits(${port}, ${mask});
    for (volatile uint32_t delay = SystemCoreClock / 100U; delay; --delay) {}
    GPIO_SetBits(${port}, ${mask});
    for (volatile uint32_t delay = SystemCoreClock / 100U; delay; --delay) {}`;
  }
  const bus=f1?'APB2':'AHB1', mac=f1?'AHB':'AHB1';
  const on=(v:boolean)=>v?'Enable':'Disable';
  const filter=(v:string)=>v==='hash'?'HashTable':v==='both'?'PerfectHashTable':'Perfect';
  const arb=p.dmaArbitration==='rxpriority'?'RxPriorTx':'RoundRobin_RxTx_'+(/^rx[234]$/.test(p.dmaArbitration)?p.dmaArbitration[2]:'1')+'_1';
  const address=p.macAddress.split(':').map(x=>'0x'+x).join(', ');
  const header=`#ifndef STL_ETH_H
#define STL_ETH_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
void STL_ETH_Init(void);
/* Nonzero only after PHY setup, descriptor initialization and MAC start.
 * This does not track subsequent cable or link changes. */
uint8_t STL_ETH_Initialized(void);
#ifdef __cplusplus
}
#endif
#endif
`;
  const includes=`#include "${family}.h"
#include "${driver}"
#include "stl_eth.h"${wake?'\n#include "'+family+'_exti.h"':''}`;
  const source=`/* HiCode SPL Ethernet · ${media} · ${p.phyType} */
${includes}

${f1?`#define ETH_RXBUFNB ${p.rxDescriptors}U
#define ETH_TXBUFNB ${p.txDescriptors}U
static ETH_DMADESCTypeDef DMARxDscrTab[ETH_RXBUFNB], DMATxDscrTab[ETH_TXBUFNB];
static uint32_t Rx_Buff[ETH_RXBUFNB][ETH_MAX_PACKET_SIZE / 4U];
static uint32_t Tx_Buff[ETH_TXBUFNB][ETH_MAX_PACKET_SIZE / 4U];`:
`/* Storage is allocated by the F4 SPL Ethernet driver. */
extern ETH_DMADESCTypeDef DMARxDscrTab[ETH_RXBUFNB], DMATxDscrTab[ETH_TXBUFNB];
extern uint8_t Rx_Buff[ETH_RXBUFNB][ETH_RX_BUF_SIZE], Tx_Buff[ETH_TXBUFNB][ETH_TX_BUF_SIZE];`}

static uint8_t initialized;
uint8_t STL_ETH_Initialized(void) { return initialized; }

void STL_ETH_Init(void)
{
    GPIO_InitTypeDef gpio;
    ETH_InitTypeDef eth;
    uint32_t timeout = 1000000U;
    uint8_t address[6] = { ${address} };
    initialized = 0U;
    RCC_${bus}PeriphClockCmd(${[...ports].map(port=>'RCC_'+bus+'Periph_'+port).join(' | ')}, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_${f1?'AFIO':'SYSCFG'}, ENABLE);
${f1?`    GPIO_PinRemapConfig(GPIO_Remap_ETH, ${remap?'ENABLE':'DISABLE'});
    GPIO_ETH_MediaInterfaceConfig(GPIO_ETH_MediaInterface_${media});`:`    SYSCFG_ETH_MediaInterfaceConfig(SYSCFG_ETH_MediaInterface_${media});`}
    GPIO_StructInit(&gpio);
${gpio}
${pulse}
    RCC_${mac}PeriphClockCmd(RCC_${mac}Periph_ETH_MAC | RCC_${mac}Periph_ETH_MAC_Tx | RCC_${mac}Periph_ETH_MAC_Rx, ENABLE);
    ETH_DeInit();
    ETH_SoftwareReset();
    /* The MAC cannot exit reset without the PHY reference clock. */
    while (ETH_GetSoftwareResetStatus() == SET) {
        if (--timeout == 0U) return;
    }
    ETH_StructInit(&eth);
    eth.ETH_AutoNegotiation = ETH_AutoNegotiation_${on(p.autoNegotiation)};
    eth.ETH_Speed = ETH_Speed_${p.speed==='10'?'10':'100'}M;
    eth.ETH_Mode = ETH_Mode_${p.duplex==='half'?'Half':'Full'}Duplex;
    eth.ETH_ReceiveAll = ETH_ReceiveAll_${on(p.receiveAll)};
    eth.ETH_PromiscuousMode = ETH_PromiscuousMode_${on(p.promiscuous)};
    eth.ETH_BroadcastFramesReception = ETH_BroadcastFramesReception_${on(p.broadcast)};
    eth.ETH_MulticastFramesFilter = ETH_MulticastFramesFilter_${p.multicast==='pass'?'None':filter(p.multicast)};
    eth.ETH_UnicastFramesFilter = ETH_UnicastFramesFilter_${filter(p.unicast)};
    eth.ETH_HashTableHigh = ${p.hashHigh}U;
    eth.ETH_HashTableLow = ${p.hashLow}U;
    eth.ETH_PauseTime = ${p.pauseTime}U;
    eth.ETH_ZeroQuantaPause = ETH_ZeroQuantaPause_${on(p.zeroQuantaPause)};
    eth.ETH_PauseLowThreshold = ETH_PauseLowThreshold_Minus${p.pauseLowThreshold};
    eth.ETH_UnicastPauseFrameDetect = ETH_UnicastPauseFrameDetect_${on(p.unicastPauseDetect)};
    eth.ETH_ReceiveFlowControl = ETH_ReceiveFlowControl_${on(p.receiveFlowControl)};
    eth.ETH_TransmitFlowControl = ETH_TransmitFlowControl_${on(p.transmitFlowControl)};
    eth.ETH_VLANTagComparison = ETH_VLANTagComparison_${p.vlanTag?12:16}Bit;
    eth.ETH_VLANTagIdentifier = ${p.vlanTag?p.vlanId:0}U;
    eth.ETH_ChecksumOffload = ETH_ChecksumOffload_${on(p.dropChecksum)};
    eth.ETH_DropTCPIPChecksumErrorFrame = ETH_DropTCPIPChecksumErrorFrame_${on(p.dropChecksum)};
    eth.ETH_ReceiveStoreForward = ETH_ReceiveStoreForward_${on(p.receiveStoreForward)};
    eth.ETH_TransmitStoreForward = ETH_TransmitStoreForward_${on(p.transmitStoreForward)};
    eth.ETH_ForwardErrorFrames = ETH_ForwardErrorFrames_${on(p.forwardErrorFrames)};
    eth.ETH_ForwardUndersizedGoodFrames = ETH_ForwardUndersizedGoodFrames_${on(p.forwardUndersized)};
    eth.ETH_AddressAlignedBeats = ETH_AddressAlignedBeats_${on(p.addressAlignedBeats)};
    eth.ETH_FixedBurst = ETH_FixedBurst_${on(p.fixedBurst)};
    eth.ETH_RxDMABurstLength = ETH_RxDMABurstLength_${p.rxDMABurst}Beat;
    eth.ETH_TxDMABurstLength = ETH_TxDMABurstLength_${p.txDMABurst}Beat;
    eth.ETH_DescriptorSkipLength = ${p.descriptorSkip}U;
    eth.ETH_DMAArbitration = ETH_DMAArbitration_${arb};
    if (!ETH_Init(&eth, ${p.phyAddress}U)) return;
    ETH_MACAddressConfig(ETH_MAC_Address0, address);
    ETH_DMATxDescChainInit(DMATxDscrTab, (uint8_t *)Tx_Buff, ETH_TXBUFNB);
    ETH_DMARxDescChainInit(DMARxDscrTab, (uint8_t *)Rx_Buff, ETH_RXBUFNB);
${irq?`    for (uint32_t i = 0; i < ETH_RXBUFNB; ++i) ETH_DMARxDescReceiveITConfig(&DMARxDscrTab[i], ENABLE);
    for (uint32_t i = 0; i < ETH_TXBUFNB; ++i) ETH_DMATxDescTransmitITConfig(&DMATxDscrTab[i], ENABLE);
    ETH_DMAITConfig(ETH_DMA_IT_NIS | ETH_DMA_IT_R | ETH_DMA_IT_T, ENABLE);`:''}
${wake?`    EXTI_InitTypeDef exti;
    EXTI_StructInit(&exti);
    exti.EXTI_Line = EXTI_Line19;
    exti.EXTI_Mode = EXTI_Mode_Interrupt;
    exti.EXTI_Trigger = EXTI_Trigger_Rising;
    exti.EXTI_LineCmd = ENABLE;
    EXTI_ClearITPendingBit(EXTI_Line19);
    EXTI_Init(&exti);
    ETH_MagicPacketDetectionCmd(ENABLE);
    ETH_MACITConfig(ETH_MAC_IT_PMT, ENABLE);`:''}
${nvic.filter(x=>/^ETH(_WKUP)?_IRQn$/.test(x.irq)).map(x=>`    {
        NVIC_InitTypeDef nvic;
        nvic.NVIC_IRQChannel = ${x.irq};
        nvic.NVIC_IRQChannelPreemptionPriority = ${x.preempt};
        nvic.NVIC_IRQChannelSubPriority = ${x.sub};
        nvic.NVIC_IRQChannelCmd = ENABLE;
        NVIC_Init(&nvic);
    }`).join('\n')}
    ETH_Start();
    initialized = 1U;
}
`;
  const handlers=`${includes}
${irq?`
void ETH_IRQHandler(void)
{
    uint32_t pending = ETH->DMASR & (ETH_DMA_IT_R | ETH_DMA_IT_T | ETH_DMA_IT_NIS);
    if (pending) ETH_DMAClearITPendingBit(pending);
}
`:''}
${wake?`
void ETH_WKUP_IRQHandler(void)
{
    (void)ETH->MACPMTCSR;
    EXTI_ClearITPendingBit(EXTI_Line19);
}
`:''}`;
  return {source,header,handlers};
}
