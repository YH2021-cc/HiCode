import type { ResolvedProject } from '../core/types.js';
import { fsLayout, type UsbParams } from '../core/f1Usb.js';
import { renderUsbStatic, usbDescriptorData } from './usb.js';
import { packetApi, packetEngine } from './usbPackets.js';
import { lineCoding } from './f1Usb.js';

function descriptors(p: UsbParams, ulpi: boolean) {
  const d = usbDescriptorData({
    vid: String(p.vid ?? '0x0483'), pid: String(p.pid ?? '0x5710'),
    manufacturer: String(p.manufacturer ?? 'STMicroelectronics'),
    product: String(p.product ?? 'HiCode USB OTG Device'),
    serial: p.serialSource === 'uid' ? '0'.repeat(24) : String(p.serial ?? '000000000001'),
    maxPower: Number(p.maxPower ?? 100)
  }, {...p, ep0:64});
  const high = [...d.config];
  if (ulpi) {
    for (let i=0; i<high.length; i+=high[i]!) {
      if (high[i+1] !== 5) continue;
      if (high[i+3] === 2) {
        high[i+4]=0; high[i+5]=2; // high-speed bulk, 512 bytes
      } else high[i+6] = Math.min(16, 1 + Math.ceil(Math.log2(high[i+6]! * 8)));
    }
  }
  const tables = {Device:d.device, Lang:[4,3,9,4], Vendor:d.vendor, Product:d.product,
    Serial:d.serial, Config:high, FullConfig:d.config, Report:d.report};
  return `#include "usb_core.h"
#ifdef USB_OTG_HS_CORE
uint8_t USBD_DeviceQualifierDesc[10] = {10,6,0,2,0,0,0,64,1,0};
#endif
${Object.entries(tables).map(([name, bytes]) => `
uint8_t *USB_${name}(uint8_t speed, uint16_t *len)
{
    static uint8_t data[${bytes.length+4}] __attribute__((aligned(4))) = { ${bytes.join(', ')} };
    ${name==='Serial' && p.serialSource==='uid' ? `
    const volatile uint8_t *uid = (const volatile uint8_t *)0x1FFF7A10UL;
    unsigned i;
    for (i=0;i<12;i++) {
        data[2+4*i]="0123456789ABCDEF"[uid[i]>>4];
        data[4+4*i]="0123456789ABCDEF"[uid[i]&15];
    }` : ''}
    (void)speed;
    *len = ${bytes.length};
    return data;
}`).join('\n')}
USBD_DEVICE USR_desc = {USB_Device, USB_Lang, USB_Vendor, USB_Product, USB_Serial, USB_Product, USB_Product};
`;
}

export function renderF4Usb(r: ResolvedProject, id: string) {
  const cfg = r.file.peripherals![id]!;
  const p = cfg.params ?? {};
  const hs = id==='USB_OTG_HS';
  const core = hs?'HS':'FS';
  const host = p.usbRole==='host';
  const pins = r.pins.filter(x=>x.signal.startsWith(id+'_'));
  const ulpi = hs && pins.some(x=>x.signal.includes('_ULPI_'));
  const l = fsLayout(p);
  const irqConfig = cfg.irqs?.find(x=>x.irq==='OTG_'+core+'_IRQn');
  const wake = cfg.irqs?.find(x=>x.enabled && x.irq==='OTG_'+core+'_WKUP_IRQn');
  const line = hs ? 20 : 18;
  const ports = new Set(pins.map(x=>x.name[1]));
  const sw = /^P([A-K])([0-9]|1[0-5])$/.exec(String(p.vbusPin));
  const conf = `#pragma once
#include "stm32f4xx.h"
#define USE_USB_OTG_${core}
#define USE_${host?'HOST':'DEVICE'}_MODE
#define USB_OTG_${core}_CORE
#define USB_OTG_${ulpi?'ULPI':'EMBEDDED'}_PHY_ENABLED
${pins.some(x=>x.signal.endsWith('_VBUS'))?'#define VBUS_SENSING_ENABLED':''}
${pins.some(x=>x.signal.endsWith('_SOF'))?'#define USB_OTG_'+core+'_SOF_OUTPUT_ENABLED':''}
#define USB_OTG_MAX_EP0_SIZE 64
#define RX_FIFO_${core}_SIZE ${hs?512:128}
#define TX0_FIFO_${core}_SIZE ${hs?128:64}
#define TX1_FIFO_${core}_SIZE ${hs?320:96}
#define TX2_FIFO_${core}_SIZE ${hs?64:32}
#define TX3_FIFO_${core}_SIZE 0
#define TX4_FIFO_${core}_SIZE 0
#define TX5_FIFO_${core}_SIZE 0
#define TXH_NP_${core}_FIFOSIZ ${hs?256:96}
#define TXH_P_${core}_FIFOSIZ ${hs?256:96}
#define __ALIGN_BEGIN
#define __ALIGN_END __attribute__((aligned(4)))
#if defined(__GNUC__)
#define __packed __attribute__((packed))
#endif
`;
  const bsp = `#include "stm32f4xx.h"
#include "usb_bsp.h"
#include "misc.h"
void USB_OTG_BSP_Init(USB_OTG_CORE_HANDLE *pdev)
{
    GPIO_InitTypeDef gpio;
    (void)pdev;
    RCC_AHB1PeriphClockCmd(${Array.from(ports,x=>'RCC_AHB1Periph_GPIO'+x).join(' | ')||'RCC_AHB1Periph_GPIOA'}, ENABLE);
    ${hs?'RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_OTG_HS'+(ulpi?' | RCC_AHB1Periph_OTG_HS_ULPI':'')+', ENABLE);':'RCC_AHB2PeriphClockCmd(RCC_AHB2Periph_OTG_FS, ENABLE);'}
    GPIO_StructInit(&gpio);
    gpio.GPIO_Speed = GPIO_Speed_100MHz;
${pins.map(x=>{
  const port='GPIO'+x.name[1], n=x.name.slice(2), input=x.signal.endsWith('_VBUS');
  return `    gpio.GPIO_Pin = GPIO_Pin_${n};
    gpio.GPIO_Mode = ${input?'GPIO_Mode_IN':'GPIO_Mode_AF'};
    ${input?'':`GPIO_PinAFConfig(${port}, GPIO_PinSource${n}, GPIO_AF_${hs?(ulpi?'OTG2_HS':'OTG2_FS'):'OTG1_FS'});`}
    GPIO_Init(${port}, &gpio);`;
}).join('\n')}
}
void USB_OTG_BSP_EnableInterrupt(USB_OTG_CORE_HANDLE *pdev)
{
    NVIC_InitTypeDef irq;
    (void)pdev;
    irq.NVIC_IRQChannel = OTG_${core}_IRQn;
    irq.NVIC_IRQChannelPreemptionPriority = ${irqConfig?.preempt??2};
    irq.NVIC_IRQChannelSubPriority = ${irqConfig?.sub??0};
    irq.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&irq);
    ${wake ? `EXTI->PR = 1UL << ${line};
    EXTI->RTSR |= 1UL << ${line};
    EXTI->IMR |= 1UL << ${line};
    irq.NVIC_IRQChannel = OTG_${core}_WKUP_IRQn;
    irq.NVIC_IRQChannelPreemptionPriority = ${wake.preempt};
    irq.NVIC_IRQChannelSubPriority = ${wake.sub};
    NVIC_Init(&irq);` : ''}
}
void USB_OTG_BSP_DriveVBUS(USB_OTG_CORE_HANDLE *pdev,uint8_t state)
{
    (void)pdev;
    ${host && sw && p.vbusPin!==(hs?'PB13':'PA9')?`GPIO_WriteBit(GPIO${sw[1]}, GPIO_Pin_${sw[2]}, ${p.activeHigh===false?'!':''}state ? Bit_SET : Bit_RESET);`:'(void)state;'}
}
void USB_OTG_BSP_ConfigVBUS(USB_OTG_CORE_HANDLE *pdev) { USB_OTG_BSP_DriveVBUS(pdev,0); }
void USB_OTG_BSP_uDelay(const uint32_t us) { volatile uint32_t n=us*(SystemCoreClock/1000000U); while(n--) {} }
void USB_OTG_BSP_mDelay(const uint32_t ms) { USB_OTG_BSP_uDelay(ms*1000U); }
`;
  const header = `#pragma once
#include <stdint.h>
void STL_USB_Init(void);
${host?'void STL_USB_Process(void);':`
#define USB_CDC ${+l.cdc}
#define USB_CUSTOM ${+l.custom}
#define USB_IN_SIZE ${ulpi&&l.cdc?512:l.tx}
#define USB_OUT_SIZE ${ulpi&&l.cdc?512:l.rx}
#define USB_CDC_LINE_CODING ${lineCoding(p).join(', ')}
#define USB_${l.cdc?'CDC':'HID'}_Transmit USB_Transmit
${packetApi}`}`;

  const init = host
    ? `/* HiCode generated STM32F4 USB OTG ${core} host initialization */
#include "stm32f4xx.h"
#include "usbh_core.h"
#include "usbh_hid_core.h"
extern USBH_Class_cb_TypeDef STL_HID_cb;
#include "usbh_usr.h"
#include "usb_bsp.h"
#include "stl_usb.h"
USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
USBH_HOST USB_Host;
void STL_USB_Init(void) { USBH_Init(&USB_OTG_Core_dev, USB_OTG_${core}_CORE_ID, &USB_Host, &STL_HID_cb, &USR_Callbacks); }
void STL_USB_Process(void) { USBH_Process(&USB_OTG_Core_dev, &USB_Host); }
`
    : renderUsbStatic('stl_usb.c',r.templatesRoot,'usb_otg')
      .replace('USB_SELECTED_CORE', 'USB_OTG_'+core+'_CORE_ID')
      .replace('/* USB_PACKET_ENGINE */',packetEngine);
  const irq = host
    ? `/* HiCode generated STM32F4 USB OTG ${core} host interrupt */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usb_hcd_int.h"
#include "stl_usb.h"
extern USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
void OTG_${core}_IRQHandler(void) { USBH_OTG_ISR_Handler(&USB_OTG_Core_dev); }
`
    : `/* HiCode generated STM32F4 USB OTG ${core} device interrupt */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usb_dcd_int.h"
#include "stl_usb.h"
extern USB_OTG_CORE_HANDLE USB_OTG_dev;
void OTG_${core}_IRQHandler(void) { USBD_OTG_ISR_Handler(&USB_OTG_dev); }
`;
  const result = [
    { path: 'Core/Inc/usb_conf.h', content: conf },
    { path: 'Core/Inc/lcd_log.h', content: '/* HiCode generated LCD stubs */\n#ifndef LCD_LOG_H\n#define LCD_LOG_H\n#define LCD_LOG_Init() ((void)0)\n#define LCD_LOG_SetHeader(v) ((void)(v))\n#define LCD_LOG_SetFooter(v) ((void)(v))\n#define LCD_UsrLog(...) ((void)0)\n#define LCD_ErrLog(...) ((void)0)\n#endif\n' },
    { path: 'Core/Src/usb_bsp.c', content: bsp },
    { path: 'Core/Src/stl_usb.c', content: init },
    { path: 'Core/Src/stl_usb_irq.c', content: irq + (wake
      ? `void OTG_${core}_WKUP_IRQHandler(void) { EXTI->PR = 1UL << ${line}; }\n` : '') },
    { path: 'Core/Inc/stl_usb.h', content: header },
  ];
  if (host) {
    result.push(
      { path: 'Core/Inc/usbh_conf.h', content: renderUsbStatic('usbh_conf.h', r.templatesRoot, 'usb_host') },
      { path: 'Core/Inc/usbh_usr.h', content: renderUsbStatic('usbh_usr.h', r.templatesRoot, 'usb_host') },
      { path: 'Core/Inc/usbh_usr_lcd.h', content: renderUsbStatic('usbh_usr_lcd.h', r.templatesRoot, 'usb_host') },
      { path: 'Core/Src/usbh_usr.c', content: `/* HiCode generated USB host callbacks */
#include "usbh_usr.h"
static void HI(void) {}
static void HD(void) {}
static void HA(void) {}
static void HR(void) {}
static void HX(void) {}
static void HC(void) {}
static void HS(uint8_t s) { (void)s; }
static void HDe(void *d) { (void)d; }
static void HAd(void) {}
static void HCfg(USBH_CfgDesc_TypeDef *c, USBH_InterfaceDesc_TypeDef *i, USBH_EpDesc_TypeDef *e) { (void)c; (void)i; (void)e; }
static void HMa(void *v) { (void)v; }
static void HPr(void *v) { (void)v; }
static void HSe(void *v) { (void)v; }
static void HE(void) {}
static USBH_USR_Status HIn(void) { return USBH_USR_RESP_OK; }
static int HApp(void) { return 0; }
static void HNs(void) {}
static void HEr(void) {}
/* ST USB host lifecycle callbacks, dispatched during enumeration and host processing. */
USBH_Usr_cb_TypeDef USR_Callbacks = { HI, HD, HA, HR, HX, HC, HS, HDe, HAd, HCfg, HMa, HPr, HSe, HE, HIn, HApp, HNs, HEr };
` },
    );
  } else {
    result.push(
      { path: 'Core/Inc/usbd_conf.h', content: renderUsbStatic('usbd_conf.h', r.templatesRoot, 'usb_otg')
        .replace(/#define USBD_ITF_MAX_NUM.*/, '#define USBD_ITF_MAX_NUM '+(l.cdc?1:0))
        .replace(/#define USBD_SELF_POWERED.*/,p.selfPowered?'#define USBD_SELF_POWERED':'') },
      { path: 'Core/Inc/usbd_desc.h', content: renderUsbStatic('usbd_desc.h', r.templatesRoot, 'usb_otg') },
      { path: 'Core/Src/usbd_desc.c', content: descriptors(p,ulpi) },
      { path: 'Core/Src/usbd_usr.c', content: `#include "usbd_usr.h"
#include "stl_usb.h"
static void noop(void) {}
static void reset(uint8_t speed) { (void)speed; USB_ResetTransfers(); }
/* ST USB device lifecycle callbacks. Reset queued transfers on bus reset or disconnect. */
USBD_Usr_cb_TypeDef USR_cb = { noop, reset, noop, noop, noop, noop, USB_ResetTransfers };
` },
    );
  }
  return result;
}
