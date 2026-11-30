import { describe, expect, it } from 'vitest';
import {
  createCard,
  createDeck,
  recordReview,
} from '../src/data/commands/skillCommands';
import {
  completeTask,
  createTask,
  undoTaskComplete,
} from '../src/data/commands/taskCommands';
import { readGrowth } from '../src/data/services/growthService';
import { T0, ctxAt, openTestDb } from './helpers/testDb';

describe('readGrowth', () => {
  it('returns an empty 30-day series for a new user', async () => {
    const { db } = await openTestDb();
    const growth = await readGrowth(db, {
      today: '2026-11-29',
      now: T0,
      days: 30,
    });

    expect(growth.level).toMatchObject({ level: 1, totalValidXP: 0 });
    expect(growth.activeDays).toBe(0);
    expect(growth.streak).toBe(0);
    expect(growth.totalUpgrades).toBe(0);
    expect(growth.today).toMatchObject({ taskCount: 0, reviewCount: 0 });
    expect(growth.source).toEqual({ task: 0, review: 0, other: 0 });
    expect(growth.mastery).toEqual([0, 0, 0, 0, 0, 0]);
    expect(growth.days).toHaveLength(30);
    expect(growth.days.every((day) => !day.active)).toBe(true);
    expect(growth.dueToday).toBe(0);
    expect(growth.dueNext7).toBe(0);
  });

  it('aggregates level, sources, mastery and due counts', async () => {
    const { db } = await openTestDb();

    const first = await createTask(db, ctxAt(), { title: '提交周报' });
    const second = await createTask(db, ctxAt(), { title: '整理评审意见' });
    const third = await createTask(db, ctxAt(), { title: '回复邮件' });

    await completeTask(db, ctxAt(T0 + 1_000), { taskId: first.id });
    await completeTask(db, ctxAt(T0 + 2_000), { taskId: second.id });
    await completeTask(db, ctxAt(T0 + 3_000), { taskId: third.id });

    const deck = await createDeck(db, ctxAt(), { name: '英语词汇' });
    const card = await createCard(db, ctxAt(), {
      deckId: deck.id,
      front: '什么是间隔效应？',
      back: '分散复习更容易形成长期记忆。',
    });
    await recordReview(db, ctxAt(T0 + 4_000), {
      cardId: card.id,
      rating: 'good',
    });

    const growth = await readGrowth(db, {
      today: '2026-11-29',
      now: T0 + 5_000,
      days: 30,
    });

    expect(growth.level).toMatchObject({
      level: 2,
      currentLevelXP: 14,
      needXP: 80,
      totalValidXP: 64,
    });
    expect(growth.today).toMatchObject({
      taskCount: 3,
      reviewCount: 1,
      xpGained: 64,
      levelUpCount: 1,
      active: true,
    });
    expect(growth.activeDays).toBe(1);
    expect(growth.streak).toBe(1);
    expect(growth.totalUpgrades).toBe(1);
    expect(growth.source).toEqual({ task: 60, review: 4, other: 0 });
    expect(growth.mastery[1]).toBe(1);
    expect(growth.days).toHaveLength(30);
    expect(growth.days[29]).toMatchObject({
      localDate: '2026-11-29',
      active: true,
      xpGained: 64,
    });
    expect(growth.dueToday).toBe(0);
    expect(growth.dueNext7).toBe(1);
  });

  it('reflects undo in level and source totals', async () => {
    const { db } = await openTestDb();
    const task = await createTask(db, ctxAt(), { title: '晚间跑步' });

    await completeTask(db, ctxAt(T0), { taskId: task.id });
    await undoTaskComplete(db, ctxAt(T0 + 1_000), { occurrenceId: task.id });

    const growth = await readGrowth(db, {
      today: '2026-11-29',
      now: T0 + 2_000,
      days: 30,
    });

    expect(growth.level.totalValidXP).toBe(0);
    expect(growth.source).toEqual({ task: 0, review: 0, other: 0 });
    expect(growth.activeDays).toBe(0);
    expect(growth.streak).toBe(0);
    expect(growth.today.active).toBe(false);
  });
});
