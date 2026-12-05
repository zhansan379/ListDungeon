import { createCard, setCardStudyPool } from '../data/commands/cardCommands';
import { createDeck } from '../data/commands/deckCommands';
import { recordFocusSession } from '../data/commands/focusCommands';
import { recordReview } from '../data/commands/reviewCommands';
import { completeTask, createTask } from '../data/commands/taskCommands';
import type { AppDatabase } from '../data/sqlite/appDatabase';
import type { TaskRow } from '../data/rows';
import type { Difficulty } from '../domain/types';
import type { Quadrant } from '../domain/quadrant';
import { localDate, localDateToEpoch, shiftLocalDate } from '../domain/time';
import { makeCommandContext } from '../platform/appContext';
import { getTimeZone } from '../platform/device';

/** 只在本地开发时注入，构建产物里不会执行。 */
const SEED_FLAG = 'listdungeon.mockSeed.v1';
const MINUTE = 60 * 1000;

interface SeedTaskInput {
  title: string;
  note?: string;
  difficulty?: Difficulty;
  tags?: string[];
  quadrant?: Quadrant;
  steps?: Array<{ title: string; done?: boolean }>;
  repeatRule?: string;
}

/**
 * H5 开发预览用的中文 Mock 数据。
 * 只在数据库为空时执行一次，避免覆盖手工录入的数据。
 */
export async function seedMockDataIfNeeded(db: AppDatabase): Promise<boolean> {
  if (!import.meta.env.DEV) return false;
  if (readFlag()) return false;

  const hasData = await db.read(async (tx) => {
    const tasks = await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM task');
    const decks = await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM deck');
    return Number(tasks?.n ?? 0) > 0 || Number(decks?.n ?? 0) > 0;
  });
  if (hasData) {
    writeFlag();
    return false;
  }

  try {
    await seed(db);
    writeFlag();
    console.info(
      '[ListDungeon] 已写入开发用 Mock 数据；如需重置，删除 localStorage 的 listdungeon.h5.sqlite 与 listdungeon.mockSeed.v1',
    );
    return true;
  } catch (error) {
    console.warn('[ListDungeon] Mock 数据写入失败', error);
    return false;
  }
}

function readFlag(): boolean {
  try {
    return Boolean(globalThis.localStorage?.getItem(SEED_FLAG));
  } catch {
    return false;
  }
}

function writeFlag(): void {
  try {
    globalThis.localStorage?.setItem(SEED_FLAG, '1');
  } catch {
    // 忽略：H5 隐私模式下可能不可写
  }
}

function dateString(offsetDays: number): string {
  const today = localDate(Date.now(), getTimeZone());
  return shiftLocalDate(today, offsetDays);
}

function dayStart(date: string): number {
  return localDateToEpoch(date, 0, 0);
}

/** 过去几天的某个时刻，今天则不超过当前时间。 */
function timestampOn(date: string, hour: number, minute = 0): number {
  return Math.min(localDateToEpoch(date, hour, minute), Date.now() - 1000);
}

async function addTask(
  db: AppDatabase,
  date: string,
  at: number,
  input: SeedTaskInput,
): Promise<TaskRow> {
  const row = await createTask(db, makeCommandContext(at), {
    title: input.title,
    note: input.note ?? null,
    difficulty: input.difficulty ?? 'normal',
    tags: input.tags ?? [],
    quadrant: input.quadrant ?? null,
    startAt: dayStart(date),
    repeatRule: input.repeatRule,
    steps: input.steps,
  });
  return row;
}

async function finishTask(
  db: AppDatabase,
  task: TaskRow,
  date: string,
  hour: number,
  minute = 0,
): Promise<void> {
  await completeTask(db, makeCommandContext(timestampOn(date, hour, minute)), {
    taskId: task.id,
  });
}

async function seed(db: AppDatabase) {
  const now = Date.now();

  // ---------- 待完成 / 未来 ----------
  await addTask(db, dateString(0), now, {
    title: '写周报：整理本周产出与下周计划',
    note: '先列结果，再补过程，控制在一页以内。',
    difficulty: 'hard',
    tags: ['工作', '周报'],
    quadrant: 'q1',
    steps: [
      { title: '整理本周完成项', done: true },
      { title: '补充关键数据截图' },
      { title: '写下周三个重点' },
    ],
  });
  await addTask(db, dateString(0), now, {
    title: '背 30 个英语单词',
    difficulty: 'normal',
    tags: ['学习', '英语'],
    quadrant: 'q2',
  });
  await addTask(db, dateString(0), now, {
    title: '读《深度工作》30 页',
    difficulty: 'easy',
    tags: ['阅读'],
    quadrant: 'q2',
  });
  await addTask(db, dateString(0), now, {
    title: '给猫铲屎 + 换猫砂',
    difficulty: 'easy',
    tags: ['生活'],
    quadrant: 'q3',
  });
  await addTask(db, dateString(0), now, {
    title: '晨间拉伸 10 分钟',
    difficulty: 'easy',
    tags: ['健康'],
    quadrant: 'q2',
    repeatRule: 'daily',
  });
  await addTask(db, dateString(0), now, {
    title: '整理收件箱和桌面',
    difficulty: 'easy',
    tags: ['整理'],
    quadrant: 'q3',
    repeatRule: 'weekly',
  });

  // 昨天到期但还没做
  await addTask(db, dateString(-1), now - 60000, {
    title: '回复客户关于交付时间的邮件',
    note: '对方在等排期，先给一个明确的时间点。',
    difficulty: 'normal',
    tags: ['工作', '沟通'],
    quadrant: 'q1',
  });

  // 未来区
  await addTask(db, dateString(1), now, {
    title: '预约牙医复诊',
    difficulty: 'normal',
    tags: ['健康'],
  });
  await addTask(db, dateString(5), now, {
    title: '准备下月读书会分享稿',
    note: '主题：如何把读书笔记变成可复用的知识。',
    difficulty: 'hard',
    tags: ['阅读', '分享'],
    quadrant: 'q2',
  });

  // ---------- 最近几天的完成记录（形成连续天数与经验） ----------
  const pastDone: Array<{
    offset: number;
    hour: number;
    title: string;
    difficulty: Difficulty;
    tags: string[];
    quadrant?: Quadrant;
  }> = [
    {
      offset: 0,
      hour: 9,
      title: '整理会议纪要并发给项目组',
      difficulty: 'hard',
      tags: ['工作'],
      quadrant: 'q1',
    },
    {
      offset: 0,
      hour: 18,
      title: '跑步 3 公里',
      difficulty: 'easy',
      tags: ['健康'],
      quadrant: 'q2',
    },
    {
      offset: -1,
      hour: 11,
      title: '修复登录页样式错位',
      difficulty: 'normal',
      tags: ['工作'],
      quadrant: 'q1',
    },
    {
      offset: -1,
      hour: 20,
      title: '练习英语听力 20 分钟',
      difficulty: 'normal',
      tags: ['学习', '英语'],
      quadrant: 'q2',
    },
    {
      offset: -2,
      hour: 22,
      title: '读完《纳瓦尔宝典》一章',
      difficulty: 'easy',
      tags: ['阅读'],
      quadrant: 'q2',
    },
    {
      offset: -2,
      hour: 19,
      title: '清理下载目录 1GB',
      difficulty: 'easy',
      tags: ['生活'],
      quadrant: 'q3',
    },
    {
      offset: -3,
      hour: 15,
      title: '完成数据库索引优化',
      difficulty: 'hard',
      tags: ['工作'],
      quadrant: 'q1',
    },
    {
      offset: -4,
      hour: 8,
      title: '给绿植浇水',
      difficulty: 'easy',
      tags: ['生活'],
      quadrant: 'q3',
    },
    {
      offset: -5,
      hour: 21,
      title: '整理本周面试题笔记',
      difficulty: 'normal',
      tags: ['学习'],
      quadrant: 'q2',
    },
  ];

  for (const item of pastDone) {
    const date = dateString(item.offset);
    const task = await addTask(db, date, timestampOn(date, item.hour), {
      title: item.title,
      difficulty: item.difficulty,
      tags: item.tags,
      quadrant: item.quadrant,
    });
    await finishTask(db, task, date, item.hour);
  }

  // ---------- 技能 / 闪卡 ----------
  const english = await createDeck(db, makeCommandContext(now), {
    name: '英语高频词',
  });
  const englishCards = [
    {
      front: 'abandon',
      back: 'v. 放弃；抛弃\n例句：He abandoned the plan at the last minute.',
    },
    {
      front: 'inevitable',
      back: 'adj. 不可避免的\n例句：Change is inevitable, so plan for it.',
    },
    {
      front: 'resilient',
      back: 'adj. 有韧性的；能快速恢复的\n例句：She stayed resilient after the setback.',
    },
    {
      front: 'ambiguous',
      back: 'adj. 模棱两可的\n例句：The instructions were too ambiguous to follow.',
    },
    {
      front: 'meticulous',
      back: 'adj. 一丝不苟的\n例句：He kept meticulous records of every experiment.',
    },
    {
      front: 'procrastinate',
      back: 'v. 拖延\n例句：Stop procrastinating and start with the smallest step.',
    },
  ];

  const englishIds: string[] = [];
  for (const card of englishCards) {
    const row = await createCard(db, makeCommandContext(now), {
      deckId: english.id,
      front: card.front,
      back: card.back,
    });
    englishIds.push(row.id);
    await setCardStudyPool(db, makeCommandContext(now), row.id, true);
  }

  const frontend = await createDeck(db, makeCommandContext(now), {
    name: '前端面试八股',
  });
  const network = await createDeck(db, makeCommandContext(now), {
    name: '浏览器与网络',
    parentId: frontend.id,
  });

  const frontendCards: Array<{
    front: string;
    back: string;
    chapterId?: string;
  }> = [
    {
      front: '什么是闭包？',
      back: '函数与其词法环境的组合。内部函数可以访问外部函数作用域中的变量，即使外部函数已经执行完毕。常用于封装私有变量、函数工厂和回调。',
    },
    {
      front: 'HTTP 缓存有哪些关键字段？',
      back: '强缓存：Cache-Control: max-age、Expires。\n协商缓存：ETag / If-None-Match、Last-Modified / If-Modified-Since。',
      chapterId: network.id,
    },
    {
      front: '事件循环里宏任务和微任务的区别？',
      back: '宏任务包括 setTimeout、setInterval、I/O 和 UI 渲染；微任务包括 Promise.then、queueMicrotask、MutationObserver。每轮宏任务结束后会清空微任务队列，再进入下一轮。',
      chapterId: network.id,
    },
    {
      front: 'React 中 useMemo 和 useCallback 的区别？',
      back: 'useMemo 缓存计算结果，useCallback 缓存函数引用；两者都用于避免不必要的重复计算或子组件重渲染。',
    },
    {
      front: '说明一下防抖和节流',
      back: '防抖：事件停止触发后延迟执行；节流：固定时间窗口内最多执行一次。搜索输入常用防抖，滚动监听常用节流。',
    },
    {
      front: '从输入 URL 到页面展示发生了什么？',
      back: 'URL 解析 → DNS 查询 → TCP/TLS 握手 → 发送 HTTP 请求 → 服务端响应 → 浏览器解析 HTML/CSS 构建 DOM 与 CSSOM → 布局、绘制、合成。',
      chapterId: network.id,
    },
    {
      front: '什么是跨域？怎么解决？',
      back: '浏览器的同源策略会阻止协议、域名或端口不同的请求读取响应。常用方案：CORS、反向代理、开发环境 devServer proxy；JSONP 只适用于 GET。',
      chapterId: network.id,
    },
  ];

  for (const card of frontendCards) {
    const row = await createCard(db, makeCommandContext(now), {
      deckId: frontend.id,
      chapterId: card.chapterId ?? null,
      front: card.front,
      back: card.back,
    });
    await setCardStudyPool(db, makeCommandContext(now), row.id, true);
  }

  const product = await createDeck(db, makeCommandContext(now), {
    name: '产品思维闪卡',
  });
  const productCards = [
    {
      front: 'MVP 的核心目的是什么？',
      back: '用最小成本验证最关键的风险假设，而不是做一个功能更少的正式版本。',
    },
    {
      front: '如何判断一个需求值不值得做？',
      back: '看用户价值、业务价值、实现成本和风险；优先做高频、刚需、可验证的场景。',
    },
    {
      front: '什么是好的用户故事？',
      back: '角色明确、目标清晰、价值可验证，例如「作为新用户，我希望用微信登录，以便跳过繁琐的注册流程」。',
    },
  ];
  for (const card of productCards) {
    const row = await createCard(db, makeCommandContext(now), {
      deckId: product.id,
      front: card.front,
      back: card.back,
    });
    await setCardStudyPool(db, makeCommandContext(now), row.id, true);
  }

  // ---------- 历史复习记录（让成长页与复习队列有内容） ----------
  const reviews: Array<{
    index: number;
    offset: number;
    hour: number;
    rating: 'again' | 'hard' | 'good';
  }> = [
    { index: 0, offset: -6, hour: 21, rating: 'good' },
    { index: 1, offset: -6, hour: 21, rating: 'good' },
    { index: 1, offset: -3, hour: 20, rating: 'good' },
    { index: 2, offset: -3, hour: 20, rating: 'again' },
    { index: 3, offset: -2, hour: 20, rating: 'hard' },
  ];
  for (const review of reviews) {
    const cardId = englishIds[review.index];
    if (!cardId) continue;
    const date = dateString(review.offset);
    await recordReview(db, makeCommandContext(timestampOn(date, review.hour)), {
      cardId,
      rating: review.rating,
    });
  }

  // ---------- 专注记录 ----------
  const focusSessions = [
    {
      offset: -2,
      hour: 20,
      minutes: 25,
      title: '读到第三章，整理关键概念',
      tags: ['阅读'],
    },
    {
      offset: -1,
      hour: 9,
      minutes: 45,
      title: '梳理本周工作优先级',
      tags: ['工作'],
    },
    {
      offset: 0,
      hour: 10,
      minutes: 25,
      title: '写周报初稿',
      tags: ['工作'],
    },
  ];
  for (const session of focusSessions) {
    const date = dateString(session.offset);
    const startedAt = localDateToEpoch(date, session.hour, 0);
    const duration = session.minutes * MINUTE;
    await recordFocusSession(
      db,
      makeCommandContext(timestampOn(date, session.hour) + duration),
      {
        taskId: null,
        taskTitle: session.title,
        tags: session.tags,
        mode: 'countdown',
        plannedMs: duration,
        startedAt,
        endedAt: startedAt + duration,
        segments: [{ start: 0, end: duration }],
        suggestedBreakMs: 5 * MINUTE,
      },
    );
  }
}
