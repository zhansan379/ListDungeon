import type { BuiltinDeck } from './builtinDecks';
import { readStaticText } from '@/platform/staticAsset';

/**
 * 内置题库按需加载。
 *
 * 数据在 app/src/static/builtin/xiaolin-decks.json（生成物），
 * 不再被静态 import，因此不会进入 app-service.js 的冷启动解析。
 * 第一次进入内置卡组页读取并解析，之后复用缓存。
 */
const BUILTIN_DECKS_URL = '/static/builtin/xiaolin-decks.json';

let cached: BuiltinDeck[] | null = null;
let pending: Promise<BuiltinDeck[]> | null = null;

export function loadBuiltinDecks(): Promise<BuiltinDeck[]> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;

  pending = readStaticText(BUILTIN_DECKS_URL)
    .then((text) => {
      const decks = JSON.parse(text) as BuiltinDeck[];
      if (!Array.isArray(decks)) {
        throw new Error('内置牌组数据格式无效');
      }
      cached = decks;
      return decks;
    })
    .finally(() => {
      pending = null;
    });

  return pending;
}
