const fs = require('fs');
const path = require('path');
const db = 'C:/Users/22257/.stm32cubemx/databases/DB.6.0.121/db/mcu';
const packRoot = 'packs/st.stm32f4';
const base = JSON.parse(fs.readFileSync(path.join(packRoot, 'devices/STM32F407VGT6.json'), 'utf8'));

const attr = (text, name) => {
  const m = text.match(new RegExp(name + '="([^"]*)"'));
  return m ? m[1] : undefined;
};
const expand = (ref) => {
  let results = [''];
  let i = 0;
  while (i < ref.length) {
    if (ref[i] === '(') {
      const end = ref.indexOf(')', i);
      const group = ref.slice(i + 1, end);
      const parts = group.split('-').length > 1 ? group.split('-') : group.split(',');
      const next = [];
      for (const prefix of results) for (const part of parts) next.push(prefix + part);
      results = next;
      i = end + 1;
    } else {
      results = results.map((v) => v + ref[i]);
      i += 1;
    }
  }
  return [...new Set(results)];
};
const sanitize = (name) => name.replace(/[^A-Za-z0-9_]/g, '_');

function parseXml(file) {
  const text = fs.readFileSync(file, 'utf8');
  const mcu = text.match(/<Mcu\b([^>]*)>/)?.[1] ?? '';
  const family = attr(mcu, 'Family');
  const ref = attr(mcu, 'RefName');
  const pkg = attr(mcu, 'Package') || 'package';
  const freq = Number(text.match(/<Frequency>(\d+)<\/Frequency>/)?.[1] || 0);
  const flash = Math.max(0, ...[...text.matchAll(/<Flash>(\d+)<\/Flash>/g)].map((m) => Number(m[1])));
  const ram = Math.max(0, ...[...text.matchAll(/<Ram>(\d+)<\/Ram>/g)].map((m) => Number(m[1])));
  const v = text.match(/<Voltage([^>]*)\/>/)?.[1] ?? '';
  const pins = [];
  const pinRe = /<Pin\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Pin>)/g;
  for (const match of text.matchAll(pinRe)) {
    const attrs = match[1];
    const rawName = attr(attrs, 'Name');
    if (!rawName) continue;
    const name = rawName.split('-')[0];
    const position = Number(attr(attrs, 'Position') || 0);
    const xmlType = attr(attrs, 'Type') || '';
    const body = match[2] || '';
    const type = xmlType === 'I/O' ? 'io' : xmlType === 'Power' ? 'power' : xmlType === 'Reset' ? 'reset' : xmlType === 'Boot' ? 'boot' : 'other';
    const portMatch = name.match(/^P([A-Z])(\d+)$/);
    const pin = { number: position || undefined, name, type };
    if (portMatch) { pin.port = portMatch[1]; pin.index = Number(portMatch[2]); }
    const caps = new Set();
    if (/analog|ADC/i.test(body)) caps.add('analog');
    if (/OSC/.test(body)) caps.add('osc');
    if (/WKUP/i.test(body)) caps.add('wkup');
    if (/FT/.test(body)) caps.add('ft');
    if (caps.size) pin.caps = [...caps];
    const mux = [];
    const sigRe = /<Signal(?:\s+IOModes="([^"]*)")?\s+Name="([^"]+)"/g;
    for (const sig of body.matchAll(sigRe)) {
      const signal = sig[2];
      if (!signal || signal === 'GPIO') continue;
      mux.push({ signal, af: /ADC|DAC/i.test(signal) ? 'ANALOG' : 'AF' });
    }
    if (mux.length) pin.mux = mux;
    pins.push(pin);
  }
  return { family, ref, pkg, freq, flash, ram, v, pins, text };
}

const f4Files = fs.readdirSync(db).filter((f) => /^STM32F4.*\.xml$/i.test(f));
const basePeripherals = base.peripherals || [];
const deviceDir = path.join(packRoot, 'devices');
for (const file of f4Files) {
  const data = parseXml(path.join(db, file));
  if (!data.ref) continue;
  const names = expand(data.ref);
  for (const name of names) {
    const id = `st.stm32f4/${sanitize(name)}`;
    const target = path.join(deviceDir, `${sanitize(name)}.json`);
    const ipInstances = [...new Set(
      [...data.text.matchAll(/<IP\b([^>]*)>/g)]
        .map((match) => attr(match[1], 'InstanceName'))
        .filter((instance) => Boolean(instance) && !/^(FATFS|FREERTOS|LWIP|USB_HOST|USB_DEVICE|FatFs|FreeRTOS)$/i.test(instance)),
    )];
    const baseMap = new Map(basePeripherals.map((p) => [p.instance, p]));
    const peripherals = ipInstances.map(
      (instance) =>
        baseMap.get(instance) ?? {
          instance,
          ip: 'spl-f4',
          base: '0x0',
          bus: 'APB1',
        },
    );
    const device = {
      schema: 'mgcode.device/v1',
      id,
      displayName: name,
      vendor: 'STMicroelectronics',
      family: 'STM32F4',
      series: data.ref.replace(/\(.*/, ''),
      coverage: 'partial',
      core: { arch: /F410|F412|F413/.test(name) ? 'cortex-m4' : 'cortex-m4', maxClockHz: Math.max(1, data.freq * 1000000), fpu: true, nvicPrioBits: 4 },
      memory: { flash: Math.max(1, data.flash * 1024), ram: Math.max(1, data.ram * 1024) },
      voltage: { min: Number(attr(data.v, 'Min') || 1.8), max: Number(attr(data.v, 'Max') || 3.6) },
      packages: [{ name: data.pkg, pinCount: data.pins.length, pins: data.pins }],
      peripherals,
      clock: 'clock/f407.json',
      sdk: { adapter: 'st-spl-f4', version: '1.9.0' },
    };
    if (fs.existsSync(target)) continue;
    fs.writeFileSync(target, JSON.stringify(device, null, 2));
  }
}
console.log('F4 import done');
