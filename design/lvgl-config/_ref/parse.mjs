import fs from 'node:fs';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ''));
const files = fs.readdirSync(dir).filter((f) => /^lv_conf_template_.*\.h$/.test(f));

const stripBorder = (l) => l.trim();

for (const file of files) {
  const version = file.match(/lv_conf_template_(.+)\.h$/)[1];
  const raw = fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/);
  const out = [];
  let section = 'TOP';
  let sub = '';
  let comment = [];
  let pending = [];
  let commentBuf = [];
  let inComment = false;
  const condStack = [];

  for (let i = 0; i < raw.length; i += 1) {
    const line = raw[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('/*')) {
      commentBuf = [];
      commentBuf.push(trimmed);
      if (trimmed.includes('*/')) {
        // single-line comment block
        const m = trimmed.match(/^\/\*\s*(.*?)\s*\*\/$/);
        comment = m && m[1] ? [m[1]] : [];
      } else {
        inComment = true;
      }
      continue;
    }
    if (inComment) {
      commentBuf.push(trimmed);
      if (trimmed.includes('*/')) {
        inComment = false;
        const block = commentBuf.slice();
        // banner = border + exactly one short title line + border
        const lines = block.map((l) => l.replace(/^\/\*/, '').replace(/\*\/$/, '').trim());
        const borderish = lines.filter((l) => /^[*=\-]+$/.test(l) && l.length >= 3);
        const titles = lines.filter((l) => l && !/^[*=\-]+$/.test(l) && !/^clang-format/i.test(l));
        const isBanner = borderish.length >= 1 && titles.length === 1 && titles[0].length <= 60 && block.length <= 4;
        if (isBanner) {
          if (block.some((l) => /=+/.test(l))) {
            section = titles[0].replace(/^\*\s*/, '').trim();
            sub = '';
          } else if (block.some((l) => /-{3,}/.test(l))) {
            sub = titles[0].replace(/^\*\s*/, '').trim();
          }
          comment = [];
        } else {
          const text = block
            .map((l) => l.replace(/^\/\*/, '').replace(/\*\/$/, '').replace(/^\*\s?/, '').trim())
            .filter(Boolean)
            .join('\n')
            .trim();
          comment = text ? [text] : [];
        }
      }
      continue;
    }

    const define = trimmed.match(/^#\s*define\s+(LV_[A-Z0-9_]+)\s*(.*)$/);
    if (define) {
      const name = define[1];
      let value = define[2].trim();
      let note = value.match(/\/\*(.*?)\*\//);
      if (note) value = value.replace(/\/\*.*?\*\//, '').trim();
      out.push({ name, value, note: note ? note[1].trim() : '', comment: comment.join(' '), section, sub, cond: condStack.join(' && ') });
      comment = [];
      continue;
    }

    if (/^#if/.test(trimmed)) condStack.push(trimmed);
    if (/^#endif/.test(trimmed)) condStack.pop();
    if (/^#else/.test(trimmed)) condStack[condStack.length - 1] = '#else';
    if (!trimmed) { commentBuf = []; }
  }

  fs.writeFileSync(path.join(dir, file.replace('.h', '.json')), JSON.stringify(out, null, 1));
  const sections = [...new Set(out.map((d) => d.section))];
  console.log(`\n=== ${version} === ${out.length} defines, ${sections.length} sections`);
  for (const s of sections) {
    const items = out.filter((d) => d.section === s);
    const subs = [...new Set(items.map((d) => d.sub).filter(Boolean))];
    console.log(`  [${s}] ${items.length}${subs.length ? ' :: ' + subs.join(' | ') : ''}`);
  }
}
