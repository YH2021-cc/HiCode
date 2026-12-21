import type { UsbParams } from '../core/f1Usb.js';

export function hostHidHeader(p: UsbParams) {
  return `
#ifndef STL_USB_HOST_HID_H
#define STL_USB_HOST_HID_H
#include <stdint.h>
typedef struct { int16_t x,y,wheel; uint16_t buttons; } STL_HID_Mouse;
/* Decoded mouse event from the HiCode host poll loop. Copy mouse data before returning. Do not block. */
void STL_HID_MouseReceived(uint8_t interfaceNumber,const STL_HID_Mouse *mouse);
/* Raw HID report from the HiCode host poll loop. Copy length bytes before the buffer is reused. Do not block. */
void STL_HID_RawReceived(uint8_t interfaceNumber,const uint8_t *data,uint16_t length);
#define STL_HID_MOUSE ${Number(p.hidInterfaces !== 'keyboard')}
#define STL_HID_KEYBOARD ${Number(p.hidInterfaces !== 'mouse')}
#define STL_HID_REPORT ${Number(p.hidProtocol === 'report')}
#define STL_HID_RAW ${Number(p.hidCallback === 'raw' || p.hidCallback === 'both')}
#define STL_HID_DECODE ${Number(p.hidCallback !== 'raw')}
#endif
`;
}

export const mouseParser = `/* Relative mouse input items, including non-byte-aligned axes and report IDs. */
typedef struct { uint16_t bit; uint8_t size; } HidField;
typedef struct { HidField x,y,wheel,buttons[16]; uint8_t id; } MouseLayout;
typedef struct { uint16_t page, size, count; uint8_t id; } HidGlobals;

static int parseMouse(MouseLayout *map, const uint8_t *d, unsigned len)
{
    HidGlobals g = {0}, saved[4];
    uint16_t use[16], minimum=0, bits[256]={0};
    unsigned depth=0, n=0, p=0;
    memset(map,0,sizeof(*map));
    while (p<len) {
        unsigned tag=d[p++], size=tag&3, v=0;
        if (size==3) size=4;
        if (tag==254 || p+size>len) return 0;
        for(unsigned i=0;i<size;i++) v |= (uint32_t)d[p++]<<(8*i);
        switch (tag&0xfc) {
        case 0x04: g.page=v; break;
        case 0x74: if(v>512) return 0; g.size=v; break;
        case 0x94: if(v>512) return 0; g.count=v; break;
        case 0x84: if(!v || v>255) return 0; g.id=v; break;
        case 0xa4: if(depth==4) return 0; saved[depth++]=g; break;
        case 0xb4: if(!depth) return 0; g=saved[--depth]; break;
        case 0x08: if(n<16) use[n++]=v; break;
        case 0x18: minimum=v; break;
        case 0x80:
            if(bits[g.id]+g.size*g.count>512) return 0;
            for(unsigned i=0;i<g.count;i++) {
                unsigned u=i<n?use[i]:minimum+i;
                HidField f={bits[g.id], (uint8_t)g.size};
                bits[g.id]+=g.size;
                if ((v&3)!=2 || !g.size || g.size>16) continue;
                if ((map->x.size || map->y.size || map->buttons[0].size) && map->id!=g.id) continue;
                if(g.page==9 && u>=1 && u<=16) { map->id=g.id; map->buttons[u-1]=f; }
                if(g.page==1 && (v&4)) {
                    if(u==0x30) {map->id=g.id;map->x=f;}
                    if(u==0x31) {map->id=g.id;map->y=f;}
                    if(u==0x38) {map->id=g.id;map->wheel=f;}
                }
            }
            n=minimum=0; break;
        default: if(!(tag&12)) n=minimum=0; break;
        }
    }
    return map->x.size && map->y.size;
}
static int32_t readField(const uint8_t *data, unsigned bytes, HidField f)
{
    if(!f.size || f.bit+f.size>bytes*8) return 0;
    int32_t v=0;
    for(unsigned j=0;j<f.size;j++) {
        unsigned b=f.bit+j;
        v|=((data[b/8]>>(b%8))&1)<<j;
    }
    return (v&(1<<(f.size-1)))?v-(1<<f.size):v;
}
static int decodeMouse(const MouseLayout *m,const uint8_t *buf,unsigned len,STL_HID_Mouse *out)
{
    if(m->id) {
        if(!len || *buf++!=m->id) return 0;
        len--;
    }
    if(m->x.bit+m->x.size>len*8 || m->y.bit+m->y.size>len*8) return 0;
    out->x=readField(buf,len,m->x);
    out->y=readField(buf,len,m->y);
    out->wheel=readField(buf,len,m->wheel);
    out->buttons=0;
    for(unsigned b=0;b<16;b++)
        if(readField(buf,len,m->buttons[b])) out->buttons |= 1U<<b;
    return 1;
}`;

// Shared by F105/F107 and F4. Use ST's control and interrupt transfers, but
// keep a separate input channel, protocol and report layout per interface.
export const hostHidSource = `
#include "usbh_hid_core.h"
#include "usbh_hid_keybd.h"
#include "usbh_hid_mouse.h"
#include "usbh_stdreq.h"
#include "usbh_hcs.h"
#include "usbh_ioreq.h"
#include "stl_usb.h"
#include <string.h>

${mouseParser}

typedef struct {
    uint32_t data[17];
    MouseLayout layout;
    uint16_t frame, descriptorSize;
    uint8_t iface, mouse, in, channel, interval, size, waiting, report;
} HidInput;
static HidInput inputs[USBH_MAX_NUM_INTERFACES];
static uint8_t count, current, stage;
static uint32_t reportDescriptor[129];

static void releaseInputs(USB_OTG_CORE_HANDLE *dev, void *ctx)
{
    (void)ctx;
    for (unsigned i=0;i<count;i++) {
        USB_OTG_HC_Halt(dev,inputs[i].channel);
        USBH_Free_Channel(dev,inputs[i].channel);
    }
    count=current=stage=0;
}
static USBH_Status openInputs(USB_OTG_CORE_HANDLE *dev, void *ctx)
{
    USBH_HOST *h=ctx;
    count=current=stage=0;
    unsigned total=h->device_prop.Cfg_Desc.wTotalLength;
    if(total>sizeof(USBH_CfgDesc)) return USBH_FAIL;
    uint8_t wanted=0, iface=0;
    unsigned descriptorSize=0;
    for(unsigned pos=0;pos+2<=total;) {
        const uint8_t *d=USBH_CfgDesc+pos;
        if(d[0]<2 || d[0]>total-pos) break;
        pos+=d[0];
        if(d[1]==4) {
            wanted=0; descriptorSize=0;
            if(d[0]<9 || d[3] || d[5]!=3 || d[6]!=1) continue;
            iface=d[2];
            if((d[7]==1 && STL_HID_KEYBOARD) || (d[7]==2 && STL_HID_MOUSE)) wanted=d[7];
        } else if(wanted && d[1]==0x21 && d[0]>=9 && d[6]==0x22) {
            descriptorSize=d[7]+256U*d[8];
        } else if(wanted && d[1]==5 && d[0]>=7 && (d[2]&128) && (d[3]&3)==3) {
            unsigned size=d[4]+256U*d[5];
            if(size>64 || size<(wanted==2?3:8) || count>=USBH_MAX_NUM_INTERFACES) continue;
            uint8_t ch=USBH_Alloc_Channel(dev,d[2]);
            if(ch>=dev->cfg.host_channels) break;
            HidInput *a=&inputs[count++];
            memset(a,0,sizeof(*a));
            a->iface=iface; a->mouse=wanted==2; a->channel=ch;
            a->size=size; a->interval=d[6]<2?2:d[6]; a->in=d[2];
            a->descriptorSize=descriptorSize;
            a->report=STL_HID_REPORT && a->mouse && descriptorSize && descriptorSize<=512;
            USBH_Open_Channel(dev,ch,h->device_prop.address,h->device_prop.speed,EP_TYPE_INTR,size);
            wanted=0;
        }
    }
    if(!count) { h->usr_cb->DeviceNotSupported(); h->gState=HOST_ERROR_STATE; return USBH_FAIL; }
    return USBH_OK;
}
static USBH_Status setupInput(USB_OTG_CORE_HANDLE *dev, void *ctx)
{
    USBH_HOST *h=ctx;
    if(current>=count) return USBH_OK;
    HidInput *a=&inputs[current];
    if(!a->report && !stage) stage=1;
    uint16_t len=stage?0:a->descriptorSize;
    if(h->RequestState==CMD_SEND) {
        h->Control.setup.b.bmRequestType=stage?0x21:0x81;
        h->Control.setup.b.bRequest=stage==0?6:stage==1?10:11;
        h->Control.setup.b.wValue.w=stage==0?0x2200:stage==1?0:a->report;
        h->Control.setup.b.wIndex.w=a->iface;
        h->Control.setup.b.wLength.w=len;
        if(!stage) memset(reportDescriptor,0,sizeof(reportDescriptor));
    }
    USBH_Status status=USBH_CtlReq(dev,h,len?(uint8_t*)reportDescriptor:0,len);
    if(status==USBH_BUSY) return status;
    if(!stage) {
        a->report=status==USBH_OK && parseMouse(&a->layout,(uint8_t*)reportDescriptor,len);
    } else if(stage==2) {
        if(status!=USBH_OK) return USBH_FAIL;
        if(a->mouse) HID_MOUSE_cb.Init(); else HID_KEYBRD_cb.Init();
        current++; stage=0;
        return current==count?USBH_OK:USBH_BUSY;
    } else if(status!=USBH_OK && status!=USBH_NOT_SUPPORTED) return USBH_FAIL;
    stage++;
    return USBH_BUSY;
}
static void processInput(HidInput *a, unsigned len)
{
    uint8_t *buf=(uint8_t*)a->data;
    if(!len || len>a->size) return;
#if STL_HID_RAW
    STL_HID_RawReceived(a->iface,buf,len);
#endif
#if STL_HID_DECODE
    if(!a->mouse) {
        if(len>=8) HID_KEYBRD_cb.Decode(buf);
        return;
    }
    STL_HID_Mouse m={0};
    if(a->report) {
        if(!decodeMouse(&a->layout,buf,len,&m)) return;
    } else {
        if(len<3) return;
        m.buttons=buf[0]; m.x=(int8_t)buf[1]; m.y=(int8_t)buf[2];
    }
    STL_HID_MouseReceived(a->iface,&m);
    uint8_t legacy[3]={(uint8_t)m.buttons,(uint8_t)m.x,(uint8_t)m.y};
    HID_MOUSE_cb.Decode(legacy);
#endif
}
static USBH_Status pollInputs(USB_OTG_CORE_HANDLE *dev,void *ctx)
{
    uint16_t now=HCD_GetCurrentFrame(dev);
    for(unsigned i=0;i<count;i++) {
        HidInput *a=&inputs[i];
        if(a->waiting) {
            URB_STATE state=HCD_GetURB_State(dev,a->channel);
            if(state==URB_DONE) processInput(a,HCD_GetXferCnt(dev,a->channel));
            else if(state==URB_STALL) {
                USBH_Status s=USBH_ClrFeature(dev,ctx,a->in,a->channel);
                if(s!=USBH_OK) return s;
            } else if(state==URB_IDLE && (dev->host.HC_Status[a->channel]!=HC_NAK ||
                       (uint16_t)(now-a->frame)<a->interval)) continue;
            a->waiting=0;
        }
        if((uint16_t)(now-a->frame)>=a->interval) {
            a->frame=now; a->waiting=1;
            dev->host.HC_Status[a->channel]=HC_IDLE;
            USBH_InterruptReceiveData(dev,(uint8_t*)a->data,a->size,a->channel);
        }
    }
    return USBH_OK;
}
/* ST USB host class dispatch for HID attach, detach, setup and polling. */
USBH_Class_cb_TypeDef STL_HID_cb={openInputs,releaseInputs,setupInput,pollInputs};
/* Decoded mouse event from the HiCode host poll loop. Copy mouse data before returning. Do not block. */
void STL_HID_MouseReceived(uint8_t interfaceNumber,const STL_HID_Mouse *mouse)
{
    (void)interfaceNumber; (void)mouse;
    /* USER CODE BEGIN HID_MOUSE_EVENT */
    /* USER CODE END HID_MOUSE_EVENT */
}
/* Raw HID report from the HiCode host poll loop. Copy length bytes before the buffer is reused. Do not block. */
void STL_HID_RawReceived(uint8_t interfaceNumber,const uint8_t *data,uint16_t length)
{
    (void)interfaceNumber; (void)data; (void)length;
    /* USER CODE BEGIN HID_RAW */
    /* USER CODE END HID_RAW */
}
`;
