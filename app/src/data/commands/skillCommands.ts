import { levelFromTotalXP } from '../../domain/level';
import { mvpScheduler } from '../../domain/scheduler';
import { DAY_MS, localDate } from '../../domain/time';
import type { LevelInfo, MemorySnapshot, Rating } from '../../domain/types';
import { xpForReview } from '../../domain/xp';
import type {
  ActionEventRow,
  CardRow,
  DeckRow,
  MemoryStateRow,
  ReviewRow,
} from '../rows';
import type { AppDatabase } from '../sqlite/appDatabase';
import {
  enqueue,
  insertEvent,
  nextSeq,
  totalXP,
  type CommandContext,
} from './common';
import { rebuildDailyStats } from '../services/statsService';

const RATINGS: readonly Rating[] = ['again', 'hard', 'good'];

function asRating(value: string): Rating {
  if ((RATINGS as readonly string[]).includes(value)) return value as Rating;
  throw new Error(`INVALID_RATING:${value}`);
}

export interface CreateDeckInput {
  name: string;
  parentId?: string | null;
  newCardDailyLimit?: number;
}

export async function createDeck(
  db: AppDatabase,
  ctx: CommandContext,
  input: CreateDeckInput,
): Promise<DeckRow> {
  const name = input.name.trim();
  if (!name) throw new Error('DECK_NAME_REQUIRED');

  const row: DeckRow = {
    id: ctx.newId(ctx.now),
    name,
    parent_id: input.parentId ?? null,
    new_card_daily_limit: input.newCardDailyLimit ?? 10,
    sort_order: 0,
    created_at: ctx.now,
    updated_at: ctx.now,
    updated_by: ctx.deviceId,
    deleted_at: null,
    rev: 1,
  };

  await db.write(async (tx) => {
    const parentId = input.parentId ?? null;
    if (parentId) {
      const parent = await tx.get<DeckRow>(
        'SELECT * FROM deck WHERE id = ? AND deleted_at IS NULL',
        [parentId],
      );
      if (!parent) throw new Error('PARENT_DECK_NOT_FOUND');
    }

    const order = await tx.get<{ n: number }>(
      `SELECT COALESCE(MAX(sort_order), -1) + 1 AS n
       FROM deck
       WHERE deleted_at IS NULL
         AND ((parent_id IS NULL AND ? IS NULL) OR parent_id = ?)`,
      [parentId, parentId],
    );
    row.sort_order = Number(order?.n ?? 0);

    await tx.exec(
      `INSERT INTO deck (
         id, name, parent_id, new_card_daily_limit, sort_order,
         created_at, updated_at, updated_by, deleted_at, rev
       ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id,
        row.name,
        row.parent_id,
        row.new_card_daily_limit,
        row.sort_order,
        row.created_at,
        row.updated_at,
        row.updated_by,
        row.deleted_at,
        row.rev,
      ],
    );
    await enqueue(tx, 'entity', `deck:${row.id}`, ctx.now);
  });

  return row;
}

export interface UpdateDeckInput {
  deckId: string;
  name: string;
}

export async function updateDeck(
  db: AppDatabase,
  ctx: CommandContext,
  input: UpdateDeckInput,
): Promise<DeckRow> {
  const name = input.name.trim();
  if (!name) throw new Error('DECK_NAME_REQUIRED');

  return db.write(async (tx) => {
    const deck = await tx.get<DeckRow>(
      'SELECT * FROM deck WHERE id = ? AND deleted_at IS NULL',
      [input.deckId],
    );
    if (!deck) throw new Error('DECK_NOT_FOUND');

    await tx.exec(
      `UPDATE deck
       SET name = ?, updated_at = ?, updated_by = ?, rev = rev + 1
       WHERE id = ?`,
      [name, ctx.now, ctx.deviceId, deck.id],
    );
    await enqueue(tx, 'entity', `deck:${deck.id}`, ctx.now);

    return {
      ...deck,
      name,
      updated_at: ctx.now,
      updated_by: ctx.deviceId,
      rev: deck.rev + 1,
    };
  });
}

/** 删除牌组时一并 tombstone 其下卡片，复习历史与经验保留。返回删除的卡片数。 */
export async function deleteDeck(
  db: AppDatabase,
  ctx: CommandContext,
  deckId: string,
): Promise<number> {
  return db.write(async (tx) => {
    const deck = await tx.get<DeckRow>(
      'SELECT * FROM deck WHERE id = ? AND deleted_at IS NULL',
      [deckId],
    );
    if (!deck) return 0;

    const cards = await tx.all<{ id: string }>(
      'SELECT id FROM card WHERE deck_id = ? AND deleted_at IS NULL',
      [deckId],
    );

    await tx.exec(
      `UPDATE deck
       SET deleted_at = ?, updated_at = ?, updated_by = ?, rev = rev + 1
       WHERE id = ?`,
      [ctx.now, ctx.now, ctx.deviceId, deckId],
    );
    await enqueue(tx, 'entity', `deck:${deckId}`, ctx.now);

    for (const card of cards) {
      await tx.exec(
        `UPDATE card
         SET deleted_at = ?, updated_at = ?, updated_by = ?, rev = rev + 1
         WHERE id = ?`,
        [ctx.now, ctx.now, ctx.deviceId, card.id],
      );
      await enqueue(tx, 'entity', `card:${card.id}`, ctx.now);
    }

    const chapters = await tx.all<{ id: string }>(
      'SELECT id FROM deck WHERE parent_id = ? AND deleted_at IS NULL',
      [deckId],
    );
    for (const chapter of chapters) {
      await tx.exec(
        `UPDATE deck
         SET deleted_at = ?, updated_at = ?, updated_by = ?, rev = rev + 1
         WHERE id = ?`,
        [ctx.now, ctx.now, ctx.deviceId, chapter.id],
      );
      await enqueue(tx, 'entity', `deck:${chapter.id}`, ctx.now);
    }

    return cards.length;
  });
}

/** 删除技能分支，卡片回到未分组，历史与经验保留。返回取消分组的卡片数。 */
export async function deleteChapter(
  db: AppDatabase,
  ctx: CommandContext,
  chapterId: string,
): Promise<number> {
  return db.write(async (tx) => {
    const chapter = await tx.get<DeckRow>(
      `SELECT * FROM deck
       WHERE id = ? AND parent_id IS NOT NULL AND deleted_at IS NULL`,
      [chapterId],
    );
    if (!chapter) return 0;

    const cards = await tx.all<{ id: string }>(
      'SELECT id FROM card WHERE chapter_id = ? AND deleted_at IS NULL',
      [chapterId],
    );

    await tx.exec(
      `UPDATE deck
       SET deleted_at = ?, updated_at = ?, updated_by = ?, rev = rev + 1
       WHERE id = ?`,
      [ctx.now, ctx.now, ctx.deviceId, chapterId],
    );
    await enqueue(tx, 'entity', `deck:${chapterId}`, ctx.now);

    for (const card of cards) {
      await tx.exec(
        `UPDATE card
         SET chapter_id = NULL, updated_at = ?, updated_by = ?, rev = rev + 1
         WHERE id = ?`,
        [ctx.now, ctx.deviceId, card.id],
      );
      await enqueue(tx, 'entity', `card:${card.id}`, ctx.now);
    }

    return cards.length;
  });
}

export interface MoveCardToChapterInput {
  cardId: string;
  chapterId: string | null;
}

/** 把卡片移动到指定分支或未分组，并追加到目标列表末尾。 */
export async function moveCardToChapter(
  db: AppDatabase,
  ctx: CommandContext,
  input: MoveCardToChapterInput,
): Promise<void> {
  await db.write(async (tx) => {
    const card = await tx.get<CardRow>(
      'SELECT * FROM card WHERE id = ? AND deleted_at IS NULL',
      [input.cardId],
    );
    if (!card) throw new Error('CARD_NOT_FOUND');

    if (input.chapterId) {
      const chapter = await tx.get<DeckRow>(
        `SELECT * FROM deck
         WHERE id = ? AND parent_id = ? AND deleted_at IS NULL`,
        [input.chapterId, card.deck_id],
      );
      if (!chapter) throw new Error('CHAPTER_NOT_FOUND');
    }

    const order = await tx.get<{ n: number }>(
      `SELECT COALESCE(MAX(sort_order), -1) + 1 AS n
       FROM card
       WHERE deck_id = ? AND deleted_at IS NULL
         AND ((chapter_id IS NULL AND ? IS NULL) OR chapter_id = ?)`,
      [card.deck_id, input.chapterId, input.chapterId],
    );

    await tx.exec(
      `UPDATE card
       SET chapter_id = ?, sort_order = ?, updated_at = ?, updated_by = ?, rev = rev + 1
       WHERE id = ?`,
      [
        input.chapterId,
        Number(order?.n ?? 0),
        ctx.now,
        ctx.deviceId,
        card.id,
      ],
    );
    await enqueue(tx, 'entity', `card:${card.id}`, ctx.now);
  });
}

export type MoveDirection = 'up' | 'down';

/** 在同一分支/未分组内上移或下移卡片。 */
export async function moveCard(
  db: AppDatabase,
  ctx: CommandContext,
  input: { cardId: string; direction: MoveDirection },
): Promise<boolean> {
  return db.write(async (tx) => {
    const card = await tx.get<CardRow>(
      'SELECT * FROM card WHERE id = ? AND deleted_at IS NULL',
      [input.cardId],
    );
    if (!card) return false;

    const siblings = await tx.all<{ id: string; sort_order: number }>(
      `SELECT id, sort_order FROM card
       WHERE deck_id = ? AND deleted_at IS NULL
         AND ((chapter_id IS NULL AND ? IS NULL) OR chapter_id = ?)
       ORDER BY sort_order ASC, created_at ASC, rowid ASC`,
      [card.deck_id, card.chapter_id, card.chapter_id],
    );

    const index = siblings.findIndex((item) => item.id === card.id);
    const target = input.direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= siblings.length) return false;

    const ordered = siblings.map((item) => ({ ...item }));
    const [moved] = ordered.splice(index, 1);
    if (!moved) return false;
    ordered.splice(target, 0, moved);

    for (let position = 0; position < ordered.length; position += 1) {
      const item = ordered[position];
      if (!item || item.sort_order === position) continue;
      await tx.exec(
        `UPDATE card
         SET sort_order = ?, updated_at = ?, updated_by = ?, rev = rev + 1
         WHERE id = ?`,
        [position, ctx.now, ctx.deviceId, item.id],
      );
      await enqueue(tx, 'entity', `card:${item.id}`, ctx.now);
    }

    return true;
  });
}

/** 在同一层级的技能分支之间上移或下移。 */
export async function moveChapter(
  db: AppDatabase,
  ctx: CommandContext,
  input: { chapterId: string; direction: MoveDirection },
): Promise<boolean> {
  return db.write(async (tx) => {
    const chapter = await tx.get<DeckRow>(
      `SELECT * FROM deck
       WHERE id = ? AND parent_id IS NOT NULL AND deleted_at IS NULL`,
      [input.chapterId],
    );
    if (!chapter || !chapter.parent_id) return false;

    const siblings = await tx.all<{ id: string; sort_order: number }>(
      `SELECT id, sort_order FROM deck
       WHERE parent_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC, rowid ASC`,
      [chapter.parent_id],
    );

    const index = siblings.findIndex((item) => item.id === chapter.id);
    const target = input.direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= siblings.length) return false;

    const ordered = siblings.map((item) => ({ ...item }));
    const [moved] = ordered.splice(index, 1);
    if (!moved) return false;
    ordered.splice(target, 0, moved);

    for (let position = 0; position < ordered.length; position += 1) {
      const item = ordered[position];
      if (!item || item.sort_order === position) continue;
      await tx.exec(
        `UPDATE deck
         SET sort_order = ?, updated_at = ?, updated_by = ?, rev = rev + 1
         WHERE id = ?`,
        [position, ctx.now, ctx.deviceId, item.id],
      );
      await enqueue(tx, 'entity', `deck:${item.id}`, ctx.now);
    }

    return true;
  });
}

export interface CreateCardInput {
  deckId: string;
  chapterId?: string | null;
  front: string;
  back: string;
  source?: string | null;
}

export async function createCard(
  db: AppDatabase,
  ctx: CommandContext,
  input: CreateCardInput,
): Promise<CardRow> {
  const front = input.front.trim();
  const back = input.back.trim();
  if (!front || !back) throw new Error('CARD_CONTENT_REQUIRED');

  return db.write(async (tx) => {
    const deck = await tx.get<DeckRow>(
      'SELECT * FROM deck WHERE id = ? AND deleted_at IS NULL',
      [input.deckId],
    );
    if (!deck) throw new Error('DECK_NOT_FOUND');

    const chapterId = input.chapterId ?? null;
    if (chapterId) {
      const chapter = await tx.get<DeckRow>(
        'SELECT * FROM deck WHERE id = ? AND parent_id = ? AND deleted_at IS NULL',
        [chapterId, deck.id],
      );
      if (!chapter) throw new Error('CHAPTER_NOT_FOUND');
    }

    const order = await tx.get<{ n: number }>(
      `SELECT COALESCE(MAX(sort_order), -1) + 1 AS n
       FROM card
       WHERE deck_id = ? AND deleted_at IS NULL
         AND ((chapter_id IS NULL AND ? IS NULL) OR chapter_id = ?)`,
      [deck.id, chapterId, chapterId],
    );

    const row: CardRow = {
      id: ctx.newId(ctx.now),
      deck_id: deck.id,
      chapter_id: chapterId,
      front,
      back,
      source: input.source ?? null,
      sort_order: Number(order?.n ?? 0),
      created_at: ctx.now,
      updated_at: ctx.now,
      updated_by: ctx.deviceId,
      deleted_at: null,
      rev: 1,
      is_favorite: 0,
    };

    await tx.exec(
      `INSERT INTO card (
         id, deck_id, chapter_id, front, back, source, sort_order,
         created_at, updated_at, updated_by, deleted_at, rev
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        row.id,
        row.deck_id,
        row.chapter_id,
        row.front,
        row.back,
        row.source,
        row.sort_order,
        row.created_at,
        row.updated_at,
        row.updated_by,
        row.deleted_at,
        row.rev,
      ],
    );

    await tx.exec(
      `INSERT INTO memory_state (
         card_id, skill_level, last_interval_days, due_at, schedule_id,
         last_rating, review_count, stability, difficulty, retrievability, updated_at
       ) VALUES (?,0,0,NULL,NULL,NULL,0,NULL,NULL,NULL,?)`,
      [row.id, ctx.now],
    );

    await enqueue(tx, 'entity', `card:${row.id}`, ctx.now);
    return row;
  });
}

export interface UpdateCardInput {
  cardId: string;
  front: string;
  back: string;
}

export async function updateCard(
  db: AppDatabase,
  ctx: CommandContext,
  input: UpdateCardInput,
): Promise<CardRow> {
  const front = input.front.trim();
  const back = input.back.trim();
  if (!front || !back) throw new Error('CARD_CONTENT_REQUIRED');

  return db.write(async (tx) => {
    const card = await tx.get<CardRow>(
      'SELECT * FROM card WHERE id = ? AND deleted_at IS NULL',
      [input.cardId],
    );
    if (!card) throw new Error('CARD_NOT_FOUND');

    await tx.exec(
      `UPDATE card
       SET front = ?, back = ?, updated_at = ?, updated_by = ?, rev = rev + 1
       WHERE id = ?`,
      [front, back, ctx.now, ctx.deviceId, card.id],
    );
    await enqueue(tx, 'entity', `card:${card.id}`, ctx.now);

    return {
      ...card,
      front,
      back,
      updated_at: ctx.now,
      updated_by: ctx.deviceId,
      rev: card.rev + 1,
    };
  });
}

/** 删除卡片只做 tombstone，复习历史保留。 */
export async function deleteCard(
  db: AppDatabase,
  ctx: CommandContext,
  cardId: string,
): Promise<void> {
  await db.write(async (tx) => {
    await tx.exec(
      `UPDATE card
       SET deleted_at = ?, updated_at = ?, updated_by = ?, rev = rev + 1
       WHERE id = ? AND deleted_at IS NULL`,
      [ctx.now, ctx.now, ctx.deviceId, cardId],
    );
    await enqueue(tx, 'entity', `card:${cardId}`, ctx.now);
  });
}

/** 切换收藏，返回新状态：1 收藏，0 取消。 */
export async function toggleCardFavorite(
  db: AppDatabase,
  ctx: CommandContext,
  cardId: string,
): Promise<number> {
  return db.write(async (tx) => {
    const card = await tx.get<CardRow>(
      'SELECT * FROM card WHERE id = ? AND deleted_at IS NULL',
      [cardId],
    );
    if (!card) throw new Error('CARD_NOT_FOUND');

    const next = card.is_favorite ? 0 : 1;
    await tx.exec(
      `UPDATE card
       SET is_favorite = ?, updated_at = ?, updated_by = ?, rev = rev + 1
       WHERE id = ?`,
      [next, ctx.now, ctx.deviceId, cardId],
    );
    await enqueue(tx, 'entity', `card:${cardId}`, ctx.now);
    return next;
  });
}

export interface RecordReviewInput {
  cardId: string;
  rating: Rating;
  durationMs?: number;
}

export interface RecordReviewResult {
  xp: number;
  eligible: boolean;
  reviewId: string;
  gradedScheduleId: string;
  nextScheduleId: string;
  skillLevel: number;
  intervalDays: number;
  dueAt: number;
  levelBefore: LevelInfo;
  level: LevelInfo;
}

export async function recordReview(
  db: AppDatabase,
  ctx: CommandContext,
  input: RecordReviewInput,
): Promise<RecordReviewResult> {
  const rating = asRating(input.rating);

  return db.write(async (tx) => {
    const card = await tx.get<CardRow>(
      'SELECT * FROM card WHERE id = ? AND deleted_at IS NULL',
      [input.cardId],
    );
    if (!card) throw new Error('CARD_NOT_FOUND');

    const stateRow = await tx.get<MemoryStateRow>(
      'SELECT * FROM memory_state WHERE card_id = ?',
      [card.id],
    );

    const snapshot: MemorySnapshot = {
      skillLevel: stateRow?.skill_level ?? 0,
      lastIntervalDays: stateRow?.last_interval_days ?? 0,
      lastRating: (stateRow?.last_rating as Rating | null) ?? null,
      scheduleId: stateRow?.schedule_id ?? null,
      dueAt: stateRow?.due_at ?? null,
    };

    const previous = await tx.get<{ reviewed_at: number }>(
      `SELECT reviewed_at FROM review
       WHERE card_id = ?
       ORDER BY reviewed_at DESC, id DESC
       LIMIT 1`,
      [card.id],
    );

    const schedule = mvpScheduler.schedule({
      rating,
      state: snapshot,
      now: ctx.now,
      newScheduleId: () => ctx.newId(ctx.now),
    });

    const dedupeKey = `review:${card.id}:${schedule.gradedScheduleId}`;
    const priorReward = await tx.get<{ event_id: string }>(
      `SELECT e.event_id FROM action_event e
       WHERE e.dedupe_key = ? AND e.xp > 0
         AND NOT EXISTS (
           SELECT 1 FROM action_event r WHERE r.reverses_event_id = e.event_id
         )
       LIMIT 1`,
      [dedupeKey],
    );

    const isEarly = snapshot.dueAt !== null && snapshot.dueAt > ctx.now;
    const eligible = !priorReward && !isEarly;
    const xp = eligible ? xpForReview() : 0;

    const beforeXP = await totalXP(tx);
    const reviewId = ctx.newId(ctx.now);
    const reviewLocalDate = localDate(ctx.now, ctx.tz);
    const isFirstReview = (stateRow?.review_count ?? 0) === 0;
    const elapsedDays =
      previous === undefined
        ? null
        : Math.max(0, (ctx.now - previous.reviewed_at) / DAY_MS);

    const review: ReviewRow = {
      id: reviewId,
      card_id: card.id,
      schedule_id: schedule.gradedScheduleId,
      next_schedule_id: schedule.nextScheduleId,
      rating,
      reviewed_at: ctx.now,
      local_date: reviewLocalDate,
      elapsed_days: elapsedDays,
      scheduled_interval_days: schedule.intervalDays,
      review_duration_ms: input.durationMs ?? null,
      level_before: schedule.skillLevelBefore,
      level_after: schedule.skillLevelAfter,
      stability_before: null,
      stability_after: null,
      difficulty_before: null,
      difficulty_after: null,
      next_due_at: schedule.dueAt,
      is_reward_eligible: eligible ? 1 : 0,
      algo_version: mvpScheduler.version,
      device_id: ctx.deviceId,
    };

    await tx.exec(
      `INSERT INTO review (
         id, card_id, schedule_id, next_schedule_id, rating, reviewed_at,
         local_date, elapsed_days, scheduled_interval_days, review_duration_ms,
         level_before, level_after, stability_before, stability_after,
         difficulty_before, difficulty_after, next_due_at,
         is_reward_eligible, algo_version, device_id
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        review.id,
        review.card_id,
        review.schedule_id,
        review.next_schedule_id,
        review.rating,
        review.reviewed_at,
        review.local_date,
        review.elapsed_days,
        review.scheduled_interval_days,
        review.review_duration_ms,
        review.level_before,
        review.level_after,
        review.stability_before,
        review.stability_after,
        review.difficulty_before,
        review.difficulty_after,
        review.next_due_at,
        review.is_reward_eligible,
        review.algo_version,
        review.device_id,
      ],
    );

    if (eligible) {
      const seq = await nextSeq(tx, ctx.deviceId);
      const event: ActionEventRow = {
        event_id: ctx.newId(ctx.now),
        type: 'review_recorded',
        source_type: 'review',
        source_id: review.id,
        dedupe_key: dedupeKey,
        xp,
        occurred_at: ctx.now,
        local_date: reviewLocalDate,
        tz: ctx.tz,
        reverses_event_id: null,
        algo_version: mvpScheduler.version,
        app_version: ctx.appVersion,
        device_id: ctx.deviceId,
        seq,
        payload: JSON.stringify(review),
        synced_at: null,
      };
      await insertEvent(tx, event);
      await enqueue(tx, 'event', event.event_id, ctx.now);
    }

    const firstReviewedAt = isFirstReview
      ? ctx.now
      : (stateRow?.first_reviewed_at ?? null);
    const firstReviewLocalDate = isFirstReview
      ? reviewLocalDate
      : (stateRow?.first_review_local_date ?? null);

    await tx.exec(
      `INSERT INTO memory_state (
         card_id, skill_level, last_interval_days, due_at, schedule_id,
         last_rating, review_count, stability, difficulty, retrievability, updated_at,
         first_reviewed_at, first_review_local_date
       ) VALUES (?,?,?,?,?,?,1,NULL,NULL,NULL,?,?,?)
       ON CONFLICT(card_id) DO UPDATE SET
         skill_level = excluded.skill_level,
         last_interval_days = excluded.last_interval_days,
         due_at = excluded.due_at,
         schedule_id = excluded.schedule_id,
         last_rating = excluded.last_rating,
         review_count = memory_state.review_count + 1,
         updated_at = excluded.updated_at,
         first_reviewed_at = COALESCE(memory_state.first_reviewed_at, excluded.first_reviewed_at),
         first_review_local_date = COALESCE(memory_state.first_review_local_date, excluded.first_review_local_date)`,
      [
        card.id,
        schedule.skillLevelAfter,
        schedule.intervalDays,
        schedule.dueAt,
        schedule.nextScheduleId,
        rating,
        ctx.now,
        firstReviewedAt,
        firstReviewLocalDate,
      ],
    );

    await enqueue(tx, 'entity', `card:${card.id}`, ctx.now);
    await rebuildDailyStats(tx);

    return {
      xp,
      eligible,
      reviewId,
      gradedScheduleId: schedule.gradedScheduleId,
      nextScheduleId: schedule.nextScheduleId,
      skillLevel: schedule.skillLevelAfter,
      intervalDays: schedule.intervalDays,
      dueAt: schedule.dueAt,
      levelBefore: levelFromTotalXP(beforeXP),
      level: levelFromTotalXP(beforeXP + xp),
    };
  });
}

export async function getMemoryState(
  db: AppDatabase,
  cardId: string,
): Promise<MemoryStateRow | undefined> {
  return db.read((tx) =>
    tx.get<MemoryStateRow>('SELECT * FROM memory_state WHERE card_id = ?', [cardId]),
  );
}

export async function listDueCards(
  db: AppDatabase,
  now: number,
  limit = 50,
): Promise<Array<{ card: CardRow; state: MemoryStateRow }>> {
  return db.read(async (tx) => {
    const states = await tx.all<MemoryStateRow>(
      `SELECT * FROM memory_state
       WHERE due_at IS NOT NULL AND due_at <= ?
       ORDER BY due_at ASC
       LIMIT ?`,
      [now, limit],
    );
    if (states.length === 0) return [];

    const ids = states.map((state) => state.card_id);
    const placeholders = ids.map(() => '?').join(',');
    const cards = await tx.all<CardRow>(
      `SELECT * FROM card WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
      ids,
    );
    const byId = new Map(cards.map((card) => [card.id, card]));

    return states.flatMap((state) => {
      const card = byId.get(state.card_id);
      return card ? [{ card, state }] : [];
    });
  });
}
