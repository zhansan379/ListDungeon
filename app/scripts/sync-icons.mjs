/**
 * 同步 App 图标到项目根 static/。
 *
 * HBuilderX 直接打开 app 目录时，会把 manifest 里的 static/icons/...
 * 按【项目根】解析，而源码图标实际在 src/static/icons。
 * CLI 构建不会复制根 static，这份副本只用于 HBuilderX 校验图标路径。
 *
 * 用法：node scripts/sync-icons.mjs（npm run build:app / dev:app 前置自动执行）
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const from = path.join(root, 'src', 'static', 'icons');
const to = path.join(root, 'static', 'icons');

if (!fs.existsSync(from)) {
  console.error('未找到 src/static/icons，跳过图标同步。');
  process.exit(0);
}

fs.mkdirSync(to, { recursive: true });

let count = 0;
for (const name of fs.readdirSync(from)) {
  if (!name.endsWith('.png')) continue;
  fs.copyFileSync(path.join(from, name), path.join(to, name));
  count += 1;
}

console.log(`图标已同步到 static/icons：${count} 个文件。`);
