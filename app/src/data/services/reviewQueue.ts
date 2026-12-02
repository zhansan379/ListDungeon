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
  limit?: number;
  deckId?: string;
}

export async function getReviewRoundLimit(db: AppDatabase): Promise<number> {
  return db.read((tx) => getMetaNumber(tx, 'review_round_limit', 30));
}

export interface RoundLoad {
  /** 已到期 + 已入池未学，未按单轮上限截断 */
  pending: number;
  /** 单轮上限 */
  limit: number;
}

/** 设置页展示用：下一轮会排多少张（未截断），与 getReviewQueue 的取卡条件一致。 */
export async function getRoundLoad(
  db: AppDatabase,
  now: number,
  deckId?: string,
): Promise<RoundLoad> {
  return db.read(async (tx) => {
    const limit = await getMetaNumber(tx, 'review_round_limit', 30);
    const deckClause = deckId ? 'AND c.deck_id = ?' : '';
    const params = deckId ? [now, deckId] : [now];
    const row = await tx.get<{ n: number }>(
      `SELECT COUNT(*) AS n
       FROM memory_state m
       JOIN card c ON c.id = m.card_id
       WHERE c.deleted_at IS NULL
         AND m.in_study_pool = 1
         AND (
           (m.due_at IS NOT NULL AND m.due_at <= ?)
           OR (m.review_count = 0 AND m.due_at IS NULL)
         )
         ${deckClause}`,
      params,
    );
    return { pending: Number(row?.n ?? 0), limit };
  });
}

/**
 * 到期卡优先，剩余名额补入已加入学习卡池的未学卡。
 * 未学卡由用户在技能系的选卡页手动加入，不再自动补充。
 */
export async function getReviewQueue(
  db: AppDatabase,
  options: ReviewQueueOptions,
): Promise<ReviewQueueItem[]> {
  return db.read(async (tx) => {
    const roundLimit =
      options.limit ?? (await getMetaNumber(tx, 'review_round_limit', 30));
    const deckClause = options.deckId ? 'AND c.deck_id = ?' : '';
    const deckParams = options.deckId ? [options.deckId] : [];

    const due = await tx.all<{ card_id: string }>(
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
      [options.now, ...deckParams, roundLimit],
    );

    const dueIds = due.map((row) => row.card_id);
    const remaining = Math.max(0, roundLimit - dueIds.length);

    let newIds: string[] = [];
    if (remaining > 0) {
      const fresh = await tx.all<{ card_id: string }>(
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
        [...deckParams, remaining],
      );
      newIds = fresh.map((row) => row.card_id);
    }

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
