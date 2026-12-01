/**
 * 把单个小林coding 面试题页面转成 ListDungeon 闪卡包。
 *
 * 用法：
 *   node tools/build-xiaolin-flashcards.mjs [url] [deckName]
 *
 * 产出（flashcards/ 目录）：
 *   - xiaolin-<slug>.json     全量导入包
 *   - xiaolin-<slug>.md       同内容的 Markdown
 *   - xiaolin-<slug>/part-*.json  按章节拆分的导入包
 *
 * 整站抓取（含内置牌组数据）用 tools/build-xiaolin-interview-decks.mjs。
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBundle,
  extractPage,
  slugify,
} from './lib/xiaolin.mjs';

const DEFAULT_URL = 'https://xiaolincoding.com/interview/mysql.html';
const DEFAULT_DECK = 'MySQL 面试题';

const [, , argUrl, argDeck] = process.argv;
const pageUrl = argUrl ?? DEFAULT_URL;
const deckName = argDeck ?? DEFAULT_DECK;
const pageSlug =
  new URL(pageUrl).pathname
    .split('/')
    .filter(Boolean)
    .pop()
    ?.replace(/\.html?$/, '') || 'cards';
const slug = `xiaolin-${slugify(pageSlug)}`;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'flashcards');

async function main() {
  const response = await fetch(pageUrl);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const page = extractPage(pageUrl, await response.text());
  if (page.cards.length === 0) throw new Error('页面里没有解析到题目');

  const now = Date.now();
  const { bundle, deckId, markdown } = buildBundle({
    pageUrl,
    deckName,
    chapters: page.chapters,
    now,
  });

  await mkdir(outDir, { recursive: true });
  const jsonPath = join(outDir, `${slug}.json`);
  const mdPath = join(outDir, `${slug}.md`);
  await writeFile(jsonPath, JSON.stringify(bundle), 'utf8');
  await writeFile(mdPath, markdown, 'utf8');

  // 分章拆包：手机上逐个章节粘贴更省事，重复导入同 id 会被跳过
  const splitDir = join(outDir, slug);
  await mkdir(splitDir, { recursive: true });
  const chapterIdByName = new Map(
    bundle.data.deck
      .filter((deck) => deck.parent_id)
      .map((deck) => [deck.name, deck.id]),
  );
  let partIndex = 0;
  for (const chapter of page.chapters) {
    const chapterName = chapter.name.trim();
    const chapterId = chapterName ? chapterIdByName.get(chapterName) : null;
    const cards = chapterId
      ? bundle.data.card.filter((card) => card.chapter_id === chapterId)
      : bundle.data.card;
    if (cards.length === 0) continue;
    partIndex += 1;
    const cardIds = new Set(cards.map((card) => card.id));
    const part = {
      ...bundle,
      data: {
        ...bundle.data,
        deck: bundle.data.deck.filter(
          (deck) => deck.id === deckId || deck.id === chapterId,
        ),
        card: cards,
        memoryState: bundle.data.memoryState.filter((state) =>
          cardIds.has(state.card_id),
        ),
      },
    };
    await writeFile(
      join(splitDir, `part-${partIndex}.json`),
      JSON.stringify(part),
      'utf8',
    );
  }

  console.log(`章节 ${page.chapters.length} 个，卡片 ${page.cards.length} 张`);
  console.log(`JSON: ${jsonPath}`);
  console.log(`MD:   ${mdPath}`);
  console.log(`分章: ${splitDir}（${partIndex} 个文件）`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
