import type { RawSql } from '@/data/driver';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { rebuildDailyStats } from '@/data/services/statsService';
import { serializeTaskTags } from '@/domain/taskMeta';
import {
  DAY_MS,
  localDate,
  localDateToEpoch,
  shiftLocalDate,
} from '@/domain/time';
import { getTimeZone } from '@/platform/device';
import { MOCK_ENABLED, MOCK_SEED_VERSION } from './config';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const APP_VERSION = '0.1.0-mock';

type Difficulty = 'easy' | 'normal' | 'hard';
type Rating = 'again' | 'hard' | 'good';

interface Moment {
  date: string;
  ms: number;
}

interface TaskStepSeed {
  title: string;
  done?: boolean;
}

interface TaskSeed {
  id: string;
  title: string;
  note?: string | null;
  difficulty: Difficulty;
  tags?: string[];
  due?: { offset: number; hour: number; minute?: number } | null;
  remind?: { offset: number; hour: number; minute?: number } | null;
  repeat?: string;
  status?: 'open' | 'done';
  created: { offset: number; hour: number; minute?: number };
  completed?: { offset: number; hour: number; minute?: number; xp: number };
  steps?: TaskStepSeed[];
}

interface DeckSeed {
  id: string;
  name: string;
  parentId?: string | null;
  created: { offset: number; hour: number };
}

interface StateSeed {
  reviewCount: number;
  /** 相对当前时间；正数表示未来到期，负数表示已经到期。 */
  dueDeltaMs?: number;
  lastRating?: Rating;
  intervalDays?: number;
  firstReviewDaysAgo?: number;
  lastReviewDaysAgo?: number;
  rewarded?: boolean;
}

interface CardSeed {
  id: string;
  deckId: string;
  chapterId: string | null;
  front: string;
  back: string;
  favoriteOrder?: number;
  created: { offset: number; hour: number };
  state: StateSeed;
}

interface EventSeed {
  eventId: string;
  type: string;
  sourceType: string;
  sourceId: string;
  deckId?: string | null;
  dedupeKey: string;
  xp: number;
  occurredAt: number;
  reversesEventId?: string | null;
  algoVersion?: string | null;
  payload?: unknown;
}

const TASKS: TaskSeed[] = [
  {
    id: 'mock-task-long',
    title:
      '把《深入理解计算机系统》第三版第六章「存储器层次结构」的读书笔记整理成可复习的闪卡，并补充缓存命中率、局部性原理和写回策略的例题',
    note: '这一章的概念特别多，先别急着做完整套笔记。先把「缓存为什么有效」「局部性如何被利用」「写回和写直达各自的代价」三条主线写清楚，再给每个概念配一张能自测的卡片。例题只做 6.4 节，错题要记录错因，不要只抄答案。',
    difficulty: 'hard',
    tags: ['学习', 'CSAPP', '存储器', '长期项目'],
    due: { offset: 0, hour: 20 },
    remind: { offset: 0, hour: 19 },
    repeat: 'weekly',
    created: { offset: -6, hour: 9 },
    steps: [
      {
        title:
          '拆出第 6 章的关键概念：缓存、局部性、写回 / 写直达、命中率与缺失代价',
        done: true,
      },
      {
        title:
          '为每个概念写 2 张问答卡，题面只写一个可以独立回答的问题，答案补一个例子',
      },
      {
        title:
          '做一遍 6.4 节的练习题，把错题原因写成一句话，而不是只记正确答案',
      },
    ],
  },
  {
    id: 'mock-task-mail',
    title: '给团队写一封关于下周迭代范围的同步邮件',
    note: '重点说明这次砍掉了哪些需求，以及为什么。',
    difficulty: 'normal',
    tags: ['工作'],
    due: { offset: 1, hour: 18 },
    created: { offset: -5, hour: 10 },
  },
  {
    id: 'mock-task-url',
    title:
      'Reply to Sarah about the Q4 roadmap sync — include the revised timeline, the open questions from last Friday, and the link to the shared doc',
    note: 'Reference: https://example.com/workspace/roadmap/q4/very/long/path/that/should/wrap/nicely?utm_source=email&utm_medium=thread&utm_campaign=q4-roadmap-sync-2026',
    difficulty: 'easy',
    tags: ['Work', 'Followup'],
    due: { offset: 2, hour: 12 },
    created: { offset: -4, hour: 11 },
  },
  {
    id: 'mock-task-reading',
    title: '每日阅读 20 页',
    note: '读不完也没关系，先保持每天翻开书。',
    difficulty: 'easy',
    tags: ['阅读'],
    due: { offset: 0, hour: 22 },
    repeat: 'daily',
    created: { offset: -30, hour: 8 },
  },
  {
    id: 'mock-task-design',
    title: '整理设计稿：首页空状态、加载状态、错误状态与长文本溢出',
    note: '把每种状态都截一张图，标出需要开发注意的边界条件。长文本要覆盖中文、英文、URL、emoji 和连续数字。',
    difficulty: 'normal',
    tags: ['设计', '边界'],
    due: { offset: 3, hour: 17 },
    created: { offset: -3, hour: 14 },
    steps: [
      { title: '空状态：没有任务、没有技能系、没有收藏', done: true },
      { title: '加载状态：首屏骨架与按钮忙碌态', done: true },
      { title: '错误状态：数据库打开失败、导入失败、通知权限被拒' },
      { title: '长文本：标题、备注、标签、章节名、卡片题面与答案' },
      {
        title:
          '把以上截图整理进一个文档，并在每条下面写一句「这里最容易坏在哪里」',
      },
    ],
  },
  {
    id: 'mock-task-unbroken',
    title:
      '排查 https://example.com/a/very/long/path/that/keeps/going/and/going/until/it/definitely/wraps?query=abcdefghijklmnopqrstuvwxyz0123456789',
    difficulty: 'normal',
    due: null,
    created: { offset: -2, hour: 15 },
  },
  {
    id: 'mock-task-bills',
    title: '交水电费',
    difficulty: 'easy',
    tags: ['生活'],
    due: { offset: -1, hour: 12 },
    remind: { offset: -1, hour: 9 },
    created: { offset: -8, hour: 9 },
  },
  {
    id: 'mock-task-emoji',
    title:
      '🧪 验证「长文本 + emoji + 数字 1234567890」在卡片里的折行表现，顺便看看标签很多时会不会把标题挤到下一行',
    note: '这段备注故意写得很长很长很长：先是一段中文，然后 mixed English words, then a URL-like token https://example.com/abcdefghijklmnopqrstuvwxyz0123456789, 最后再来一串 emoji 🧪🧱🪄✨。',
    difficulty: 'normal',
    tags: ['测试', 'UI', '长文本', '边界'],
    due: { offset: 4, hour: 16 },
    created: { offset: -1, hour: 16 },
  },
  {
    id: 'mock-task-minimal',
    title: '只写标题，不写备注和标签',
    difficulty: 'easy',
    due: null,
    created: { offset: 0, hour: 8 },
  },
  {
    id: 'mock-task-done-1',
    title: '完成今日最重要的一件事：把季度复盘写成 3 条可执行结论',
    difficulty: 'normal',
    tags: ['复盘'],
    due: { offset: 0, hour: 9 },
    status: 'done',
    created: { offset: -2, hour: 9 },
    completed: { offset: 0, hour: 9, minute: 10, xp: 20 },
    steps: [
      { title: '列出本季度做成的三件事', done: true },
      { title: '给每件事写一个「下次继续 / 下次别做」的判断', done: true },
    ],
  },
  {
    id: 'mock-task-done-2',
    title: '清理收件箱并归档 20 封邮件',
    difficulty: 'easy',
    tags: ['收件箱'],
    due: { offset: 0, hour: 10 },
    status: 'done',
    created: { offset: -1, hour: 8 },
    completed: { offset: 0, hour: 10, minute: 20, xp: 10 },
  },
  {
    id: 'mock-task-done-3',
    title: '写一页产品路线图草稿，标出「必须做 / 可以等 / 先不做」',
    difficulty: 'hard',
    tags: ['产品'],
    due: { offset: 0, hour: 14 },
    status: 'done',
    created: { offset: -1, hour: 9 },
    completed: { offset: 0, hour: 14, minute: 30, xp: 40 },
  },
  {
    id: 'mock-task-done-4',
    title: '整理上周的会议纪要并同步给三位项目成员',
    difficulty: 'normal',
    tags: ['会议'],
    due: { offset: -1, hour: 18 },
    status: 'done',
    created: { offset: -3, hour: 10 },
    completed: { offset: -1, hour: 18, minute: 5, xp: 20 },
    steps: [
      { title: '补全决策记录和待办负责人', done: true },
      { title: '把待办拆成可以独立完成的小项', done: true },
    ],
  },
  {
    id: 'mock-task-done-5',
    title: '每日拉伸 10 分钟',
    difficulty: 'easy',
    tags: ['健康'],
    due: { offset: -1, hour: 21 },
    repeat: 'daily',
    status: 'done',
    created: { offset: -20, hour: 21 },
    completed: { offset: -1, hour: 21, minute: 15, xp: 10 },
  },
  {
    id: 'mock-task-done-6',
    title: '把上周的读书笔记整理成可搜索的摘录',
    difficulty: 'normal',
    tags: ['学习', '长期项目'],
    due: { offset: -8, hour: 21 },
    status: 'done',
    created: { offset: -12, hour: 9 },
    completed: { offset: -8, hour: 21, minute: 40, xp: 20 },
  },
  {
    id: 'mock-task-done-7',
    title: '给旧项目补一份 README：启动方式、目录结构、容易踩的坑',
    difficulty: 'hard',
    tags: ['工作', '文档'],
    due: { offset: -15, hour: 18 },
    status: 'done',
    created: { offset: -20, hour: 10 },
    completed: { offset: -15, hour: 18, minute: 20, xp: 40 },
  },
  {
    id: 'mock-task-done-8',
    title: '换掉用了三年的水杯',
    difficulty: 'easy',
    tags: ['生活'],
    due: null,
    status: 'done',
    created: { offset: -25, hour: 20 },
    completed: { offset: -24, hour: 12, minute: 5, xp: 10 },
  },
  {
    id: 'mock-task-done-9',
    title: '月度复盘：这个月哪三件事值得继续做',
    difficulty: 'normal',
    tags: ['复盘', '生活'],
    due: { offset: -34, hour: 21 },
    status: 'done',
    created: { offset: -36, hour: 9 },
    completed: { offset: -33, hour: 21, minute: 30, xp: 20 },
    steps: [
      { title: '列出这个月完成的三件事', done: true },
      { title: '标出哪一件最值得下个月继续做', done: true },
    ],
  },
  {
    id: 'mock-task-future-1',
    title: '明天早上把周报发给团队',
    difficulty: 'normal',
    tags: ['工作'],
    due: { offset: 1, hour: 9 },
    repeat: 'weekly',
    created: { offset: -2, hour: 9 },
  },
  {
    id: 'mock-task-future-2',
    title: '后天复盘这周的闪卡，挑出仍然模糊的三张',
    difficulty: 'easy',
    tags: ['学习', '复盘'],
    due: { offset: 2, hour: 20 },
    repeat: 'weekly',
    created: { offset: -1, hour: 20 },
  },
];

const DECKS: DeckSeed[] = [
  {
    id: 'mock-deck-1',
    name: '英语词汇 · 雅思核心 3500',
    created: { offset: -45, hour: 9 },
  },
  {
    id: 'mock-deck-2',
    name: '编程 / TypeScript 类型体操',
    created: { offset: -30, hour: 10 },
  },
  {
    id: 'mock-deck-3',
    name: '一个空技能系',
    created: { offset: -20, hour: 11 },
  },
  {
    id: 'mock-deck-4',
    name: '超长名称技能系：包含标点、English words and a very long descriptive suffix to test wrapping and truncation behavior',
    created: { offset: -10, hour: 12 },
  },
  {
    id: 'mock-chapter-1-1',
    name: '第一章：学术场景高频词（含同义替换与搭配）',
    parentId: 'mock-deck-1',
    created: { offset: -44, hour: 9 },
  },
  {
    id: 'mock-chapter-1-2',
    name: '第二章：环境、科技与社会议题',
    parentId: 'mock-deck-1',
    created: { offset: -43, hour: 9 },
  },
  {
    id: 'mock-chapter-1-3',
    name: '第三章：暂时还没有卡片的分支',
    parentId: 'mock-deck-1',
    created: { offset: -42, hour: 9 },
  },
  {
    id: 'mock-chapter-4-1',
    name: '分支名称也可能非常长：第一章 · 认知科学与记忆曲线（实验组 A/B）',
    parentId: 'mock-deck-4',
    created: { offset: -9, hour: 12 },
  },
];

const CARDS: CardSeed[] = [
  {
    id: 'mock-card-1-1',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-1',
    front:
      'Describe a time when you had to adapt to a significant change in your study or work environment. What was the change, how did you respond, and what did you learn from it?',
    back: 'A strong answer usually follows a simple structure: (1) name the change clearly, (2) describe your initial reaction and the concrete actions you took, (3) explain the result, and (4) reflect on what you would do differently next time. Useful phrases: “I had to rethink my approach”, “I broke the problem into smaller steps”, “Looking back, I would have asked for feedback earlier.”',
    created: { offset: -40, hour: 9 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-1-2',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-1',
    front: 'ubiquitous',
    back: 'adj. 无处不在的；普遍存在的。例：Smartphones have become ubiquitous in modern life. 同义替换：omnipresent / pervasive / widespread。写作时可以搭配 “ubiquitous access to information”。',
    favoriteOrder: 0,
    created: { offset: -38, hour: 9 },
    state: {
      reviewCount: 3,
      dueDeltaMs: -3 * HOUR_MS,
      lastRating: 'hard',
      intervalDays: 1,
      firstReviewDaysAgo: 18,
      lastReviewDaysAgo: 4,
      rewarded: true,
    },
  },
  {
    id: 'mock-card-1-3',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-1',
    front: 'mitigate',
    back: 'v. 减轻、缓和（不良影响）。常见搭配：mitigate the risk / mitigate the impact / mitigate climate change。注意不要和 “meditate”（冥想）混淆。例句：Planting trees can help mitigate the effects of urban heat.',
    created: { offset: -36, hour: 9 },
    state: {
      reviewCount: 4,
      dueDeltaMs: DAY_MS,
      lastRating: 'good',
      intervalDays: 3,
      firstReviewDaysAgo: 25,
      lastReviewDaysAgo: 2,
    },
  },
  {
    id: 'mock-card-1-4',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-2',
    front: 'sustainable development',
    back: '可持续发展：既满足当代人的需要，又不损害后代人满足其需要的能力。常见搭配：promote sustainable development / sustainable economic growth / a sustainable approach to urban planning。写作里不要只写 “protect the environment”，要落到“资源使用、代际公平、经济与环境的平衡”三个层面。',
    favoriteOrder: 1,
    created: { offset: -34, hour: 9 },
    state: {
      reviewCount: 6,
      dueDeltaMs: 30 * DAY_MS,
      lastRating: 'good',
      intervalDays: 30,
      firstReviewDaysAgo: 60,
      lastReviewDaysAgo: 5,
    },
  },
  {
    id: 'mock-card-1-5',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-2',
    front: 'carbon footprint',
    back: '碳足迹：个人、组织或产品在其生命周期中直接或间接产生的温室气体排放总量。例句：Taking public transport is one of the simplest ways to reduce your carbon footprint.',
    created: { offset: -32, hour: 9 },
    state: {
      reviewCount: 2,
      dueDeltaMs: -2 * DAY_MS,
      lastRating: 'again',
      intervalDays: 0,
      firstReviewDaysAgo: 8,
      lastReviewDaysAgo: 3,
    },
  },
  {
    id: 'mock-card-1-6',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-2',
    front: 'a double-edged sword',
    back: '双刃剑：既有好处也有坏处的事物。例句：Social media is a double-edged sword — it connects people, but it can also amplify misinformation. 同义表达：a mixed blessing。',
    created: { offset: -30, hour: 9 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-1-7',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-2',
    front:
      '请用英文解释「机会成本」（opportunity cost），并给出一个与个人学习计划相关的例子，说明为什么选择 A 意味着放弃 B 的潜在收益。',
    back: 'Opportunity cost is the value of the next best alternative you give up when you make a choice. Example: if you spend two hours watching short videos instead of practising speaking, the opportunity cost is the speaking practice you could have done. 回答时先给定义，再给一个具体选择，最后说明被放弃的那一项为什么有价值。',
    favoriteOrder: 2,
    created: { offset: -28, hour: 9 },
    state: {
      reviewCount: 3,
      dueDeltaMs: -1 * HOUR_MS,
      lastRating: 'hard',
      intervalDays: 1,
      firstReviewDaysAgo: 16,
      lastReviewDaysAgo: 5,
      rewarded: true,
    },
  },
  {
    id: 'mock-card-1-8',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-1',
    front: 'resilient',
    back: 'adj. 有韧性的；能迅速恢复的。例句：Children are often more resilient than adults expect. 搭配：a resilient community / a resilient economy。名词：resilience。',
    created: { offset: -26, hour: 9 },
    state: {
      reviewCount: 5,
      dueDeltaMs: 7 * DAY_MS,
      lastRating: 'good',
      intervalDays: 7,
      firstReviewDaysAgo: 40,
      lastReviewDaysAgo: 6,
    },
  },
  {
    id: 'mock-card-1-9',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-2',
    front: 'stakeholder',
    back: 'n. 利益相关者；有权参与或受影响的人。例句：We need to consult all stakeholders before changing the policy. 注意和 shareholder（股东）区分。',
    created: { offset: -24, hour: 9 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-1-10',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-1',
    front: 'trade-off',
    back: 'n. 权衡；取舍。例句：There is a trade-off between speed and accuracy. 常见句型：make a trade-off between A and B。',
    created: { offset: -22, hour: 9 },
    state: {
      reviewCount: 4,
      dueDeltaMs: 2 * DAY_MS,
      lastRating: 'good',
      intervalDays: 3,
      firstReviewDaysAgo: 30,
      lastReviewDaysAgo: 2,
    },
  },
  {
    id: 'mock-card-1-11',
    deckId: 'mock-deck-1',
    chapterId: 'mock-chapter-1-2',
    front: 'in the long run',
    back: '从长远来看。例句：In the long run, consistent practice matters more than a single intense study session. 同义表达：over time / in the long term。',
    created: { offset: -20, hour: 9 },
    state: {
      reviewCount: 2,
      dueDeltaMs: -30 * MINUTE_MS,
      lastRating: 'good',
      intervalDays: 1,
      firstReviewDaysAgo: 10,
      lastReviewDaysAgo: 1,
    },
  },
  {
    id: 'mock-card-1-12',
    deckId: 'mock-deck-1',
    chapterId: null,
    front: 'serendipity',
    back: 'n. 意外发现美好事物的运气；机缘巧合。例句：Finding that little bookshop was pure serendipity. 注意：它强调“意外且美好”，不是普通的“巧合”。',
    created: { offset: -18, hour: 9 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-2-1',
    deckId: 'mock-deck-2',
    chapterId: null,
    front: '实现 `DeepReadonly<T>`，要求递归只读，并且保留数组和元组的结构。',
    back: '一个常见写法是：type DeepReadonly<T> = T extends (...args: any[]) => any ? T : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T。注意函数类型通常直接返回，否则会把函数也变成只读对象；元组会沿着 keyof 递归，数组也会被映射成只读数组。',
    created: { offset: -20, hour: 10 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-2-2',
    deckId: 'mock-deck-2',
    chapterId: null,
    front:
      '什么是协变（covariance）与逆变（contravariance）？在 TypeScript 的函数参数里如何体现？',
    back: '协变：子类型可以赋给父类型的位置，例如返回值。逆变：父类型可以赋给子类型的位置，例如函数参数（在 strictFunctionTypes 下）。直观理解：函数接受参数的能力越强，越能替代一个“要求更弱”的函数。',
    created: { offset: -18, hour: 10 },
    state: {
      reviewCount: 3,
      dueDeltaMs: -2 * HOUR_MS,
      lastRating: 'hard',
      intervalDays: 1,
      firstReviewDaysAgo: 14,
      lastReviewDaysAgo: 3,
    },
  },
  {
    id: 'mock-card-2-3',
    deckId: 'mock-deck-2',
    chapterId: null,
    front: '用类型体操实现 `TupleToUnion<T>`。',
    back: 'type TupleToUnion<T extends readonly unknown[]> = T[number]。如果要求更严格，可以写成 T extends readonly (infer U)[] ? U : never。前者更短，后者在条件类型里更直观。',
    created: { offset: -16, hour: 10 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-2-4',
    deckId: 'mock-deck-2',
    chapterId: null,
    front:
      '解释下面这段类型为什么可能报错：\ntype Result = A extends B ? C : D;',
    back: '条件类型里的 A 如果是未约束的泛型参数，TypeScript 会延迟求值；如果 A 是联合类型，还会发生分布式条件类型。想避免分布，可以写成 [A] extends [B] ? C : D。还要注意 B 是否是裸类型参数，以及 C/D 是否在两个分支里都合法。',
    favoriteOrder: 3,
    created: { offset: -14, hour: 10 },
    state: {
      reviewCount: 5,
      dueDeltaMs: 3 * DAY_MS,
      lastRating: 'good',
      intervalDays: 3,
      firstReviewDaysAgo: 35,
      lastReviewDaysAgo: 4,
    },
  },
  {
    id: 'mock-card-2-5',
    deckId: 'mock-deck-2',
    chapterId: null,
    front: 'unknown 与 any 的区别？',
    back: 'any 会关闭类型检查，unknown 会保留检查：你可以把任何值赋给 unknown，但在使用前必须先收窄类型。工程里优先用 unknown 表示“暂时不知道的类型”，把 any 留给迁移旧代码的极少数场景。',
    created: { offset: -12, hour: 10 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-4-1',
    deckId: 'mock-deck-4',
    chapterId: 'mock-chapter-4-1',
    front:
      '这是一个故意写得很长的题面：请解释「间隔重复」为什么比一次性集中复习更有效，并说明它和「测试效应」「 desirable difficulty 」之间的关系。',
    back: '间隔重复把复习分散到多个时间点，让每次回忆都发生在“有点费力但还能想起来”的区间。测试效应说明主动回忆比被动重读更有效；desirable difficulty 则提醒我们，难度太低没有收益，难度太高会挫败。三者结合，就是“在合适的时间，做一次需要努力的主动回忆”。',
    favoriteOrder: 4,
    created: { offset: -9, hour: 12 },
    state: { reviewCount: 0 },
  },
  {
    id: 'mock-card-4-2',
    deckId: 'mock-deck-4',
    chapterId: 'mock-chapter-4-1',
    front: '什么是「测试效应」（testing effect）？',
    back: '测试效应指：相比反复阅读，主动从记忆中提取信息（测试/自测）更能促进长期保持。关键不是“考了多少次”，而是每次测试是否迫使你真正回忆，而不是看着答案点头。',
    created: { offset: -8, hour: 12 },
    state: {
      reviewCount: 2,
      dueDeltaMs: -4 * HOUR_MS,
      lastRating: 'again',
      intervalDays: 0,
      firstReviewDaysAgo: 6,
      lastReviewDaysAgo: 2,
    },
  },
  {
    id: 'mock-card-4-3',
    deckId: 'mock-deck-4',
    chapterId: 'mock-chapter-4-1',
    front: '为什么「熟悉感」不等于「记住了」？',
    back: '熟悉感来自再认：看到答案觉得“我见过”。真正记住需要在没有提示的情况下提取。只重读会不断制造熟悉感，却很少训练提取，所以考试或实际使用时仍然想不起来。',
    created: { offset: -7, hour: 12 },
    state: {
      reviewCount: 4,
      dueDeltaMs: 14 * DAY_MS,
      lastRating: 'good',
      intervalDays: 14,
      firstReviewDaysAgo: 28,
      lastReviewDaysAgo: 5,
    },
  },
];

function isRepeating(rule: string | undefined): boolean {
  return Boolean(rule && rule !== 'none' && rule !== 'custom');
}

async function clearMockRows(tx: RawSql): Promise<void> {
  const statements = [
    "DELETE FROM task_step WHERE id LIKE 'mock-%'",
    "DELETE FROM task_completion WHERE id LIKE 'mock-%'",
    "DELETE FROM task WHERE id LIKE 'mock-%'",
    "DELETE FROM memory_state WHERE card_id LIKE 'mock-%'",
    "DELETE FROM review WHERE id LIKE 'mock-%'",
    "DELETE FROM card WHERE id LIKE 'mock-%'",
    "DELETE FROM deck WHERE id LIKE 'mock-%'",
    "DELETE FROM action_event WHERE event_id LIKE 'mock-%'",
    "DELETE FROM outbox WHERE id LIKE 'mock-%'",
    'DELETE FROM daily_stat',
    "DELETE FROM meta WHERE key = 'mock_seed_version'",
  ];
  for (const statement of statements) {
    await tx.exec(statement);
  }
}

async function upsertMeta(
  tx: RawSql,
  key: string,
  value: string,
): Promise<void> {
  await tx.exec(
    `INSERT INTO meta(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

export async function maybeSeedMockData(db: AppDatabase): Promise<void> {
  if (!MOCK_ENABLED) return;

  const seeded = await db.read((tx) =>
    tx.get<{ value: string }>(
      "SELECT value FROM meta WHERE key = 'mock_seed_version'",
    ),
  );
  if (Number(seeded?.value) === MOCK_SEED_VERSION) return;

  try {
    await seedMockData(db);
  } catch (error) {
    console.warn('[ListDungeon] Mock 数据写入失败', error);
  }
}

async function seedMockData(db: AppDatabase): Promise<void> {
  const now = Date.now();
  const tz = getTimeZone();
  const today = localDate(now, tz);

  const at = (offset: number, hour: number, minute = 0): Moment => {
    const date = shiftLocalDate(today, offset);
    return { date, ms: localDateToEpoch(date, hour, minute) };
  };

  await db.write(async (tx) => {
    const deviceRow = await tx.get<{ value: string }>(
      "SELECT value FROM meta WHERE key = 'device_id'",
    );
    const deviceId = deviceRow?.value ?? 'mock-device';

    await clearMockRows(tx);

    // 旧预览库可能残留非 mock 事件，seq 从现有最大值继续，避免唯一索引冲突
    const seqRow = await tx.get<{ seq: number | null }>(
      'SELECT MAX(seq) AS seq FROM action_event',
    );
    let seq = Number(seqRow?.seq ?? 0);

    const addEvent = async (event: EventSeed): Promise<void> => {
      seq += 1;
      await tx.exec(
        `INSERT INTO action_event (
           event_id, type, source_type, source_id, deck_id, dedupe_key, xp,
           occurred_at, local_date, tz, reverses_event_id, algo_version,
           app_version, device_id, seq, payload, synced_at
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`,
        [
          event.eventId,
          event.type,
          event.sourceType,
          event.sourceId,
          event.deckId ?? null,
          event.dedupeKey,
          event.xp,
          event.occurredAt,
          localDate(event.occurredAt, tz),
          tz,
          event.reversesEventId ?? null,
          event.algoVersion ?? null,
          APP_VERSION,
          deviceId,
          seq,
          event.payload === undefined ? null : JSON.stringify(event.payload),
        ],
      );
    };

    // 任务 -----------------------------------------------------------------
    let openOrder = 0;
    for (const task of TASKS) {
      const createdAt = at(
        task.created.offset,
        task.created.hour,
        task.created.minute ?? 0,
      );
      const dueAt = task.due
        ? at(task.due.offset, task.due.hour, task.due.minute ?? 0).ms
        : null;
      const remindAt = task.remind
        ? at(task.remind.offset, task.remind.hour, task.remind.minute ?? 0).ms
        : null;
      const completedAt = task.completed
        ? at(
            task.completed.offset,
            task.completed.hour,
            task.completed.minute ?? 0,
          ).ms
        : null;
      const status = task.status ?? 'open';
      const sortOrder = status === 'open' ? openOrder++ : 0;
      const updatedAt = completedAt ?? createdAt.ms;

      await tx.exec(
        `INSERT INTO task (
           id, title, note, difficulty, tags, due_at, remind_at, repeat_rule,
           status, sort_order, created_at, updated_at, updated_by, deleted_at, rev
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,1)`,
        [
          task.id,
          task.title,
          task.note ?? null,
          task.difficulty,
          serializeTaskTags(task.tags ?? []),
          dueAt,
          remindAt,
          task.repeat ?? 'none',
          status,
          sortOrder,
          createdAt.ms,
          updatedAt,
          deviceId,
        ],
      );

      const steps = task.steps ?? [];
      for (let index = 0; index < steps.length; index += 1) {
        const step = steps[index];
        if (!step) continue;
        await tx.exec(
          `INSERT INTO task_step (
             id, task_id, title, done, sort_order,
             created_at, updated_at, updated_by, deleted_at, rev
           ) VALUES (?,?,?,?,?,?,?,?,NULL,1)`,
          [
            `${task.id}-step-${index + 1}`,
            task.id,
            step.title,
            step.done ? 1 : 0,
            index,
            createdAt.ms,
            createdAt.ms,
            deviceId,
          ],
        );
      }

      if (task.completed && completedAt !== null) {
        const occurrenceId = isRepeating(task.repeat)
          ? `${task.id}:${localDate(completedAt, tz)}`
          : task.id;
        const eventId = `mock-event-${task.id}`;
        const completionId = `mock-completion-${task.id}`;

        await addEvent({
          eventId,
          type: 'task_completed',
          sourceType: 'task',
          sourceId: task.id,
          dedupeKey: `task:${task.id}:${occurrenceId}`,
          xp: task.completed.xp,
          occurredAt: completedAt,
          payload: {
            completionId,
            difficulty: task.difficulty,
            occurrenceId,
            previousDueAt: dueAt,
            previousRemindAt: remindAt,
            repeatRule: task.repeat ?? 'none',
          },
        });

        await tx.exec(
          `INSERT INTO task_completion (
             id, task_id, occurrence_id, completed_at, reversed_at,
             reward_event_id, reverse_event_id, spawned_task_id
           ) VALUES (?,?,?,?,NULL,?,NULL,NULL)`,
          [completionId, task.id, occurrenceId, completedAt, eventId],
        );
      }
    }

    // 技能系、分支、卡片 ---------------------------------------------------
    for (let index = 0; index < DECKS.length; index += 1) {
      const deck = DECKS[index];
      if (!deck) continue;
      const createdAt = at(deck.created.offset, deck.created.hour);
      await tx.exec(
        `INSERT INTO deck (
           id, name, parent_id, new_card_daily_limit, sort_order,
           created_at, updated_at, updated_by, deleted_at, rev
         ) VALUES (?,?,?,?,?,?,?,?,NULL,1)`,
        [
          deck.id,
          deck.name,
          deck.parentId ?? null,
          10,
          deck.parentId ? index % 10 : index,
          createdAt.ms,
          createdAt.ms,
          deviceId,
        ],
      );
    }

    const deckOrder = new Map<string, number>();

    for (const card of CARDS) {
      const createdAt = at(card.created.offset, card.created.hour);
      const order = deckOrder.get(card.deckId) ?? 0;
      deckOrder.set(card.deckId, order + 1);

      const reviewCount = card.state.reviewCount;
      const dueAt =
        reviewCount === 0 ? null : now + (card.state.dueDeltaMs ?? DAY_MS);
      const scheduleId =
        reviewCount === 0 ? null : `mock-schedule-${card.id}-${reviewCount}`;
      const lastRating = reviewCount === 0 ? null : card.state.lastRating;
      const intervalDays =
        reviewCount === 0
          ? 0
          : (card.state.intervalDays ?? Math.max(1, reviewCount * 2));
      const firstReviewAt =
        reviewCount === 0
          ? null
          : now - (card.state.firstReviewDaysAgo ?? 20) * DAY_MS;
      const firstReviewDate =
        firstReviewAt === null ? null : localDate(firstReviewAt, tz);
      const lastReviewAt =
        reviewCount === 0
          ? null
          : now - (card.state.lastReviewDaysAgo ?? 3) * DAY_MS;

      await tx.exec(
        `INSERT INTO card (
           id, deck_id, chapter_id, front, back, source, sort_order,
           created_at, updated_at, updated_by, deleted_at, rev,
           is_favorite, favorite_order
         ) VALUES (?,?,?,?,?,NULL,?,?,?,?,NULL,1,?,?)`,
        [
          card.id,
          card.deckId,
          card.chapterId,
          card.front,
          card.back,
          order,
          createdAt.ms,
          createdAt.ms,
          deviceId,
          card.favoriteOrder === undefined ? 0 : 1,
          card.favoriteOrder ?? 0,
        ],
      );

      await tx.exec(
        `INSERT INTO memory_state (
           card_id, last_interval_days, due_at, schedule_id,
           last_rating, review_count, stability, difficulty, retrievability,
           updated_at, first_reviewed_at, first_review_local_date, in_study_pool,
           study_added_local_date
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`,
        [
          card.id,
          intervalDays,
          dueAt,
          scheduleId,
          lastRating,
          reviewCount,
          reviewCount === 0 ? null : Math.max(0.8, reviewCount * 1.2),
          reviewCount === 0 ? null : 4,
          reviewCount === 0 ? null : 0.9,
          now - DAY_MS,
          firstReviewAt,
          firstReviewDate,
          reviewCount === 0 ? 0 : 1,
        ],
      );

      if (reviewCount > 0 && scheduleId && lastReviewAt !== null) {
        const reviewId = `mock-review-${card.id}`;
        await tx.exec(
          `INSERT INTO review (
             id, card_id, schedule_id, next_schedule_id, rating, reviewed_at,
             local_date, elapsed_days, scheduled_interval_days,
             review_duration_ms, level_before, level_after,
             stability_before, stability_after, difficulty_before,
             difficulty_after, next_due_at, is_reward_eligible,
             algo_version, device_id
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            reviewId,
            card.id,
            scheduleId,
            scheduleId,
            lastRating,
            lastReviewAt,
            localDate(lastReviewAt, tz),
            intervalDays,
            intervalDays,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            dueAt,
            card.state.rewarded ? 1 : 0,
            'mvp/v1',
            deviceId,
          ],
        );

        if (card.state.rewarded) {
          await addEvent({
            eventId: `mock-event-reward-${card.id}`,
            type: 'review_recorded',
            sourceType: 'review',
            sourceId: reviewId,
            deckId: card.deckId,
            dedupeKey: `review:${card.id}:${scheduleId}`,
            xp: 4,
            occurredAt: lastReviewAt,
            algoVersion: 'mvp/v1',
            payload: { cardId: card.id, rating: lastRating },
          });
        }
      }
    }

    // 历史事件：让成长页有 30 天的热力图、趋势和连续天数 ----------------
    const REST_DAYS = new Set([-29, -27, -24, -21, -18, -14, -11, -8]);
    const TASK_XP_CYCLE = [20, 40, 10, 20, 20, 40];
    let dayIndex = 0;

    for (let offset = -29; offset <= -1; offset += 1) {
      if (REST_DAYS.has(offset)) continue;

      const taskCount = 3 + (dayIndex % 4);
      for (let index = 0; index < taskCount; index += 1) {
        const moment = at(
          offset,
          8 + ((index * 2) % 10),
          (index * 13 + dayIndex * 7) % 60,
        );
        const xp =
          TASK_XP_CYCLE[(dayIndex + index) % TASK_XP_CYCLE.length] ?? 20;
        await addEvent({
          eventId: `mock-event-history-task-${Math.abs(offset)}-${index}`,
          type: 'task_completed',
          sourceType: 'task',
          sourceId: `mock-history-task-${moment.date}-${index}`,
          dedupeKey: `mock-history:task:${moment.date}:${index}`,
          xp,
          occurredAt: moment.ms,
          payload: { mock: true, kind: 'history-task' },
        });
      }

      const reviewCount = dayIndex % 5;
      for (let index = 0; index < reviewCount; index += 1) {
        const moment = at(offset, 19, (index * 11 + dayIndex * 3) % 60);
        await addEvent({
          eventId: `mock-event-history-review-${Math.abs(offset)}-${index}`,
          type: 'review_recorded',
          sourceType: 'review',
          sourceId: `mock-history-review-${moment.date}-${index}`,
          dedupeKey: `mock-history:review:${moment.date}:${index}`,
          xp: 4,
          occurredAt: moment.ms,
          algoVersion: 'mvp/v1',
          payload: { mock: true, kind: 'history-review' },
        });
      }

      dayIndex += 1;
    }

    // 今天额外的一次复习，让「今日」统计不为空
    const todayReview = at(0, 11, 5);
    await addEvent({
      eventId: 'mock-event-history-review-today',
      type: 'review_recorded',
      sourceType: 'review',
      sourceId: 'mock-history-review-today',
      dedupeKey: `mock-history:review:${todayReview.date}:today`,
      xp: 4,
      occurredAt: todayReview.ms,
      algoVersion: 'mvp/v1',
      payload: { mock: true, kind: 'history-review-today' },
    });

    // 一条跨设备对账调整：成长页会出现「其他调整」
    const reconcile = at(-8, 15, 30);
    await addEvent({
      eventId: 'mock-event-server-reconcile',
      type: 'server_reconcile',
      sourceType: 'server',
      sourceId: 'mock-server-reconcile',
      dedupeKey: 'mock-history:server-reconcile',
      xp: -12,
      occurredAt: reconcile.ms,
      payload: { mock: true, reason: '模拟一次跨设备对账调整' },
    });

    // 设置、待同步队列 -----------------------------------------------------
    await upsertMeta(tx, 'new_card_daily_limit', '12');
    await upsertMeta(tx, 'review_round_limit', '20');
    await upsertMeta(tx, 'target_retention', '0.9');

    const outboxRows = [
      ['mock-outbox-1', 'event', 'mock-event-done-1'],
      ['mock-outbox-2', 'event', 'mock-event-done-2'],
      ['mock-outbox-3', 'event', 'mock-event-done-3'],
      ['mock-outbox-4', 'entity', 'mock-task-long'],
      ['mock-outbox-5', 'entity', 'mock-card-1-2'],
    ] as const;
    for (const [id, kind, refId] of outboxRows) {
      await tx.exec(
        `INSERT INTO outbox (id, kind, ref_id, created_at, attempts, last_error)
         VALUES (?,?,?,?,0,NULL)`,
        [id, kind, refId, now],
      );
    }

    await rebuildDailyStats(tx);
    await upsertMeta(tx, 'mock_seed_version', String(MOCK_SEED_VERSION));
  });
}
