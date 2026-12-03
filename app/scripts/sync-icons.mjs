/**
 * 同步 App 原生资源（图标、启动图）到项目根 static/。
 *
 * HBuilderX 直接打开 app 目录打包时，会把 manifest 里的 static/icons/...、
 * static/splash/... 按【项目根】解析，而源码实际在 src/static。
 * CLI 构建不会复制根 static，这份副本只用于 HBuilderX 校验/打包原生资源。
 *
 * 用法：node scripts/sync-icons.mjs（npm run build:app / dev:app 前置自动执行）
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

function copyPngTree(from, to) {
  if (!fs.existsSync(from)) return 0;
  fs.mkdirSync(to, { recursive: true });
  let count = 0;
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      count += copyPngTree(source, target);
    } else if (entry.name.endsWith('.png')) {
      fs.copyFileSync(source, target);
      count += 1;
    }
  }
  return count;
}

const icons = copyPngTree(
  path.join(root, 'src', 'static', 'icons'),
  path.join(root, 'static', 'icons'),
);
const splash = copyPngTree(
  path.join(root, 'src', 'static', 'splash'),
  path.join(root, 'static', 'splash'),
);

console.log(`原生资源已同步到 static/：图标 ${icons} 个，启动图 ${splash} 个。`);
