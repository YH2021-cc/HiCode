import { packetApi } from './usbPackets.js';
import { fsLayout, type UsbParams } from '../core/f1Usb.js';
import type { PeripheralConfig } from '../core/types.js';

function control(value:unknown, high:boolean) {
  const pin = /^P([A-G])([0-9]|1[0-5])$/.exec(String(value));
  if (!pin) return '';
  return `GPIO_WriteBit(GPIO${pin[1]}, GPIO_Pin_${pin[2]}, ${high ? 'Bit_SET' : 'Bit_RESET'});`;
}

export function usbInterrupts(cfg: PeripheralConfig, otg = false) {
  const low = !!cfg.params?.lowPower;
  const names = otg ? ['OTG_FS_IRQn','OTG_FS_WKUP_IRQn'] :
    ['USB_LP_CAN1_RX0_IRQn','USB_HP_CAN1_TX_IRQn','USBWakeUp_IRQn'];
  return names.map((name,i) => {
    const irq = cfg.irqs?.find(x => x.irq === name);
    const wake = i === names.length-1;
    if (!(irq?.enabled ?? (wake ? low : i===0))) return '';
    return `${wake ? 'EXTI->PR = EXTI_Line18; EXTI->RTSR |= EXTI_Line18; EXTI->IMR |= EXTI_Line18;' : ''}
    nvic.NVIC_IRQChannel = ${name};
    nvic.NVIC_IRQChannelPreemptionPriority = ${irq?.preempt ?? 0};
    nvic.NVIC_IRQChannelSubPriority = ${irq?.sub ?? 0};
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);`;
  }).join('\n    ');
}

export function lineCoding(p: UsbParams) {
  const rate = Math.min(4000000,Math.max(1,Number(p.baudRate)||115200));
  const line = [0,8,16,24].map(n=>(rate>>>n)&255).concat([p.stopBits === '2'?2:0,
    p.parity==='odd'?1:p.parity==='even'?2:0,p.dataBits==='7'?7:8]);
  return line;
}

export function deviceFs(cfg: PeripheralConfig, div: number) {
  const p = cfg.params ?? {};
  const l = fsLayout(p);
  const line = lineCoding(p);
  const header = `#ifndef STL_USB_H
#define STL_USB_H
#include <stdint.h>
#define USB_EP_COUNT ${l.count}
#define USB_EP0_SIZE ${l.ep0}
#define USB_CDC ${+l.cdc}
#define USB_CUSTOM ${+l.custom}
#define USB_IN_SIZE ${l.tx}
#define USB_OUT_SIZE ${l.rx}
#define USB_CDC_LINE_CODING ${line.join(', ')}
${l.rows.map(row=>'#define '+row.address.replace('EP','ENDP').replace(' OUT','_RXADDR').replace(' IN','_TXADDR')+' '+row.offset).join('\n')}
extern volatile uint8_t PrevXferComplete;
extern uint8_t USB_LastReport[USB_IN_SIZE + 1];
void STL_USB_Init(void);
${packetApi}
#define USB_${l.cdc?'CDC':'HID'}_Transmit USB_Transmit
#endif
`;
  const init = `#include "stm32f10x.h"
#include "misc.h"
#include "usb_lib.h"
#include "hw_config.h"
#include "stl_usb.h"

void STL_USB_Init(void)
{
    NVIC_InitTypeDef nvic;
    /* USB_DM / USB_DP: GPIO_Pin_11 | GPIO_Pin_12 use the dedicated USB transceiver. */
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA, ENABLE);
    USB_Cable_Config(DISABLE);
    Set_USBClock();
    USB_Init();
    ${usbInterrupts(cfg)}
}
`;
  const irq = `#include "usb_lib.h"
#include "usb_istr.h"
#include "usb_int.h"
#include "hw_config.h"
void USB_LP_CAN1_RX0_IRQHandler(void) { USB_Istr(); }
void USB_HP_CAN1_TX_IRQHandler(void) { CTR_HP(); }
void USBWakeUp_IRQHandler(void) { EXTI->PR = EXTI_Line18; }
`;
  const hw = `#include "hw_config.h"
#include "usb_desc.h"
void Set_System(void) {}
void Set_USBClock(void)
{
    RCC_USBCLKConfig(RCC_USBCLKSource_PLLCLK_${div===1?'Div1':'1Div5'});
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_USB, ENABLE);
}
void USB_Cable_Config(FunctionalState state)
{
    ${p.disconnectPin ? 'if (state == ENABLE) '+control(p.disconnectPin,p.activeHigh===true)+' else '+control(p.disconnectPin,p.activeHigh!==true) : '(void)state;'}
}
void Enter_LowPowerMode(void) {}
void Leave_LowPowerMode(void) {}
void Get_SerialNum(void)
{
${p.serialSource==='uid'?`    const volatile uint8_t *uid = (const volatile uint8_t *)0x1FFFF7E8UL;
    const char hex[] = "0123456789ABCDEF";
    unsigned i;
    for (i=0; i<12; ++i) {
        Joystick_StringSerial[2+4*i] = hex[uid[i] >> 4];
        Joystick_StringSerial[4+4*i] = hex[uid[i] & 15];
    }`:''}
}
`;
  return {header,init,irq,hw};
}

export function otgBoard(p:UsbParams, cfg:PeripheralConfig) {
  const host=p.usbRole==='host'||p.usbRole==='otg';
  const power=host && p.vbusPin && p.vbusPin!=='PA9'?p.vbusPin:null;
  return `#include "stm32f10x.h"
#include "misc.h"
#include "usb_bsp.h"
void USB_OTG_BSP_Init(USB_OTG_CORE_HANDLE *pdev)
{
    GPIO_InitTypeDef gpio;
    (void)pdev;
    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_OTG_FS, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA, ENABLE);
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12${p.sofOutput?' | GPIO_Pin_8':''};
    GPIO_Init(GPIOA, &gpio);
    ${p.vbusSensing!==false?'gpio.GPIO_Pin = GPIO_Pin_9; gpio.GPIO_Mode = GPIO_Mode_IN_FLOATING; GPIO_Init(GPIOA, &gpio);':''}
    ${p.usbRole==='otg'?'gpio.GPIO_Pin = GPIO_Pin_10; gpio.GPIO_Mode = GPIO_Mode_IPU; GPIO_Init(GPIOA, &gpio);':''}
}
void USB_OTG_BSP_EnableInterrupt(USB_OTG_CORE_HANDLE *pdev)
{
    NVIC_InitTypeDef nvic;
    (void)pdev;
    ${usbInterrupts(cfg,true)}
}
void USB_OTG_BSP_DriveVBUS(USB_OTG_CORE_HANDLE *pdev, uint8_t state)
{
    (void)pdev;
    ${power?'if (state) '+control(power,p.activeHigh!==false)+' else '+control(power,p.activeHigh===false):'(void)state;'}
}
void USB_OTG_BSP_ConfigVBUS(USB_OTG_CORE_HANDLE *pdev) { USB_OTG_BSP_DriveVBUS(pdev,0); }
void USB_OTG_BSP_uDelay(const uint32_t us) { volatile uint32_t n = us * (SystemCoreClock/1000000U); while(n--) {} }
void USB_OTG_BSP_mDelay(const uint32_t ms) { USB_OTG_BSP_uDelay(ms*1000U); }

`;
}
