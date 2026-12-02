import { describe, expect, it } from 'vitest';
import {
  createCard,
  createDeck,
  recordReview,
  setCardStudyPool,
} from '../src/data/commands/skillCommands';
import { insertEvent } from '../src/data/commands/common';
import {
  getNewCardsByIds,
  getReviewBudget,
  getReviewQueue,
  listNewCardCandidates,
} from '../src/data/services/reviewQueue';
import { writeSettings } from '../src/data/services/settingsService';
import { getStudyQuota } from '../src/data/services/skillService';
import { DAY, MINUTE, T0, ctxAt, openTestDb } from './helpers/testDb';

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

async function makeDue(
  db: Awaited<ReturnType<typeof setupDeck>>['db'],
  cardId: string,
) {
  await recordReview(db, ctxAt(T0), { cardId, rating: 'again' });
}

const TODAY = '2026-11-29';

describe('getReviewQueue', () => {
  it('returns due cards and leaves cards outside the study pool out', async () => {
    const { db, deck } = await setupDeck();
    const [first] = await addCards(db, deck.id, 3);

    let queue = await getReviewQueue(db, { now: T0, today: TODAY });
    expect(queue).toHaveLength(0);

    await makeDue(db, first?.id ?? '');
    queue = await getReviewQueue(db, {
      now: T0 + 11 * MINUTE,
      today: TODAY,
    });
    expect(queue).toHaveLength(1);
    expect(queue[0]?.card.id).toBe(first?.id);
    expect(queue[0]?.isNew).toBe(false);
    expect(queue[0]?.rewarded).toBe(true);
  });

  it('serves pool cards within the daily new limit', async () => {
    const { db, deck } = await setupDeck();
    const cards = await addCards(db, deck.id, 5);
    for (const card of cards) {
      await setCardStudyPool(db, ctxAt(), card.id, true);
    }

    const queue = await getReviewQueue(db, { now: T0, today: TODAY });

    expect(queue).toHaveLength(5);
    expect(queue.every((item) => item.isNew)).toBe(true);
  });

  it('issues at most the daily new limit even with a pool backlog', async () => {
    const { db, deck } = await setupDeck();
    const cards = await addCards(db, deck.id, 20);
    for (const card of cards) {
      await setCardStudyPool(db, ctxAt(), card.id, true);
    }
    await writeSettings(db, { new_card_daily_limit: 10 });

    const firstDay = await getReviewQueue(db, { now: T0, today: TODAY });
    expect(firstDay).toHaveLength(10);

    // 当天学完这 10 张后，当天不再发放新卡
    for (const item of firstDay) {
      await recordReview(db, ctxAt(T0), {
        cardId: item.card.id,
        rating: 'good',
      });
    }
    const sameDay = await getReviewQueue(db, {
      now: T0 + 11 * MINUTE,
      today: TODAY,
    });
    expect(sameDay).toHaveLength(0);

    // 第二天仍只发放 10 张，积压不会叠加成 20
    const nextDay = await getReviewQueue(db, {
      now: T0 + DAY,
      today: '2026-11-30',
    });
    expect(nextDay.filter((item) => item.isNew)).toHaveLength(10);
  });

  it('stops due cards at the daily review limit', async () => {
    const { db, deck } = await setupDeck();
    const cards = await addCards(db, deck.id, 5);
    // 昨天首学并拖到 10 分钟后到期，今天只做复习
    const yesterday = T0 - DAY;
    for (const card of cards) {
      await recordReview(db, ctxAt(yesterday), {
        cardId: card.id,
        rating: 'again',
      });
    }
    await writeSettings(db, { review_daily_limit: 2 });

    const queue = await getReviewQueue(db, { now: T0, today: TODAY });

    expect(queue).toHaveLength(2);
    expect(queue.every((item) => !item.isNew)).toBe(true);
  });

  it('counts new cards against the review budget only when enabled', async () => {
    const { db, deck } = await setupDeck();
    const cards = await addCards(db, deck.id, 3);
    for (const card of cards) {
      await setCardStudyPool(db, ctxAt(), card.id, true);
    }
    await writeSettings(db, {
      new_card_daily_limit: 3,
      review_daily_limit: 1,
      new_card_counts_in_review_limit: true,
    });
    await recordReview(db, ctxAt(T0), {
      cardId: cards[0]?.id ?? '',
      rating: 'good',
    });

    const enabled = await getReviewQueue(db, { now: T0, today: TODAY });
    expect(enabled).toHaveLength(0);

    await writeSettings(db, { new_card_counts_in_review_limit: false });
    const disabled = await getReviewQueue(db, { now: T0, today: TODAY });
    expect(disabled).toHaveLength(2);
  });

  it('filters due cards by deck', async () => {
    const { db, deck } = await setupDeck();
    const other = await createDeck(db, ctxAt(), { name: '产品设计' });
    const [first] = await addCards(db, deck.id, 1);
    const [second] = await addCards(db, other.id, 1);
    await makeDue(db, first?.id ?? '');
    await makeDue(db, second?.id ?? '');

    const queue = await getReviewQueue(db, {
      now: T0 + 11 * MINUTE,
      today: TODAY,
      deckId: deck.id,
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]?.card.deck_id).toBe(deck.id);
  });

  it('treats a reward reversed by server reconcile as unrewarded', async () => {
    const { db, deck } = await setupDeck();
    const [card] = await addCards(db, deck.id, 1);
    await makeDue(db, card?.id ?? '');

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
      today: TODAY,
    });
    expect(queue[0]?.card.id).toBe(card?.id);
    expect(queue[0]?.rewarded).toBe(false);
  });
});

describe('getReviewBudget', () => {
  it('counts pool additions, first studies and due reviews separately', async () => {
    const { db, deck } = await setupDeck();
    const [first, second] = await addCards(db, deck.id, 2);

    await setCardStudyPool(db, ctxAt(), first?.id ?? '', true);
    await setCardStudyPool(db, ctxAt(), second?.id ?? '', true);

    let budget = await getReviewBudget(db, { now: T0, today: TODAY });
    expect(budget.newAdded).toBe(2);
    expect(budget.remainingNew).toBe(budget.newLimit - 2);
    expect(budget.newLearned).toBe(0);

    await recordReview(db, ctxAt(T0), {
      cardId: first?.id ?? '',
      rating: 'good',
    });
    await recordReview(db, ctxAt(T0), {
      cardId: second?.id ?? '',
      rating: 'good',
    });

    budget = await getReviewBudget(db, { now: T0, today: TODAY });
    expect(budget.newLearned).toBe(2);
    expect(budget.reviewed).toBe(0);
    // 学习不改变新增额度
    expect(budget.remainingNew).toBe(budget.newLimit - 2);

    const nextDay = T0 + DAY;
    await recordReview(db, ctxAt(nextDay), {
      cardId: first?.id ?? '',
      rating: 'good',
    });

    budget = await getReviewBudget(db, {
      now: nextDay,
      today: '2026-11-30',
    });
    expect(budget.newAdded).toBe(0);
    expect(budget.newLearned).toBe(0);
    expect(budget.reviewed).toBe(1);
  });

  it('counts only due cards inside the study pool and the selected deck', async () => {
    const { db, deck } = await setupDeck();
    const other = await createDeck(db, ctxAt(), { name: '产品设计' });
    const [mine] = await addCards(db, deck.id, 1);
    const [outside] = await addCards(db, other.id, 1);
    await addCards(db, deck.id, 1);
    await setCardStudyPool(db, ctxAt(), mine?.id ?? '', true);
    await setCardStudyPool(db, ctxAt(), outside?.id ?? '', true);
    await makeDue(db, mine?.id ?? '');
    await makeDue(db, outside?.id ?? '');

    const budget = await getReviewBudget(db, {
      now: T0 + 11 * MINUTE,
      today: TODAY,
      deckId: deck.id,
    });
    expect(budget.dueCount).toBe(1);
    expect(budget.remainingNew).toBeGreaterThan(0);
  });
});

describe('getStudyQuota', () => {
  it('counts cards added today and releases them when removed', async () => {
    const { db, deck } = await setupDeck();
    const [first] = await addCards(db, deck.id, 1);

    await setCardStudyPool(db, ctxAt(), first?.id ?? '', true);
    let quota = await getStudyQuota(db, TODAY);
    expect(quota.used).toBe(1);
    expect(quota.limit).toBe(10);

    await setCardStudyPool(db, ctxAt(), first?.id ?? '', false);
    quota = await getStudyQuota(db, TODAY);
    expect(quota.used).toBe(0);
  });
});

describe('new-card candidates', () => {
  it('lists unlearned cards even when they are not in the study pool', async () => {
    const { db, deck } = await setupDeck();
    const cards = await addCards(db, deck.id, 3);

    let candidates = await listNewCardCandidates(db, { deckId: deck.id });
    expect(candidates).toHaveLength(3);
    expect(candidates.every((item) => item.isNew)).toBe(true);

    await setCardStudyPool(db, ctxAt(), cards[0]?.id ?? '', false);
    candidates = await listNewCardCandidates(db, { deckId: deck.id });
    expect(candidates).toHaveLength(3);
  });

  it('lists unlearned cards across every deck when no deck is selected', async () => {
    const { db, deck } = await setupDeck();
    await addCards(db, deck.id, 2);
    const other = await createDeck(db, ctxAt(), { name: '另一套技能系' });
    await addCards(db, other.id, 3);

    const candidates = await listNewCardCandidates(db);
    expect(candidates).toHaveLength(5);
    expect(new Set(candidates.map((item) => item.deckName))).toEqual(
      new Set(['英语词汇', '另一套技能系']),
    );
  });

  it('loads selected new cards by id', async () => {
    const { db, deck } = await setupDeck();
    const cards = await addCards(db, deck.id, 3);
    const ids = [cards[0]?.id ?? '', cards[2]?.id ?? ''];

    const items = await getNewCardsByIds(db, ids);
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.isNew)).toBe(true);
    expect(items.map((item) => item.card.id)).toEqual(ids);
  });
});
