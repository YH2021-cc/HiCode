import { ethSettings, ethSignals } from './eth.js';
import { sdioSettings, sdioSignals } from './sdio.js';
import { otgSignals, f4Signals } from './f1Usb.js';
import type { PeripheralConfig } from './types.js';

const can1 = [['PA11','PA12'],['PB8','PB9'],['PD0','PD1']];
export const canRemaps: Record<string,string[][]> = {
  CAN: can1, CAN1: can1, CAN2: [['PB12','PB13'],['PB5','PB6']],
};

// The same physical requirements apply to the inspector, pin editor and saved projects.
export function networkPins(id:string, family:string, cfg:PeripheralConfig, ulpi=false) {
  const params=cfg.params??{};
  if (/^CAN\d*$/.test(id)) return [id+'_RX',id+'_TX'];
  if (id==='USB') return ['USB_DM','USB_DP'];
  if (id==='USB_OTG_FS' && family.includes('STM32F1')) return otgSignals(params);
  if (/^USB_OTG_(FS|HS)$/.test(id)) return f4Signals(id,{phy:ulpi?'ulpi':'internal',...params});
  if (id==='ETH') return ethSignals(ethSettings(params).interface);
  if (id==='SDIO') return sdioSignals(sdioSettings(cfg).busWidth);
  return undefined;
}
