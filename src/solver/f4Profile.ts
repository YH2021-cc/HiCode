import type { ClockOverrides, RccConfig } from '../core/types.js';

export const f4Ahb = [1,2,4,8,16,64,128,256,512];
export const f4Apb = [1,2,4,8,16];

export function f4Profile(id:string) {
  const small = /STM32F401/i.test(id);
  const advanced = /STM32F4[23][79]/i.test(id);
  const lcd = /STM32F4[23]9/i.test(id);
  return {small,advanced,lcd,max:small?84e6:advanced?180e6:168e6,
    apb1:advanced?45e6:42e6,apb2:advanced?90e6:84e6};
}

export function f4Clocks(id:string,o:ClockOverrides,rcc:Partial<RccConfig>,vcoIn:number,active:(id:string)=>boolean){
  const profile=f4Profile(id);
  const i2s=active('I2S2')||active('I2S3');
  const sai=profile.advanced && active('SAI1');
  const lcd=profile.lcd && active('LTDC');
  const i2sSource=o.i2sSource??'plli2s';
  const saiA=o.saiA??'plli2s', saiB=o.saiB??'plli2s';
  const useI2s=(i2s && i2sSource==='plli2s') || rcc.mco2==='plli2s' || (sai && [saiA,saiB].includes('plli2s'));
  const useSai=lcd || (sai && [saiA,saiB].includes('pllsai'));
  const external=(i2s && i2sSource==='external') || (sai && [saiA,saiB].includes('external'));
  const i2sN=o.i2sN??192, i2sR=o.i2sR??2, i2sQ=o.i2sQ??4, i2sDiv=o.i2sDiv??1;
  const saiN=o.saiN??192, saiR=o.saiR??4, saiQ=o.saiQ??4, saiDiv=o.saiDiv??1;
  const lcdDiv=o.lcdDiv??8, externalHz=o.externalHz??12288000;
  const i2sVco=vcoIn*i2sN,saiVco=vcoIn*saiN;
  return {...profile,i2s,sai,lcd,useI2s,useSai,external,i2sSource,saiA,saiB,i2sN,i2sQ,i2sR,i2sDiv,saiN,saiQ,saiR,saiDiv,lcdDiv,externalHz,i2sVco,saiVco,
    rtcDiv:o.rtcDiv??32, i2sHz:i2sSource==='external'?externalHz:i2sVco/i2sR,
    saiHz:{external:externalHz,plli2s:i2sVco/i2sQ/i2sDiv,pllsai:saiVco/saiQ/saiDiv},
    lcdHz:saiVco/saiR/lcdDiv, mco2:rcc.mco2??'none',mco2Div:rcc.mco2Div??1,
    usb:active('USB_OTG_FS')||active('USB_OTG_HS')||active('USB'),sdio:active('SDIO'),rng:active('RNG')};
}
