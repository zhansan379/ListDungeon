import type { CardRow, MemoryStateRow } from '../rows';
import type { RawSql } from '../driver';
import type { AppDatabase } from '../sqlite/appDatabase';
import { getMetaNumber } from '../commands/common';

export interface ReviewQueueItem {
  card: CardRow;
  state: MemoryStateRow;
  isNew: boolean;
  /** 当前 schedule 是否已经发过 XP（10 分钟重试等） */
  rewarded: boolean;
}

export interface NewCardCandidate extends ReviewQueueItem {
  deckName: string;
  chapterName: string | null;
}

export interface ReviewQueueOptions {
  now: number;
  /** 本地日期 YYYY-MM-DD，用于统计今日新学与复习 */
  today: string;
  deckId?: string;
}

export interface ReviewBudget {
  /** 每日新增上限：每天最多把多少张卡加入学习卡池 */
  newLimit: number;
  /** 今日已加入学习卡池的卡数 */
  newAdded: number;
  /** 今日已首学的卡数，用于判断新学是否占用复习额度 */
  newLearned: number;
  /** 每日复习上限 */
  reviewLimit: number;
  /** 今日已复习的到期卡数（按卡去重，不含今天首次学习的卡） */
  reviewed: number;
  /** 新学是否计入每日复习上限 */
  newCountsInReview: boolean;
  /** 今日还能加入几张新卡 */
  remainingNew: number;
  /** 今日还能复习几张到期卡 */
  remainingReviews: number;
  /** 学习卡池里已到期的卡数，不受上限截断 */
  dueCount: number;
  /** 学习卡池里还没学过的卡数，队列补位用 */
  newPoolCount: number;
}

/**
 * 今日额度：
 * - 新增按「今天加入学习卡池的卡」统计，加入即占额度，移出学习会释放；
 * - 复习按「今天复习过的到期卡」去重统计，首次学习的卡不算复习；
 * - 开启「新学受复习上限影响」时，今天首学的新卡也消耗复习额度。
 */
async function computeBudget(
  tx: RawSql,
  options: ReviewQueueOptions,
): Promise<ReviewBudget> {
  const newLimit = await getMetaNumber(tx, 'new_card_daily_limit', 10);
  const reviewLimit = await getMetaNumber(tx, 'review_daily_limit', 100);
  const newCountsInReview =
    (await getMetaNumber(tx, 'new_card_counts_in_review_limit', 1)) !== 0;

  const added = await tx.get<{ n: number }>(
    `SELECT COUNT(*) AS n
     FROM memory_state m
     JOIN card c ON c.id = m.card_id
     WHERE c.deleted_at IS NULL
       AND m.in_study_pool = 1
       AND m.study_added_local_date = ?`,
    [options.today],
  );

  const learned = await tx.get<{ n: number }>(
    `SELECT COUNT(*) AS n
     FROM memory_state m
     JOIN card c ON c.id = m.card_id
     WHERE c.deleted_at IS NULL AND m.first_review_local_date = ?`,
    [options.today],
  );

  const reviewed = await tx.get<{ n: number }>(
    `SELECT COUNT(DISTINCT r.card_id) AS n
     FROM review r
     JOIN memory_state m ON m.card_id = r.card_id
     JOIN card c ON c.id = r.card_id AND c.deleted_at IS NULL
     WHERE r.local_date = ?
       AND (m.first_review_local_date IS NULL OR m.first_review_local_date <> ?)`,
    [options.today, options.today],
  );

  const deckClause = options.deckId ? 'AND c.deck_id = ?' : '';
  const deckParams = options.deckId ? [options.deckId] : [];
  const due = await tx.get<{ n: number }>(
    `SELECT COUNT(*) AS n
     FROM memory_state m
     JOIN card c ON c.id = m.card_id
     WHERE c.deleted_at IS NULL
       AND m.in_study_pool = 1
       AND m.due_at IS NOT NULL
       AND m.due_at <= ?
       ${deckClause}`,
    [options.now, ...deckParams],
  );

  const poolNew = await tx.get<{ n: number }>(
    `SELECT COUNT(*) AS n
     FROM memory_state m
     JOIN card c ON c.id = m.card_id
     WHERE c.deleted_at IS NULL
       AND m.in_study_pool = 1
       AND m.review_count = 0
       AND m.due_at IS NULL
       ${deckClause}`,
    deckParams,
  );

  const newAdded = Number(added?.n ?? 0);
  const newLearned = Number(learned?.n ?? 0);
  const reviewedToday = Number(reviewed?.n ?? 0);
  const reviewUsed = reviewedToday + (newCountsInReview ? newLearned : 0);

  return {
    newLimit,
    newAdded,
    newLearned,
    reviewLimit,
    reviewed: reviewedToday,
    newCountsInReview,
    remainingNew: Math.max(0, newLimit - newAdded),
    remainingReviews: Math.max(0, reviewLimit - reviewUsed),
    dueCount: Number(due?.n ?? 0),
    newPoolCount: Number(poolNew?.n ?? 0),
  };
}

export async function getReviewBudget(
  db: AppDatabase,
  options: ReviewQueueOptions,
): Promise<ReviewBudget> {
  return db.read((tx) => computeBudget(tx, options));
}

/**
 * 到期卡优先，剩余额度补入已加入学习卡池的未学卡。
 * 未学卡由用户在技能系的选卡页手动加入，手动加入受每日新增上限约束；
 * 每天从池子里最多放「每日新增上限」张新卡出来学，前一天没学完的顺延，
 * 不会因为积压而在第二天翻倍；开启开关时还要再受复习额度约束。
 */
export async function getReviewQueue(
  db: AppDatabase,
  options: ReviewQueueOptions,
): Promise<ReviewQueueItem[]> {
  return db.read(async (tx) => {
    const budget = await computeBudget(tx, options);
    const dueTake = Math.min(budget.dueCount, budget.remainingReviews);
    /** 今天还能学几张新卡：每天最多新增上限张，学过的算已用，积压不叠加 */
    const newLearningRoom = Math.max(0, budget.newLimit - budget.newLearned);
    const deckClause = options.deckId ? 'AND c.deck_id = ?' : '';
    const deckParams = options.deckId ? [options.deckId] : [];

    if (dueTake <= 0 && (budget.newPoolCount <= 0 || newLearningRoom <= 0)) {
      return [];
    }

    const due =
      dueTake > 0
        ? await tx.all<{ card_id: string }>(
            `SELECT m.card_id
             FROM memory_state m
             JOIN card c ON c.id = m.card_id
             WHERE c.deleted_at IS NULL
               AND m.in_study_pool = 1
               AND m.due_at IS NOT NULL
               AND m.due_at <= ?
               ${deckClause}
             ORDER BY m.due_at ASC
             LIMIT ?`,
            [options.now, ...deckParams, dueTake],
          )
        : [];

    const dueIds = due.map((row) => row.card_id);
    const reviewLeft = Math.max(0, budget.remainingReviews - dueIds.length);
    const newTake = budget.newCountsInReview
      ? Math.min(budget.newPoolCount, newLearningRoom, reviewLeft)
      : Math.min(budget.newPoolCount, newLearningRoom);

    const fresh =
      newTake > 0
        ? await tx.all<{ card_id: string }>(
            `SELECT m.card_id
             FROM memory_state m
             JOIN card c ON c.id = m.card_id
             WHERE c.deleted_at IS NULL
               AND m.in_study_pool = 1
               AND m.review_count = 0
               AND m.due_at IS NULL
               ${deckClause}
             ORDER BY c.created_at ASC, c.sort_order ASC, c.rowid ASC
             LIMIT ?`,
            [...deckParams, newTake],
          )
        : [];

    const newIds = fresh.map((row) => row.card_id);
    if (dueIds.length === 0 && newIds.length === 0) return [];

    const dueItems = dueIds.length > 0 ? await loadItems(tx, dueIds) : [];
    const newItems = newIds.length > 0 ? await loadItems(tx, newIds) : [];

    return [
      ...dueItems.map((item) => ({ ...item, isNew: false })),
      ...newItems.map((item) => ({ ...item, isNew: true })),
    ];
  });
}

/**
 * 选卡面板候选：未学、未到期的卡片。
 * 全局选卡时按技能系/章节分组，单技能系选卡时只返回该技能系。
 * 不限制 in_study_pool：选卡面板本身就是把新卡加入本轮学习的入口。
 */
export async function listNewCardCandidates(
  db: AppDatabase,
  options: { deckId?: string; limit?: number } = {},
): Promise<NewCardCandidate[]> {
  return db.read(async (tx) => {
    const limit = Math.max(1, Math.min(options.limit ?? 200, 500));
    const deckClause = options.deckId ? 'AND c.deck_id = ?' : '';
    const params = options.deckId ? [options.deckId, limit] : [limit];
    const rows = await tx.all<
      CardRow & { deck_name: string; chapter_name: string | null }
    >(
      `SELECT c.*, d.name AS deck_name, ch.name AS chapter_name
       FROM card c
       JOIN memory_state m ON m.card_id = c.id
       JOIN deck d ON d.id = c.deck_id AND d.deleted_at IS NULL
       LEFT JOIN deck ch ON ch.id = c.chapter_id AND ch.deleted_at IS NULL
       WHERE c.deleted_at IS NULL
         AND m.review_count = 0
         AND m.due_at IS NULL
         ${deckClause}
       ORDER BY c.created_at ASC, c.rowid ASC
       LIMIT ?`,
      params,
    );

    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const placeholders = ids.map(() => '?').join(',');
    const states = await tx.all<MemoryStateRow>(
      `SELECT * FROM memory_state WHERE card_id IN (${placeholders})`,
      ids,
    );
    const stateById = new Map(states.map((state) => [state.card_id, state]));

    return rows.flatMap((row) => {
      const state = stateById.get(row.id);
      if (!state) return [];
      return [
        {
          card: row,
          state,
          isNew: true,
          rewarded: false,
          deckName: row.deck_name,
          chapterName: row.chapter_name,
        },
      ];
    });
  });
}

/** 选卡后把指定卡片加入当前队列。 */
export async function getNewCardsByIds(
  db: AppDatabase,
  ids: readonly string[],
): Promise<ReviewQueueItem[]> {
  if (ids.length === 0) return [];
  return db.read(async (tx) => {
    const placeholders = ids.map(() => '?').join(',');
    const items = await loadItems(tx, ids, placeholders);
    return items.map((item) => ({ ...item, isNew: true }));
  });
}

async function loadItems(
  tx: RawSql,
  ids: readonly string[],
  placeholders = ids.map(() => '?').join(','),
): Promise<Array<{ card: CardRow; state: MemoryStateRow; rewarded: boolean }>> {
  const states = await tx.all<MemoryStateRow>(
    `SELECT * FROM memory_state WHERE card_id IN (${placeholders})`,
    ids,
  );
  const cards = await tx.all<CardRow>(
    `SELECT * FROM card WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
    ids,
  );
  const stateById = new Map(states.map((state) => [state.card_id, state]));
  const cardById = new Map(cards.map((card) => [card.id, card]));

  const rewardKeys = states
    .filter((state) => state.schedule_id)
    .map((state) => `review:${state.card_id}:${state.schedule_id}`);
  const rewarded = new Set<string>();
  if (rewardKeys.length > 0) {
    const rewardPlaceholders = rewardKeys.map(() => '?').join(',');
    const rewardRows = await tx.all<{ dedupe_key: string }>(
      `SELECT e.dedupe_key FROM action_event e
       WHERE e.xp > 0
         AND e.dedupe_key IN (${rewardPlaceholders})
         AND NOT EXISTS (
           SELECT 1 FROM action_event r WHERE r.reverses_event_id = e.event_id
         )`,
      rewardKeys,
    );
    for (const row of rewardRows) rewarded.add(row.dedupe_key);
  }

  return ids.flatMap((id) => {
    const state = stateById.get(id);
    const card = cardById.get(id);
    if (!state || !card) return [];
    const rewardKey = state.schedule_id
      ? `review:${state.card_id}:${state.schedule_id}`
      : '';
    return [
      {
        card,
        state,
        rewarded: rewardKey !== '' && rewarded.has(rewardKey),
      },
    ];
  });
}
