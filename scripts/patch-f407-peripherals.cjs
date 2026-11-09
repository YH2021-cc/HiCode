const fs=require('fs');const path=require('path');
const db='C:/Users/22257/.stm32cubemx/databases/DB.6.0.121/db/mcu';
const attr=(t,n)=>t.match(new RegExp(n+'="([^"]*)"'))?.[1];
const files=fs.readdirSync(db);
const mapRefs=[['STM32F407ZGT6.json',/Z\(E-G\)Tx/],['STM32F407VGT6.json',/V\(E-G\)Tx/]];
const baseDir='packs/st.stm32f4/devices';
const template={};
for(const f of fs.readdirSync(baseDir)){const d=JSON.parse(fs.readFileSync(path.join(baseDir,f),'utf8'));for(const p of d.peripherals||[])template[p.instance]=p;}
for(const [file,re] of mapRefs){
  const xmlFile=files.find(f=>f.endsWith('.xml')&&re.test(f));
  if(!xmlFile){console.log('missing',file);continue;}
  const text=fs.readFileSync(path.join(db,xmlFile),'utf8');
  const ips=[...new Set([...text.matchAll(/<IP\b([^>]*)>/g)].map(m=>attr(m[1],'InstanceName')).filter(x=>x&&!/^(FATFS|FREERTOS|LWIP|USB_HOST|USB_DEVICE)$/i.test(x)))];
  const target=path.join(baseDir,file);const d=JSON.parse(fs.readFileSync(target,'utf8'));
  d.peripherals=ips.map(instance=>template[instance]??{instance,ip:'spl-f4',base:'0x0',bus:'APB1'});
  fs.writeFileSync(target,JSON.stringify(d,null,2));
  console.log(file,d.peripherals.length);
}
