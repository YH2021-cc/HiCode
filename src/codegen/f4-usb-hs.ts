import type { ResolvedProject } from '../core/types.js';
import { renderUsbStatic } from './usb.js';

function gpio(r: ResolvedProject) {
  const ports = new Map<string, number[]>();
  for (const pin of r.pins.filter((item) => item.signal.startsWith('USB_OTG_HS_'))) {
    const match = /^P([A-Z])(\d+)$/.exec(pin.name);
    if (!match) continue;
    const list = ports.get(match[1]!) ?? [];
    list.push(Number(match[2]));
    ports.set(match[1]!, list);
  }
  const clocks = [...ports.keys()].map((port) => `RCC_AHB1Periph_GPIO${port}`).join(' | ') || 'RCC_AHB1Periph_GPIOB';
  const lines: string[] = [];
  for (const [port, numbers] of ports) {
    for (const number of numbers) lines.push(`    GPIO_PinAFConfig(GPIO${port}, GPIO_PinSource${number}, GPIO_AF_OTG2_HS);`);
    lines.push(`    GPIO_InitStructure.GPIO_Pin = ${numbers.map((n) => `GPIO_Pin_${n}`).join(' | ')};`);
    lines.push(`    GPIO_Init(GPIO${port}, &GPIO_InitStructure);`);
  }
  return { clocks, lines: lines.join('\n') };
}

export function renderF4UsbHs(r: ResolvedProject): { path: string; content: string }[] {
  const usb = r.file.peripherals?.USB_OTG_HS;
  if (!usb?.mode) return [];
  const params = usb.params ?? {};
  const host = String(params.usbRole ?? 'device') === 'host';
  const g = gpio(r);
  const conf = `/* HiCode generated STM32F4 USB OTG HS configuration */
#ifndef __USB_CONF__H__
#define __USB_CONF__H__

#include "stm32f4xx.h"
#define USE_USB_OTG_HS
${host ? '#define USE_HOST_MODE' : '#define USE_DEVICE_MODE'}
#define USB_OTG_HS_CORE
#define USB_OTG_MAX_EP0_SIZE 64
#define RX_FIFO_HS_SIZE 512
#define TX0_FIFO_HS_SIZE 128
#define TX1_FIFO_HS_SIZE 372
#define TX2_FIFO_HS_SIZE 0
#define TX3_FIFO_HS_SIZE 0
#define TX4_FIFO_HS_SIZE 0
#define TX5_FIFO_HS_SIZE 0
#define TXH_NP_HS_FIFOSIZ 128
#define TXH_P_HS_FIFOSIZ 128
#define __ALIGN_BEGIN
#define __ALIGN_END __attribute__((aligned(4)))
#if defined(__GNUC__)
#define __packed __attribute__((packed))
#endif

#endif
`;
  const bsp = `/* HiCode generated STM32F4 USB OTG HS board support */
#include "stm32f4xx.h"
#include "usb_bsp.h"
#include "usb_core.h"

void USB_OTG_BSP_Init(USB_OTG_CORE_HANDLE *pdev)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    (void)pdev;
    RCC_AHB1PeriphClockCmd(${g.clocks}, ENABLE);
    RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_OTG_HS | RCC_AHB1Periph_OTG_HS_ULPI, ENABLE);
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_100MHz;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;
${g.lines}
}
void USB_OTG_BSP_EnableInterrupt(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; NVIC_EnableIRQ(OTG_HS_IRQn); }
void USB_OTG_BSP_DriveVBUS(USB_OTG_CORE_HANDLE *pdev, uint8_t state) { (void)pdev; (void)state; }
void USB_OTG_BSP_ConfigVBUS(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; }
void USB_OTG_BSP_uDelay(const uint32_t usec) { volatile uint32_t count = usec * (SystemCoreClock / 1000000U); while (count-- > 0U) {} }
void USB_OTG_BSP_mDelay(const uint32_t msec) { USB_OTG_BSP_uDelay(msec * 1000U); }
`;
  const init = host
    ? `/* HiCode generated STM32F4 USB OTG HS host initialization */
#include "stm32f4xx.h"
#include "usbh_core.h"
#include "usbh_hid_core.h"
#include "usbh_usr.h"
#include "usb_bsp.h"
#include "stl_usb.h"
USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
USBH_HOST USB_Host;
void STL_USB_Init(void) { USB_OTG_BSP_Init(&USB_OTG_Core_dev); USBH_Init(&USB_OTG_Core_dev, USB_OTG_HS_CORE_ID, &USB_Host, &HID_cb, &USR_Callbacks); }
void STL_USB_Process(void) { USBH_Process(&USB_OTG_Core_dev, &USB_Host); }
`
    : `/* HiCode generated STM32F4 USB OTG HS device initialization */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usbd_hid_core.h"
#include "usbd_desc.h"
#include "usbd_usr.h"
#include "usb_bsp.h"
#include "stl_usb.h"
USB_OTG_CORE_HANDLE USB_OTG_dev;
void STL_USB_Init(void) { USB_OTG_BSP_Init(&USB_OTG_dev); USBD_Init(&USB_OTG_dev, USB_OTG_HS_CORE_ID, &USR_desc, &USBD_HID_cb, &USR_cb); }
`;
  const irq = host
    ? `/* HiCode generated STM32F4 USB OTG HS host interrupt */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usb_hcd_int.h"
#include "stl_usb.h"
extern USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
void OTG_HS_IRQHandler(void) { USBH_OTG_ISR_Handler(&USB_OTG_Core_dev); }
`
    : `/* HiCode generated STM32F4 USB OTG HS device interrupt */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usb_dcd_int.h"
#include "stl_usb.h"
extern USB_OTG_CORE_HANDLE USB_OTG_dev;
void OTG_HS_IRQHandler(void) { USBD_OTG_ISR_Handler(&USB_OTG_dev); }
`;
  const result = [
    { path: 'Core/Inc/usb_conf.h', content: conf },
    { path: 'Core/Inc/lcd_log.h', content: '/* HiCode generated LCD stubs */\n#ifndef LCD_LOG_H\n#define LCD_LOG_H\n#define LCD_LOG_Init() ((void)0)\n#define LCD_LOG_SetHeader(v) ((void)(v))\n#define LCD_LOG_SetFooter(v) ((void)(v))\n#define LCD_UsrLog(...) ((void)0)\n#define LCD_ErrLog(...) ((void)0)\n#endif\n' },
    { path: 'Core/Src/usb_bsp.c', content: bsp },
    { path: 'Core/Src/stl_usb.c', content: init },
    { path: 'Core/Src/stl_usb_irq.c', content: irq },
    { path: 'Core/Inc/stl_usb.h', content: host
      ? '/* HiCode generated USB header */\n#ifndef STL_USB_H\n#define STL_USB_H\nvoid STL_USB_Init(void);\nvoid STL_USB_Process(void);\n#endif\n'
      : '/* HiCode generated USB header */\n#ifndef STL_USB_H\n#define STL_USB_H\nvoid STL_USB_Init(void);\n#endif\n' },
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
static USBH_USR_Status HIn(void) { return USBH_USR_NO_RESP; }
static int HApp(void) { return 0; }
static void HNs(void) {}
static void HEr(void) {}
USBH_Usr_cb_TypeDef USR_Callbacks = { HI, HD, HA, HR, HX, HC, HS, HDe, HAd, HCfg, HMa, HPr, HSe, HE, HIn, HApp, HNs, HEr };
` },
    );
  } else {
    const desc = renderUsbStatic('usbd_desc.c', r.templatesRoot, 'usb_otg')
      .replace(/#define USBD_VID\s+.*/, `#define USBD_VID ${String(params.vid ?? '0x0483')}`)
      .replace(/#define USBD_PID\s+.*/, `#define USBD_PID ${String(params.pid ?? '0x5711')}`);
    result.push(
      { path: 'Core/Inc/usbd_conf.h', content: renderUsbStatic('usbd_conf.h', r.templatesRoot, 'usb_otg') },
      { path: 'Core/Inc/usbd_desc.h', content: renderUsbStatic('usbd_desc.h', r.templatesRoot, 'usb_otg') },
      { path: 'Core/Src/usbd_desc.c', content: `#include "usb_conf.h"\n${desc}` },
      { path: 'Core/Src/usbd_usr.c', content: '/* HiCode generated USB callbacks */\n#include "usbd_usr.h"\nstatic void I(void) {}\nstatic void R(uint8_t s) { (void)s; }\nstatic void C(void) {}\nstatic void S(void) {}\nstatic void Re(void) {}\nstatic void Co(void) {}\nstatic void D(void) {}\nUSBD_Usr_cb_TypeDef USR_cb = { I, R, C, S, Re, Co, D };\n' },
    );
  }
  return result;
}
