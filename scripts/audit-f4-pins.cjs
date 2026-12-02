const fs = require('fs');
const path = require('path');
const db = 'C:/Users/22257/.stm32cubemx/databases/DB.6.0.121/db/mcu';
const dir = 'packs/st.stm32f4/devices';
const attr = (text, name) => {
  const match = text.match(new RegExp(name + '="([^"]*)"'));
  return match ? match[1] : undefined;
};
const expand = (ref) => {
  let result = [''];
  let index = 0;
  while (index < ref.length) {
    if (ref[index] === '(') {
      const end = ref.indexOf(')', index);
      const group = ref.slice(index + 1, end);
      const parts = group.includes('-') ? group.split('-') : group.split(',');
      const next = [];
      for (const prefix of result) for (const part of parts) next.push(prefix + part);
      result = next;
      index = end + 1;
    } else {
      result = result.map((value) => value + ref[index]);
      index += 1;
    }
  }
  return [...new Set(result)];
};
const files = new Map();
for (const file of fs.readdirSync(db).filter((name) => /^STM32F4.*\.xml$/i.test(name))) {
  const text = fs.readFileSync(path.join(db, file), 'utf8');
  const mcu = text.match(/<Mcu\b([^>]*)>/)?.[1] ?? '';
  const ref = attr(mcu, 'RefName');
  if (!ref) continue;
  for (const name of expand(ref)) files.set(name, text);
}
let pinsDiff = 0;
let muxDiff = 0;
let models = 0;
const examples = [];
for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
  const name = file.replace('.json', '');
  const text = files.get(name);
  if (!text) continue;
  models += 1;
  const device = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const pkg = device.packages[0];
  const xmlPins = new Map();
  for (const match of text.matchAll(/<Pin Name="([^"]+)"[^>]*Type="I\/O"[^>]*>([\s\S]*?)<\/Pin>/g)) {
    const signals = new Set(
      [...match[2].matchAll(/<Signal Name="([^"]+)"/g)]
        .map((item) => item[1])
        .filter((signal) => signal !== 'GPIO' && !signal.startsWith('SYS_')),
    );
    xmlPins.set(match[1], signals);
  }
  const mine = new Map(
    pkg.pins.map((pin) => [pin.name.trim(), new Set((pin.mux ?? []).map((item) => item.signal).filter((signal) => !signal.startsWith('SYS_')))]),
  );
  for (const [pinName, signals] of xmlPins) {
    const normalized = pinName.trim().replace(/\s*-\s*(ANTI[ _]?TAMP2?|ANTI_TAMP|OSC32_IN|OSC32_OUT|WKUP|OSC_IN|OSC_OUT)$/, '').replace(/-(ANTI_TAMP|OSC32_IN|OSC32_OUT|WKUP|OSC_IN|OSC_OUT)$/, '');
    const current = mine.get(normalized) ?? mine.get(pinName);
    if (!current) {
      pinsDiff += 1;
      if (examples.length < 10) examples.push(`${name}: missing pin ${pinName}`);
      continue;
    }
    if (signals.size !== current.size) {
      muxDiff += 1;
      if (examples.length < 10) examples.push(`${name}: ${pinName} mux ${current.size}/${signals.size}`);
    }
  }
}
console.log({ models, pinsDiff, muxDiff, examples });
