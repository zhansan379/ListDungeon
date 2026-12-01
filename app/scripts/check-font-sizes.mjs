/**
 * 字号守卫：除 styles/theme.css 的令牌定义外，界面里不允许再写死字号。
 * 用法：node scripts/check-font-sizes.mjs（npm run lint:fonts）
 *
 * 只扫 .vue 的 <style> 与 .css。utils/flashcardMarkdown.ts 里的富文本
 * 内联样式属于内容排版，不在 UI 字号体系内，故意不检查。
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', 'src');
const allow = new Set([path.join(root, 'styles', 'theme.css')]);
const bad = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'static') continue;
      walk(full);
      continue;
    }
    if (!/\.(vue|css)$/.test(entry.name) || allow.has(full)) continue;
    inspect(full);
  }
}

function inspect(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    if (/font-size:\s*[0-9]+(?:\.[0-9]+)?(?:px|rpx)/.test(line)) {
      bad.push(
        `${path.relative(root, file).replace(/\\/g, '/')}:${index + 1} ${line.trim()}`,
      );
    }
  });
}

walk(root);

if (bad.length > 0) {
  console.error('发现硬编码字号，请改用 styles/theme.css 的 --ld-fs-* 令牌：');
  for (const item of bad) console.error('  ' + item);
  process.exit(1);
}

console.log('字号检查通过：没有硬编码 font-size。');
