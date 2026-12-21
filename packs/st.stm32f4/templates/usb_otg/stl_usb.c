#include "stm32f4xx.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usbd_ioreq.h"
#include "usbd_req.h"
#include "usbd_usr.h"
#include "usb_dcd.h"
#include "stl_usb.h"

extern USBD_DEVICE USR_desc;
extern uint8_t *USB_Config(uint8_t speed, uint16_t *length);
extern uint8_t *USB_FullConfig(uint8_t speed, uint16_t *length);
extern uint8_t *USB_Report(uint8_t speed, uint16_t *length);
USB_OTG_CORE_HANDLE USB_OTG_dev;
static volatile uint8_t PrevXferComplete = 1;
static uint8_t USB_LastReport[USB_IN_SIZE + 4] __attribute__((aligned(4)));
static uint8_t control[12] __attribute__((aligned(4)));
#if USB_CDC
static uint8_t lineCoding[8] = { USB_CDC_LINE_CODING };
#else
static uint8_t idle, protocol = 1;
#endif
#if USB_OUT_SIZE
static uint8_t rxBuffer[USB_OUT_SIZE + 4] __attribute__((aligned(4)));
/* HiCode USB OUT hook, not an SPL API. Runs in USB IRQ context even on queue overflow.
 * data is valid for length bytes only during this call. Copy before returning and never block. */
void USB_ReceiveCallback(uint8_t *data, uint16_t length)
{
    (void)data; (void)length;
    /* USER CODE BEGIN USB_RX */
    /* USER CODE END USB_RX */
}
#endif
static uint16_t USB_PacketLimit(void)
{
#if USB_CDC
    return USB_OTG_dev.cfg.speed == USB_OTG_SPEED_HIGH ? 512 : 64;
#else
    return USB_IN_SIZE;
#endif
}
#define USB_IsConfigured() (USB_OTG_dev.dev.device_status == USB_OTG_CONFIGURED)
static void USB_SendEndpoint(uint8_t *data, uint16_t length)
{
    DCD_EP_Tx(&USB_OTG_dev, 0x81, data, length);
}

/* USB_PACKET_ENGINE */

static uint8_t openEndpoints(void *dev, uint8_t cfg)
{
    (void)cfg;
    USB_ResetTransfers();
#if USB_CDC
    DCD_EP_Open(dev, 0x81, USB_PacketLimit(), USB_OTG_EP_BULK);
    DCD_EP_Open(dev, 0x82, 8, USB_OTG_EP_INT);
    DCD_EP_Open(dev, 3, USB_PacketLimit(), USB_OTG_EP_BULK);
    DCD_EP_PrepareRx(dev, 3, rxBuffer, USB_PacketLimit());
#else
    protocol = 1; idle = 0;
    DCD_EP_Open(dev, 0x81, USB_IN_SIZE, USB_OTG_EP_INT);
#if USB_CUSTOM
    DCD_EP_Open(dev, 1, USB_OUT_SIZE, USB_OTG_EP_INT);
    DCD_EP_PrepareRx(dev, 1, rxBuffer, USB_OUT_SIZE);
#endif
#endif
    return USBD_OK;
}

static uint8_t closeEndpoints(void *dev, uint8_t cfg)
{
    (void)cfg;
    DCD_EP_Close(dev, 0x81);
#if USB_CDC
    DCD_EP_Close(dev, 0x82); DCD_EP_Close(dev, 3);
#elif USB_CUSTOM
    DCD_EP_Close(dev, 1);
#endif
    USB_ResetTransfers();
    return USBD_OK;
}

static uint8_t setupRequest(void *dev, USB_SETUP_REQ *req)
{
    uint8_t *data = control;
    uint16_t len = 1;
    control[0] = 0;
    switch ((req->bmRequest << 8) | req->bRequest) {
    case 0x810A: break; /* GET_INTERFACE */
    case 0x010B: if (!req->wValue) return USBD_OK; goto stall;
#if USB_CDC
    case 0x2120:
        if (req->wLength != 7) goto stall;
        USBD_CtlPrepareRx(dev, lineCoding, 7);
        return USBD_OK;
    case 0xA121: data = lineCoding; len = 7; break;
    case 0x2122: return USBD_OK;
#else
    case 0x8106:
        if ((req->wValue >> 8) == 0x22) data = USB_Report(0, &len);
        else if ((req->wValue >> 8) == 0x21) { data = USB_FullConfig(0, &len) + 18; len = 9; }
        else goto stall;
        break;
    case 0x210B: protocol = (uint8_t)req->wValue; return USBD_OK;
    case 0xA103: control[0] = protocol; break;
    case 0x210A: idle = req->wValue >> 8; return USBD_OK;
    case 0xA102: control[0] = idle; break;
    case 0xA101: data = USB_LastReport; len = USB_IN_SIZE; break;
    case 0x2109:
        if (!req->wLength || req->wLength > sizeof(control)) goto stall;
        USBD_CtlPrepareRx(dev, control, req->wLength);
        return USBD_OK;
#endif
    default: goto stall;
    }
    USBD_CtlSendData(dev, data, req->wLength < len ? req->wLength : len);
    return USBD_OK;
stall:
    USBD_CtlError(dev, req);
    return USBD_FAIL;
}
static uint8_t dataIn(void *dev, uint8_t ep)
{
    (void)dev;
    if (ep == 1) USB_InComplete();
    return USBD_OK;
}
static uint8_t dataOut(void *dev, uint8_t ep)
{
#if USB_OUT_SIZE
    USB_OTG_CORE_HANDLE *core = dev;
    if (ep == (USB_CDC ? 3 : 1)) {
        USB_OutReceived(rxBuffer, core->dev.out_ep[ep].xfer_count);
        DCD_EP_PrepareRx(dev, ep, rxBuffer, USB_CDC ? USB_PacketLimit() : USB_OUT_SIZE);
    }
#else
    (void)dev; (void)ep;
#endif
    return USBD_OK;
}
static uint8_t noop(void *dev) { (void)dev; return USBD_OK; }
/* ST USB device class dispatch for setup and endpoint events. IRQ handlers must not block. */
static USBD_Class_cb_TypeDef deviceClass = {
    openEndpoints, closeEndpoints, setupRequest, 0, noop, dataIn, dataOut, 0, noop, noop, USB_Config,
#ifdef USB_OTG_HS_CORE
    USB_FullConfig,
#endif
};
void STL_USB_Init(void)
{
    USBD_Init(&USB_OTG_dev, USB_SELECTED_CORE, &USR_desc, &deviceClass, &USR_cb);
}
