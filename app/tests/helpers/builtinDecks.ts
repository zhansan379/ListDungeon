import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BuiltinDeck } from '../../src/data/builtinDecks';

/**
 * 测试里同步读取内置题库生成物。
 *
 * 运行时走 src/data/builtinDecksLoader.ts（App/H5 各自读 static），
 * 这里直接用 Node 读文件，保持测试同步、不依赖页面环境。
 */
const file = fileURLToPath(
  new URL('../../src/static/builtin/xiaolin-decks.json', import.meta.url),
);

export const BUILTIN_DECKS = JSON.parse(
  readFileSync(file, 'utf8'),
) as BuiltinDeck[];
