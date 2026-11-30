import type { CardRow, MemoryStateRow } from '../rows';
import type { AppDatabase } from '../sqlite/appDatabase';
import { getMetaNumber } from '../commands/common';

export interface ReviewQueueItem {
  card: CardRow;
  state: MemoryStateRow;
  isNew: boolean;
  /** 当前 schedule 是否已经发过 XP（10 分钟重试等） */
  rewarded: boolean;
}

export interface ReviewQueueOptions {
  now: number;
  today: string;
  limit?: number;
  deckId?: string;
}

/**
 * 今日复习队列：到期卡优先，新卡按每日上限补充。
 * - 单轮上限默认 20（meta.review_round_limit）
 * - 每日新卡上限默认 10（meta.new_card_daily_limit）
 * - 新卡额度按全局统计，不受当前牌组筛选影响
 */
export async function getReviewQueue(
  db: AppDatabase,
  options: ReviewQueueOptions,
): Promise<ReviewQueueItem[]> {
  return db.read(async (tx) => {
    const roundLimit =
      options.limit ?? (await getMetaNumber(tx, 'review_round_limit', 20));
    const dailyNewLimit = await getMetaNumber(tx, 'new_card_daily_limit', 10);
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

    const newReviewedToday = await tx.get<{ n: number }>(
      `SELECT COUNT(*) AS n
       FROM memory_state
       WHERE first_review_local_date = ?`,
      [options.today],
    );

    const remainingRound = Math.max(0, roundLimit - due.length);
    const remainingNew = Math.max(
      0,
      dailyNewLimit - Number(newReviewedToday?.n ?? 0),
    );
    const newLimit = Math.min(remainingRound, remainingNew);

    const fresh =
      newLimit > 0
        ? await tx.all<{ card_id: string }>(
            `SELECT m.card_id
             FROM memory_state m
             JOIN card c ON c.id = m.card_id
             WHERE c.deleted_at IS NULL
               AND m.in_study_pool = 1
               AND m.review_count = 0
               AND m.due_at IS NULL
               ${deckClause}
             ORDER BY c.created_at ASC, c.rowid ASC
             LIMIT ?`,
            [...deckParams, newLimit],
          )
        : [];

    const ids = [...due, ...fresh].map((row) => row.card_id);
    if (ids.length === 0) return [];

    const placeholders = ids.map(() => '?').join(',');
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
      const placeholdersForRewards = rewardKeys.map(() => '?').join(',');
      const rewardRows = await tx.all<{ dedupe_key: string }>(
        `SELECT e.dedupe_key FROM action_event e
         WHERE e.xp > 0
           AND e.dedupe_key IN (${placeholdersForRewards})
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
          isNew: state.review_count === 0,
          rewarded: rewardKey !== '' && rewarded.has(rewardKey),
        },
      ];
    });
  });
}
