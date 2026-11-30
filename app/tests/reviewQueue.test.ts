import { describe, expect, it } from 'vitest';
import {
  createCard,
  createDeck,
  recordReview,
} from '../src/data/commands/skillCommands';
import { insertEvent } from '../src/data/commands/common';
import { getReviewQueue } from '../src/data/services/reviewQueue';
import { MINUTE, T0, ctxAt, openTestDb } from './helpers/testDb';

async function setupDeck() {
  const { db } = await openTestDb();
  const deck = await createDeck(db, ctxAt(), { name: '英语词汇' });
  return { db, deck };
}

async function addCards(
  db: Awaited<ReturnType<typeof setupDeck>>['db'],
  deckId: string,
  count: number,
) {
  const cards = [];
  for (let index = 0; index < count; index += 1) {
    cards.push(
      await createCard(db, ctxAt(), {
        deckId,
        front: `题面 ${index + 1}`,
        back: `答案 ${index + 1}`,
      }),
    );
  }
  return cards;
}

describe('getReviewQueue', () => {
  it('limits new cards by the daily new-card limit', async () => {
    const { db, deck } = await setupDeck();
    await db.write((tx) =>
      tx.exec(`UPDATE meta SET value = '2' WHERE key = 'new_card_daily_limit'`),
    );
    await addCards(db, deck.id, 3);

    const queue = await getReviewQueue(db, {
      now: T0,
      today: '2026-11-29',
    });

    expect(queue).toHaveLength(2);
    expect(queue.every((item) => item.isNew)).toBe(true);
    expect(queue.every((item) => item.rewarded)).toBe(false);
  });

  it('subtracts new cards already reviewed today', async () => {
    const { db, deck } = await setupDeck();
    await db.write((tx) =>
      tx.exec(`UPDATE meta SET value = '2' WHERE key = 'new_card_daily_limit'`),
    );
    const [first] = await addCards(db, deck.id, 3);

    await recordReview(db, ctxAt(T0), {
      cardId: first?.id ?? '',
      rating: 'good',
    });

    const queue = await getReviewQueue(db, {
      now: T0 + 1_000,
      today: '2026-11-29',
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]?.card.id).not.toBe(first?.id);
  });

  it('puts due cards before new cards and marks already rewarded cycles', async () => {
    const { db, deck } = await setupDeck();
    const [first] = await addCards(db, deck.id, 3);

    await recordReview(db, ctxAt(T0), {
      cardId: first?.id ?? '',
      rating: 'again',
    });

    const queue = await getReviewQueue(db, {
      now: T0 + 11 * MINUTE,
      today: '2026-11-29',
    });

    expect(queue[0]?.card.id).toBe(first?.id);
    expect(queue[0]?.rewarded).toBe(true);
    expect(queue[0]?.isNew).toBe(false);
    expect(queue.length).toBe(3); // 1 张到期 + 2 张未学新卡
  });

  it('honors the per-round limit', async () => {
    const { db, deck } = await setupDeck();
    await addCards(db, deck.id, 5);

    const queue = await getReviewQueue(db, {
      now: T0,
      today: '2026-11-29',
      limit: 1,
    });

    expect(queue).toHaveLength(1);
  });

  it('filters by deck without consuming other decks’ new-card quota', async () => {
    const { db, deck } = await setupDeck();
    await db.write((tx) =>
      tx.exec(`UPDATE meta SET value = '2' WHERE key = 'new_card_daily_limit'`),
    );
    const other = await createDeck(db, ctxAt(), { name: '产品设计' });

    await addCards(db, deck.id, 2);
    const otherCards = await addCards(db, other.id, 2);

    await recordReview(db, ctxAt(T0), {
      cardId: otherCards[0]?.id ?? '',
      rating: 'good',
    });

    const queue = await getReviewQueue(db, {
      now: T0 + 1_000,
      today: '2026-11-29',
      deckId: deck.id,
    });

    // 全局今日已学 1 张新卡，剩余额度 1，只取当前牌组的新卡
    expect(queue).toHaveLength(1);
    expect(queue[0]?.card.deck_id).toBe(deck.id);
  });

  it('treats a reward reversed by server reconcile as unrewarded', async () => {
    const { db, deck } = await setupDeck();
    const [card] = await addCards(db, deck.id, 1);

    await recordReview(db, ctxAt(T0), {
      cardId: card?.id ?? '',
      rating: 'again',
    });

    const reward = await db.read((tx) =>
      tx.get<{ event_id: string; xp: number }>(
        `SELECT event_id, xp FROM action_event
         WHERE type = 'review_recorded' ORDER BY seq DESC LIMIT 1`,
      ),
    );
    if (!reward) throw new Error('reward event missing');

    await db.write(async (tx) => {
      await insertEvent(tx, {
        event_id: 'reconcile-test-1',
        type: 'server_reconcile',
        source_type: 'server',
        source_id: reward.event_id,
        deck_id: null,
        dedupe_key: `reconcile:${reward.event_id}`,
        xp: -reward.xp,
        occurred_at: T0 + 1_000,
        local_date: '2026-11-29',
        tz: 'Asia/Shanghai',
        reverses_event_id: reward.event_id,
        algo_version: null,
        app_version: 'test',
        device_id: 'server',
        seq: 1,
        payload: null,
        synced_at: null,
      });
    });

    const queue = await getReviewQueue(db, {
      now: T0 + 11 * MINUTE,
      today: '2026-11-29',
    });
    expect(queue[0]?.card.id).toBe(card?.id);
    expect(queue[0]?.rewarded).toBe(false);

    const retry = await recordReview(db, ctxAt(T0 + 11 * MINUTE), {
      cardId: card?.id ?? '',
      rating: 'again',
    });
    expect(retry.eligible).toBe(true);
    expect(retry.xp).toBe(4);
  });
});
