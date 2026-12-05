/**
 * 抓取小林coding「面试八股题」整站题目：
 *   - flashcards/xiaolin-interview/<slug>.json  每页一个导入包
 *   - flashcards/xiaolin-interview/<slug>.md    同内容 Markdown
 *   - app/src/static/builtin/xiaolin-decks.json 内置牌组数据（生成物，运行时按需读取）
 *
 * 用法：
 *   node tools/build-xiaolin-interview-decks.mjs [indexUrl]
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBundle,
  extractPage,
  slugify,
} from './lib/xiaolin.mjs';

const INDEX_URL = 'https://xiaolincoding.com/interview/';

/** 导读/路线图页面，没有问答 */
const SKIP_PAGES = new Set(['test_dev', 'win']);

/** 页面 → 内置牌组分类（分类 + 子分类） */
const TAXONOMY = {
  java: ['code', 'java'],
  collections: ['code', 'java'],
  juc: ['code', 'java'],
  jvm: ['code', 'java'],
  spring: ['code', 'java'],
  cpp: ['code', 'cpp'],
  golang: ['code', 'golang'],
  python: ['code', 'python'],
  mysql: ['db', 'mysql'],
  redis: ['db', 'redis'],
  network: ['network', 'all'],
  os: ['os', 'os-theory'],
  data: ['algo', 'all'],
  mq: ['arch', 'mq'],
  cap: ['arch', 'distributed'],
  systemdesign: ['arch', 'systemdesign'],
  linux: ['os', 'linux'],
  git: ['tools', 'git'],
  docker: ['tools', 'docker'],
  business_testing: ['testing', 'business'],
  python_automation: ['testing', 'automation'],
  java_automation: ['testing', 'automation'],
  performance_testing: ['testing', 'performance'],
};

/** 已经发布过的牌组名，保持稳定避免重复添加 */
const NAME_OVERRIDE = {
  mysql: 'MySQL 面试题',
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'flashcards', 'xiaolin-interview');
const builtinDir = join(root, 'app', 'src', 'static', 'builtin');
const builtinPath = join(builtinDir, 'xiaolin-decks.json');
const metaPath = join(root, 'app', 'src', 'data', 'builtinDeckMeta.ts');

function extractLinks(html) {
  const links = [];
  const seen = new Set();
  const re = /href="(\/interview\/([\w-]+)\.html)"/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    const [, path, slug] = match;
    if (!slug || slug === 'index' || seen.has(slug)) continue;
    seen.add(slug);
    links.push({ path, slug });
  }
  return links;
}

async function main() {
  const indexUrl = process.argv[2] ?? INDEX_URL;
  const indexResponse = await fetch(indexUrl);
  if (!indexResponse.ok) throw new Error(`HTTP ${indexResponse.status}`);
  const indexHtml = await indexResponse.text();

  const links = extractLinks(indexHtml).filter(
    (link) => !SKIP_PAGES.has(link.slug),
  );
  if (links.length === 0) throw new Error('索引页里没有找到面试题页面');

  await mkdir(outDir, { recursive: true });

  const decks = [];
  const rows = [];
  let totalCards = 0;

  for (const link of links) {
    const pageUrl = new URL(link.path, indexUrl).href;
    const response = await fetch(pageUrl);
    if (!response.ok) {
      console.warn(`跳过 ${link.slug}: HTTP ${response.status}`);
      continue;
    }
    const page = extractPage(pageUrl, await response.text());
    if (page.cards.length === 0) {
      console.warn(`跳过 ${link.slug}: 没有解析到题目`);
      continue;
    }

    const deckName = NAME_OVERRIDE[link.slug] ?? page.title;
    const now = Date.now();
    const { bundle, markdown } = buildBundle({
      pageUrl,
      deckName,
      chapters: page.chapters,
      now,
    });

    const jsonName = `${slugify(link.slug)}.json`;
    const mdName = `${slugify(link.slug)}.md`;
    await writeFile(join(outDir, jsonName), JSON.stringify(bundle), 'utf8');
    await writeFile(join(outDir, mdName), markdown, 'utf8');

    const chapterCount = page.chapters.filter((chapter) => chapter.name).length;
    const description =
      chapterCount > 0
        ? `小林coding 面试题 · ${chapterCount} 章 ${page.cards.length} 题`
        : `小林coding 面试题 · ${page.cards.length} 题`;

    const [category, subcategory] = TAXONOMY[link.slug] ?? ['all', 'all'];
    decks.push({
      id: `builtin-xiaolin-${link.slug}`,
      name: deckName,
      description,
      category,
      subcategory,
      cards: page.cards,
    });

    totalCards += page.cards.length;
    rows.push({
      slug: link.slug,
      name: deckName,
      chapters: chapterCount,
      cards: page.cards.length,
      file: jsonName,
    });
    console.log(
      `${String(page.cards.length).padStart(4)} 题  ${deckName}${chapterCount ? `（${chapterCount} 章）` : ''}`,
    );
  }

  // 放进 static：运行时按需读取，避免全量题库进入 app-service.js 的冷启动解析。
  await mkdir(builtinDir, { recursive: true });
  await writeFile(builtinPath, JSON.stringify(decks), 'utf8');

  // 轻量元数据给 stores/skill.ts 做来源回填，避免把全量卡片打进技能首页 chunk。
  const metaLines = decks.map(
    (deck) =>
      `  { id: ${JSON.stringify(deck.id)}, name: ${JSON.stringify(deck.name)}, version: ${deck.version ?? 1} },`,
  );
  await writeFile(
    metaPath,
    [
      '/**',
      ' * 内置牌组轻量元数据：只给 stores/skill.ts 做来源回填，',
      ' * 完整卡片内容见 app/src/static/builtin/xiaolin-decks.json（运行时按需读取）。',
      ' */',
      'export interface BuiltinDeckMeta {',
      '  id: string;',
      '  name: string;',
      '  version: number;',
      '}',
      '',
      'export const BUILTIN_DECK_META: BuiltinDeckMeta[] = [',
      ...metaLines,
      '];',
      '',
    ].join('\n'),
    'utf8',
  );

  const indexMd = [
    '# 小林coding 面试题 · 整站导入包',
    '',
    `来源：${indexUrl}`,
    `共 ${decks.length} 个牌组、${totalCards} 张卡。导入方式见上级目录 README。`,
    '',
    '| 文件 | 牌组 | 章节 | 卡片 |',
    '| --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| \`${row.file}\` | ${row.name} | ${row.chapters || '—'} | ${row.cards} |`,
    ),
    '',
  ].join('\n');
  await writeFile(join(outDir, 'README.md'), indexMd, 'utf8');

  console.log('');
  console.log(`共 ${decks.length} 个牌组、${totalCards} 张卡`);
  console.log(`导入包: ${outDir}`);
  console.log(`内置数据: ${builtinPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
