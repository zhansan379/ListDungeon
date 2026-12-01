/**
 * 小林coding 面试题页面的抓取与转换。
 *
 * 页面结构（VitePress）：
 *   - 有 h3 的页面：h2 = 章节，h3 = 题目，h3 到下一个标题之间 = 答案
 *   - 没有 h3 的页面（Linux/Git/Docker/系统设计）：h2 就是题目
 */

import { createHash } from 'node:crypto';

export const SCHEMA_VERSION = 9;

export function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function shortId(prefix, text) {
  return `${prefix}_${createHash('sha1').update(text).digest('hex').slice(0, 16)}`;
}

export function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    const named = {
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
      nbsp: ' ',
      hellip: '…',
      mdash: '—',
      ndash: '–',
      ldquo: '“',
      rdquo: '”',
      lsquo: '‘',
      rsquo: '’',
      times: '×',
      middot: '·',
    };
    if (entity[0] === '#') {
      const code =
        entity[1] === 'x' || entity[1] === 'X'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return named[entity.toLowerCase()] ?? match;
  });
}

export function plainText(fragment) {
  return decodeEntities(fragment.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** 把一段 VitePress 正文 HTML 转成 markdown。 */
export function htmlToMarkdown(fragment) {
  const codes = [];
  const inlineCodes = [];

  let text = fragment
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  // 代码块
  text = text.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner) => {
    const lang = /class="[^"]*language-([\w-]+)/i.exec(inner)?.[1] ?? '';
    const code = decodeEntities(inner.replace(/<[^>]+>/g, '')).replace(
      /\n+$/,
      '',
    );
    codes.push('```' + lang + '\n' + code + '\n```');
    return `\n\u0000C${codes.length - 1}\u0000\n`;
  });

  // 行内代码
  text = text.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner) => {
    const code = decodeEntities(inner.replace(/<[^>]+>/g, ''));
    inlineCodes.push('`' + code.replace(/`/g, "'") + '`');
    return `\u0000I${inlineCodes.length - 1}\u0000`;
  });

  // 图片
  text = text.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = /\bsrc="([^"]+)"/i.exec(tag)?.[1];
    if (!src) return '';
    const alt = /\balt="([^"]*)"/i.exec(tag)?.[1] ?? '';
    return `![${decodeEntities(alt)}](${src})`;
  });

  // 链接
  text = text.replace(
    /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href, label) => {
      const clean = label
        .replace(/<[^>]+>/g, '')
        .replace(/\(opens new window\)/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean || clean === '#') return '';
      return `[${decodeEntities(clean)}](${href})`;
    },
  );

  // 引用块
  for (let guard = 0; guard < 5; guard += 1) {
    const next = text.replace(
      /<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi,
      (_m, inner) => {
        const body = inner
          .replace(/<\/p>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => `> ${decodeEntities(line)}`)
          .join('\n');
        return `\n${body}\n\n`;
      },
    );
    if (next === text) break;
    text = next;
  }

  // 列表（由内向外逐层处理）
  const renderList = (inner, ordered) => {
    const items = [];
    const itemRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let match;
    while ((match = itemRe.exec(inner)) !== null) {
      const body = match[1]
        .replace(/<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\n  ');
      if (!body) continue;
      items.push(decodeEntities(body));
    }
    return items
      .map((item, index) => {
        const bullet = ordered ? `${index + 1}. ` : '- ';
        return bullet + item.replace(/\n/g, '\n   ');
      })
      .join('\n');
  };

  for (let guard = 0; guard < 10; guard += 1) {
    const next = text
      .replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner) => {
        if (!/<li/i.test(inner)) return '';
        return `\n${renderList(inner, false)}\n\n`;
      })
      .replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner) => {
        if (!/<li/i.test(inner)) return '';
        return `\n${renderList(inner, true)}\n\n`;
      });
    if (next === text) break;
    text = next;
  }

  // 标题 / 分隔线 / 段落
  text = text
    .replace(/<h([4-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level, inner) => {
      const title = decodeEntities(inner.replace(/<[^>]+>/g, '').trim());
      return title ? `\n${'#'.repeat(Number(level))} ${title}\n\n` : '';
    })
    .replace(/<hr\s*\/?>/gi, '\n---\n\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:div|section|article|figure|figcaption)[^>]*>/gi, '\n')
    .replace(/<strong>|<b>/gi, '**')
    .replace(/<\/strong>|<\/b>/gi, '**')
    .replace(/<em>|<i>/gi, '*')
    .replace(/<\/em>|<\/i>/gi, '*')
    .replace(/<del>|<s>/gi, '~~')
    .replace(/<\/del>|<\/s>/gi, '~~')
    .replace(/<[^>]+>/g, '');

  text = decodeEntities(text);

  // 收尾：整理空白（代码占位符先还原成裸文本再整理会破坏缩进，所以按行处理）
  const lines = text.split('\n').map((line) => {
    const trimmed = line.replace(/[ \t]+$/g, '');
    // 只有「单独成行的代码块占位符」需要保留缩进，其余行首空白只是 HTML 换行残留
    if (/^\u0000C\d+\u0000$/.test(trimmed.trim())) return trimmed;
    return trimmed.replace(/^[ \t]+/, '');
  });
  const collapsed = [];
  for (const line of lines) {
    if (line.trim() === '' && collapsed.at(-1)?.trim() === '') continue;
    collapsed.push(line);
  }
  text = collapsed.join('\n').trim();

  // 还原代码
  text = text.replace(
    /\u0000C(\d+)\u0000/g,
    (_m, index) => codes[Number(index)],
  );
  text = text.replace(
    /\u0000I(\d+)\u0000/g,
    (_m, index) => inlineCodes[Number(index)],
  );

  return text.trim();
}

/** 取正文和标题；正文已去掉页脚推广块。 */
export function extractArticle(html) {
  const titleTag = /<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '';
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const title = h1
    ? plainText(h1).replace(/^#\s*/, '')
    : titleTag.split('|')[0].trim();

  const start = html.indexOf('<h2 id="');
  if (start < 0) return { title, body: '' };

  const endCandidates = [
    html.indexOf('<footer', start),
    html.indexOf('class="page-edit"', start),
    html.indexOf('class="page-nav"', start),
  ].filter((index) => index > start);
  const end = endCandidates.length ? Math.min(...endCandidates) : html.length;
  let body = html.slice(start, end);

  // 正文末尾是公众号推广块，从它前面那条分隔线开始截掉
  const promo = body.indexOf('最新的图解文章都在公众号首发');
  if (promo > 0) {
    const cut = body.lastIndexOf('<hr', promo);
    if (cut > 0) body = body.slice(0, cut);
  }

  return { title, body };
}

/**
 * 把正文切成章节/题目。
 * 有 h3 时按 h2 分章、h3 取题；没有 h3 时 h2 直接当题（章节名为空）。
 */
export function parseSections(body) {
  const headingRe = /<h([23])\s+id="[^"]*"[^>]*>([\s\S]*?)<\/h\1>/gi;
  const headings = [];
  let match;
  while ((match = headingRe.exec(body)) !== null) {
    headings.push({
      level: Number(match[1]),
      title: plainText(match[2].replace(/<a\b[^>]*>#<\/a>/gi, '')),
      contentStart: match.index + match[0].length,
      index: match.index,
    });
  }

  const hasQuestions = headings.some((heading) => heading.level === 3);
  const questionLevel = hasQuestions ? 3 : 2;

  const sections = [];
  if (hasQuestions) {
    for (let i = 0; i < headings.length; i += 1) {
      const heading = headings[i];
      if (heading.level !== 2) continue;
      const next = headings.slice(i + 1).find((item) => item.level <= 2);
      sections.push({
        title: heading.title,
        start: heading.contentStart,
        end: next ? next.index : body.length,
        questions: [],
      });
    }
  } else {
    sections.push({ title: '', start: 0, end: body.length, questions: [] });
  }

  for (const section of sections) {
    for (const heading of headings) {
      if (heading.level !== questionLevel) continue;
      if (heading.index < section.start || heading.index >= section.end) {
        continue;
      }
      const nextHeading = headings.find((item) => item.index > heading.index);
      section.questions.push({
        title: heading.title,
        body: body.slice(
          heading.contentStart,
          nextHeading ? nextHeading.index : body.length,
        ),
      });
    }
  }

  return sections.filter((section) => section.questions.length > 0);
}

/** 抓一个页面并转成章节 + 卡片。 */
export function extractPage(pageUrl, html) {
  const { title, body } = extractArticle(html);
  const sections = parseSections(body);
  const cards = [];
  const chapters = [];

  for (const section of sections) {
    const chapterCards = [];
    for (const question of section.questions) {
      const front = question.title.trim();
      const back = htmlToMarkdown(question.body);
      if (!front || !back) continue;
      chapterCards.push({ front, back, chapter: section.title || undefined });
    }
    if (chapterCards.length === 0) continue;
    chapters.push({ name: section.title, cards: chapterCards });
    cards.push(...chapterCards);
  }

  return { pageUrl, title, chapters, cards };
}

/** 组装 ListDungeon 导入包（含牌组、章节、卡片、记忆状态）。 */
export function buildBundle({
  pageUrl,
  deckName,
  chapters,
  now,
  deviceId = 'import-xiaolin',
  appVersion = '0.1.0',
}) {
  const deckId = shortId('deck', `${deckName}|${pageUrl}`);
  const decks = [
    {
      id: deckId,
      name: deckName,
      parent_id: null,
      new_card_daily_limit: 10,
      sort_order: 0,
      created_at: now,
      updated_at: now,
      updated_by: 'import',
      deleted_at: null,
      rev: 1,
    },
  ];
  const cards = [];
  const memoryStates = [];
  const markdown = [`# ${deckName}`, '', `来源：${pageUrl}`, ''];
  const usedIds = new Set();

  chapters.forEach((chapter, chapterIndex) => {
    const chapterName = chapter.name.trim();
    const chapterId = chapterName
      ? shortId('deck', `${deckId}|${chapterName}`)
      : null;
    if (chapterId) {
      decks.push({
        id: chapterId,
        name: chapterName,
        parent_id: deckId,
        new_card_daily_limit: 10,
        sort_order: chapterIndex,
        created_at: now,
        updated_at: now,
        updated_by: 'import',
        deleted_at: null,
        rev: 1,
      });
    }
    if (chapterName) markdown.push(`## ${chapterName}`, '');

    chapter.cards.forEach((card, cardIndex) => {
      let id = shortId('card', `${deckId}|${chapterName}|${card.front}`);
      // 同章节出现同名题目时加序号，避免主键冲突
      let occurrence = 1;
      while (usedIds.has(id)) {
        occurrence += 1;
        id = shortId(
          'card',
          `${deckId}|${chapterName}|${card.front}|${occurrence}`,
        );
      }
      usedIds.add(id);
      cards.push({
        id,
        deck_id: deckId,
        chapter_id: chapterId,
        front: card.front,
        back: card.back,
        source: pageUrl,
        sort_order: cardIndex,
        created_at: now,
        updated_at: now,
        updated_by: 'import',
        deleted_at: null,
        rev: 1,
        is_favorite: 0,
        favorite_order: 0,
      });
      memoryStates.push({
        card_id: id,
        last_interval_days: 0,
        due_at: null,
        schedule_id: null,
        last_rating: null,
        review_count: 0,
        stability: null,
        difficulty: null,
        retrievability: null,
        updated_at: now,
        first_reviewed_at: null,
        first_review_local_date: null,
        in_study_pool: 1,
        study_added_local_date: null,
      });
      markdown.push(`### ${card.front}`, '', card.back, '');
    });
  });

  const bundle = {
    format: 'listdungeon.export',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now,
    appVersion,
    deviceId,
    data: {
      task: [],
      taskCompletion: [],
      taskStep: [],
      deck: decks,
      card: cards,
      memoryState: memoryStates,
      review: [],
      actionEvent: [],
    },
  };

  return { bundle, deckId, markdown: markdown.join('\n') };
}

/** 生成内置牌组的 TS 模块。 */
export function renderBuiltinTs({
  exportName,
  decks,
  source,
  importLine = "import type { BuiltinDeck } from './builtinDecks';",
}) {
  const lines = [
    '/**',
    ' * 由 tools/build-xiaolin-interview-decks.mjs 生成，勿手改。',
    ` * 来源：${source}`,
    ' */',
    importLine,
    '',
    `export const ${exportName}: BuiltinDeck[] = [`,
  ];

  for (const deck of decks) {
    lines.push('  {');
    lines.push(`    id: ${JSON.stringify(deck.id)},`);
    lines.push(`    name: ${JSON.stringify(deck.name)},`);
    lines.push(`    description: ${JSON.stringify(deck.description)},`);
    lines.push(`    category: ${JSON.stringify(deck.category)},`);
    lines.push(`    subcategory: ${JSON.stringify(deck.subcategory)},`);
    lines.push('    cards: [');
    for (const card of deck.cards) {
      lines.push('      {');
      lines.push(`        front: ${JSON.stringify(card.front)},`);
      lines.push(`        back: ${JSON.stringify(card.back)},`);
      if (card.chapter) {
        lines.push(`        chapter: ${JSON.stringify(card.chapter)},`);
      }
      lines.push('      },');
    }
    lines.push('    ],');
    lines.push('  },');
  }

  lines.push('];', '');
  return lines.join('\n');
}
