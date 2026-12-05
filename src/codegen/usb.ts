import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function cBytes(values: number[], perLine = 12): string {
  const lines: string[] = [];
  for (let index = 0; index < values.length; index += perLine) {
    lines.push(`    ${values.slice(index, index + perLine).map((value) => `0x${value.toString(16).toUpperCase().padStart(2, '0')}`).join(', ')},`);
  }
  return lines.join('\n');
}

function utf16(value: string): number[] {
  const bytes: number[] = [2 + value.length * 2, 3];
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    bytes.push(code & 0xff, (code >> 8) & 0xff);
  }
  return bytes;
}

export interface UsbDescriptorOptions {
  vid: string;
  pid: string;
  manufacturer: string;
  product: string;
  serial: string;
  maxPower: number;
}

export function renderUsbDescriptors(options: UsbDescriptorOptions): { header: string; source: string } {
  const vid = Number.parseInt(options.vid.replace(/^0x/i, ''), 16) || 0x0483;
  const pid = Number.parseInt(options.pid.replace(/^0x/i, ''), 16) || 0x5710;
  const vendor = utf16(options.manufacturer);
  const product = utf16(options.product);
  const serial = utf16(options.serial);
  const maxPower = Math.max(0, Math.min(500, Math.trunc(options.maxPower)));
  const config = [
    0x09, 0x02, 34, 0x00, 0x01, 0x01, 0x00, 0xe0, Math.round(maxPower / 2),
    0x09, 0x04, 0x00, 0x00, 0x01, 0x03, 0x01, 0x02, 0x00,
    0x09, 0x21, 0x00, 0x01, 0x00, 0x01, 0x22, 74, 0x00,
    0x07, 0x05, 0x81, 0x03, 0x04, 0x00, 0x20,
  ];
  const report = [
    0x05, 0x01, 0x09, 0x02, 0xa1, 0x01, 0x09, 0x01,
    0xa1, 0x00, 0x05, 0x09, 0x19, 0x01, 0x29, 0x03,
    0x15, 0x00, 0x25, 0x01, 0x95, 0x03, 0x75, 0x01,
    0x81, 0x02, 0x95, 0x01, 0x75, 0x05, 0x05, 0x01,
    0x81, 0x01, 0x05, 0x01, 0x09, 0x30, 0x09, 0x31,
    0x09, 0x38, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08,
    0x95, 0x03, 0x81, 0x06, 0xc0, 0x09, 0x3c, 0x05,
    0xff, 0x09, 0x01, 0x15, 0x00, 0x25, 0x01, 0x75,
    0x01, 0x95, 0x02, 0xb1, 0x22, 0x75, 0x06, 0x95,
    0x01, 0xb1, 0x01, 0xc0,
  ];
  const device = [
    0x12, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x40,
    vid & 0xff, (vid >> 8) & 0xff, pid & 0xff, (pid >> 8) & 0xff,
    0x00, 0x02, 0x01, 0x02, 0x03, 0x01,
  ];
  const sizes = {
    device: device.length,
    config: config.length,
    report: report.length,
    langid: 4,
    vendor: vendor.length,
    product: product.length,
    serial: serial.length,
  };
  const header = `/* HiCode generated USB HID descriptors: usb_desc.h */
#ifndef __USB_DESC_H
#define __USB_DESC_H

#include <stdint.h>

#define USB_DEVICE_DESCRIPTOR_TYPE              0x01
#define USB_CONFIGURATION_DESCRIPTOR_TYPE       0x02
#define USB_STRING_DESCRIPTOR_TYPE              0x03
#define USB_INTERFACE_DESCRIPTOR_TYPE           0x04
#define USB_ENDPOINT_DESCRIPTOR_TYPE            0x05
#define HID_DESCRIPTOR_TYPE                     0x21

#define JOYSTICK_SIZ_HID_DESC                   0x09
#define JOYSTICK_OFF_HID_DESC                   0x12
#define JOYSTICK_SIZ_DEVICE_DESC                ${sizes.device}
#define JOYSTICK_SIZ_CONFIG_DESC                ${sizes.config}
#define JOYSTICK_SIZ_REPORT_DESC                ${sizes.report}
#define JOYSTICK_SIZ_STRING_LANGID              ${sizes.langid}
#define JOYSTICK_SIZ_STRING_VENDOR              ${sizes.vendor}
#define JOYSTICK_SIZ_STRING_PRODUCT             ${sizes.product}
#define JOYSTICK_SIZ_STRING_SERIAL              ${sizes.serial}
#define STANDARD_ENDPOINT_DESC_SIZE             0x09

extern const uint8_t Joystick_DeviceDescriptor[JOYSTICK_SIZ_DEVICE_DESC];
extern const uint8_t Joystick_ConfigDescriptor[JOYSTICK_SIZ_CONFIG_DESC];
extern const uint8_t Joystick_ReportDescriptor[JOYSTICK_SIZ_REPORT_DESC];
extern const uint8_t Joystick_StringLangID[JOYSTICK_SIZ_STRING_LANGID];
extern const uint8_t Joystick_StringVendor[JOYSTICK_SIZ_STRING_VENDOR];
extern const uint8_t Joystick_StringProduct[JOYSTICK_SIZ_STRING_PRODUCT];
extern uint8_t Joystick_StringSerial[JOYSTICK_SIZ_STRING_SERIAL];

#endif
`;
  const source = `/* HiCode generated USB HID descriptors: usb_desc.c */
#include "usb_lib.h"
#include "usb_desc.h"

const uint8_t Joystick_DeviceDescriptor[JOYSTICK_SIZ_DEVICE_DESC] =
{
${cBytes(device)}
};

const uint8_t Joystick_ConfigDescriptor[JOYSTICK_SIZ_CONFIG_DESC] =
{
${cBytes(config)}
};

const uint8_t Joystick_ReportDescriptor[JOYSTICK_SIZ_REPORT_DESC] =
{
${cBytes(report)}
};

const uint8_t Joystick_StringLangID[JOYSTICK_SIZ_STRING_LANGID] =
{
    0x04, 0x03, 0x09, 0x04
};

const uint8_t Joystick_StringVendor[JOYSTICK_SIZ_STRING_VENDOR] =
{
${cBytes(vendor, 16)}
};

const uint8_t Joystick_StringProduct[JOYSTICK_SIZ_STRING_PRODUCT] =
{
${cBytes(product, 16)}
};

uint8_t Joystick_StringSerial[JOYSTICK_SIZ_STRING_SERIAL] =
{
${cBytes(serial, 16)}
};
`;
  return { header, source };
}

export function renderUsbStatic(name: string, templatesRoot: string, dir = 'usb'): string {
  return readFileSync(join(templatesRoot, dir, name), 'utf8');
}
