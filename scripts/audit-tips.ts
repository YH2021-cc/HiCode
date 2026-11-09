import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { optionTip, propertyTip } from '../app/renderer/src/propertyTips';

const dir = path.join(process.cwd(), 'app/renderer/src/components');
const files = (await readdir(dir)).filter((f) => f.endsWith('.tsx'));
const labels = new Set<string>();
const options = new Set<string>();
for (const file of files) {
  const text = await readFile(path.join(dir, file), 'utf8');
  for (const m of text.matchAll(/className="uart-label">([^<{]+)</g)) labels.add(m[1]!.trim());
  for (const m of text.matchAll(/label:\s*'([^']+)'/g)) options.add(m[1]!);
  for (const m of text.matchAll(/label:\s*`([^`]+)`/g)) options.add(m[1]!);
}
const badProps = [...labels].filter((l) => propertyTip(l).includes('该属性用于配置'));
const badOpts = [...options].filter((o) => optionTip(o, 'Mode').includes('用于设置「') || optionTip(o).includes('选择该配置项'));
console.log(JSON.stringify({ labels: labels.size, options: options.size, badProps: badProps.length, badOpts: badOpts.length, badPropsList: badProps, badOptsList: badOpts }, null, 2));
