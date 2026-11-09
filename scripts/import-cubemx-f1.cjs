const fs = require('fs');
const path = require('path');
const db = 'C:/Users/22257/.stm32cubemx/databases/DB.6.0.121/db/mcu';
const packRoot = 'packs/st.stm32f1';
const src = 'packs/st.stm32f4';
fs.mkdirSync(path.join(packRoot,'devices'), {recursive:true});
fs.mkdirSync(path.join(packRoot,'clock'), {recursive:true});
fs.copyFileSync(path.join(src,'clock/f407.json'), path.join(packRoot,'clock/f407.json'));
if (fs.existsSync(path.join(src,'templates'))) fs.cpSync(path.join(src,'templates'), path.join(packRoot,'templates'), {recursive:true});
if (fs.existsSync(path.join(src,'sdk'))) fs.cpSync(path.join(src,'sdk'), path.join(packRoot,'sdk'), {recursive:true});
const manifest = JSON.parse(fs.readFileSync(path.join(src,'pack.json'),'utf8'));
Object.assign(manifest, {
  id: 'st.stm32f1',
  name: 'STM32F1 Standard Peripheral Library',
  displayName: 'STM32F1 标准外设库',
  description: 'STM32F1 标准外设库器件数据（由 CubeMX MCU 数据库导入）',
  activationEvents: ['onDevice:STM32F1*'],
});
fs.writeFileSync(path.join(packRoot,'pack.json'), JSON.stringify(manifest,null,2));

const attr = (text,name) => text.match(new RegExp(name+'="([^"]*)"'))?.[1];
const expand = (ref) => {
  let results=['']; let i=0;
  while(i<ref.length){ if(ref[i]==='('){ const end=ref.indexOf(')',i); const group=ref.slice(i+1,end); const parts=group.split('-').length>1?group.split('-'):group.split(','); const next=[]; for(const p of results) for(const q of parts) next.push(p+q); results=next; i=end+1;} else {results=results.map(v=>v+ref[i]);i++;}}
  return [...new Set(results)];
};
const sanitize = (name)=>name.replace(/[^A-Za-z0-9_]/g,'_');
let count=0;
for(const file of fs.readdirSync(db).filter(f=>/^STM32F1.*\.xml$/i.test(f))){
  const text=fs.readFileSync(path.join(db,file),'utf8');
  const mcu=text.match(/<Mcu\b([^>]*)>/)?.[1]??'';
  const ref=attr(mcu,'RefName'); if(!ref) continue;
  const pkg=attr(mcu,'Package')||'package';
  const freq=Number(text.match(/<Frequency>(\d+)<\/Frequency>/)?.[1]||0);
  const flash=Math.max(0,...[...text.matchAll(/<Flash>(\d+)<\/Flash>/g)].map(m=>Number(m[1])));
  const ram=Math.max(0,...[...text.matchAll(/<Ram>(\d+)<\/Ram>/g)].map(m=>Number(m[1])));
  const v=text.match(/<Voltage([^>]*)\/>/)?.[1]??'';
  const pins=[];
  const pinRe=/<Pin\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Pin>)/g;
  for(const m of text.matchAll(pinRe)){
    const attrs=m[1]; const raw=attr(attrs,'Name'); if(!raw)continue;
    const name=raw.split('-')[0]; const pos=Number(attr(attrs,'Position')||0); const xmlType=attr(attrs,'Type')||''; const type=xmlType==='I/O'?'io':xmlType==='Power'?'power':xmlType==='Reset'?'reset':xmlType==='Boot'?'boot':'other';
    const pm=name.match(/^P([A-Z])(\d+)$/); const pin={number:pos||undefined,name,type};
    if(pm){pin.port=pm[1];pin.index=Number(pm[2]);}
    const body=m[2]||''; const caps=[]; if(/analog|ADC/i.test(body))caps.push('analog'); if(/OSC/.test(body))caps.push('osc'); if(/WKUP/i.test(body))caps.push('wkup'); if(caps.length)pin.caps=[...new Set(caps)];
    const mux=[]; for(const sig of body.matchAll(/<Signal(?:\s+IOModes="([^"]*)")?\s+Name="([^"]+)"/g)){const signal=sig[2];if(!signal||signal==='GPIO')continue;mux.push({signal,af:/ADC|DAC/i.test(signal)?'ANALOG':'AF'});} if(mux.length)pin.mux=mux;
    pins.push(pin);
  }
  const peripheralInstances = [...new Set(
    [...text.matchAll(/<IP\b([^>]*)>/g)]
      .map((m) => attr(m[1], 'InstanceName'))
      .filter((name) => Boolean(name) && !/^(FATFS|FREERTOS|LWIP|USB_HOST|USB_DEVICE|FatFs|FreeRTOS)$/i.test(name)),
  )].map((instance) => ({
    instance,
    ip: /^(GPIO)/.test(instance) ? 'gpio-f1' : 'spl-f1',
    base: '0x0',
    bus: /^(GPIO|AFIO)/.test(instance) ? 'APB2' : 'APB1',
  }));
  for(const name of expand(ref)){
    const device={schema:'mgcode.device/v1',id:'st.stm32f1/'+sanitize(name),displayName:name.replace(/x$/,'6'),vendor:'STMicroelectronics',family:'STM32F1',series:ref.replace(/\(.*/,''),coverage:'partial',core:{arch:'cortex-m3',maxClockHz:Math.max(1,freq*1000000),fpu:false,nvicPrioBits:4},memory:{flash:Math.max(1,flash*1024),ram:Math.max(1,ram*1024)},voltage:{min:Number(attr(v,'Min')||2),max:Number(attr(v,'Max')||3.6)},packages:[{name:pkg,pinCount:pins.length,pins}],peripherals:peripheralInstances,clock:'clock/f407.json',sdk:{adapter:'st-spl-f1',version:'3.5.0'}};
    fs.writeFileSync(path.join(packRoot,'devices',sanitize(name)+'.json'),JSON.stringify(device,null,2));
    count++;
  }
}
console.log('F1 devices',count);
