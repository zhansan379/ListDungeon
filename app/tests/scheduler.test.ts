import { describe, expect, it } from 'vitest';
import { mvpScheduler } from '../src/domain/scheduler';
import type { MemorySnapshot } from '../src/domain/types';
import { DAY, MINUTE, T0 } from './helpers/testDb';

function state(overrides: Partial<MemorySnapshot> = {}): MemorySnapshot {
  return {
    skillLevel: 0,
    lastIntervalDays: 0,
    lastRating: null,
    scheduleId: null,
    dueAt: null,
    ...overrides,
  };
}

function idFactory(): () => string {
  let index = 0;
  return () => `s-${++index}`;
}

describe('mvpScheduler', () => {
  it('new card + 认识 → Lv.1, 1 day, new cycle id', () => {
    const result = mvpScheduler.schedule({
      rating: 'good',
      state: state(),
      now: T0,
      newScheduleId: idFactory(),
    });

    expect(result.gradedScheduleId).toBe('s-1');
    expect(result.nextScheduleId).toBe('s-2');
    expect(result.skillLevelBefore).toBe(0);
    expect(result.skillLevelAfter).toBe(1);
    expect(result.intervalDays).toBe(1);
    expect(result.dueAt).toBe(T0 + DAY);
    expect(result.nextState.scheduleId).toBe('s-2');
  });

  it('认识按技能等级取 3 天', () => {
    const result = mvpScheduler.schedule({
      rating: 'good',
      state: state({ skillLevel: 1, lastIntervalDays: 1, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });

    expect(result.skillLevelAfter).toBe(2);
    expect(result.intervalDays).toBe(3);
    expect(result.gradedScheduleId).toBe('old');
    expect(result.nextScheduleId).toBe('s-1');
  });

  it('模糊减半且等级不变', () => {
    const result = mvpScheduler.schedule({
      rating: 'hard',
      state: state({ skillLevel: 3, lastIntervalDays: 7, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });

    expect(result.skillLevelAfter).toBe(3);
    expect(result.intervalDays).toBe(4);
    expect(result.dueAt).toBe(T0 + 4 * DAY);
  });

  it('模糊在零间隔时给 1 天', () => {
    const result = mvpScheduler.schedule({
      rating: 'hard',
      state: state({ skillLevel: 0, lastIntervalDays: 0, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });

    expect(result.intervalDays).toBe(1);
  });

  it('忘记 10 分钟后重试、等级 -1、沿用同一周期', () => {
    const result = mvpScheduler.schedule({
      rating: 'again',
      state: state({ skillLevel: 2, lastIntervalDays: 7, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });

    expect(result.skillLevelAfter).toBe(1);
    expect(result.intervalDays).toBe(0);
    expect(result.dueAt).toBe(T0 + 10 * MINUTE);
    expect(result.gradedScheduleId).toBe('old');
    expect(result.nextScheduleId).toBe('old');
  });

  it('忘记不会把技能等级降到 0 以下', () => {
    const result = mvpScheduler.schedule({
      rating: 'again',
      state: state({ skillLevel: 0, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });

    expect(result.skillLevelAfter).toBe(0);
  });

  it('Lv.5 认识可翻倍，最高 180 天', () => {
    const first = mvpScheduler.schedule({
      rating: 'good',
      state: state({ skillLevel: 5, lastIntervalDays: 30, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });
    expect(first.intervalDays).toBe(60);

    const second = mvpScheduler.schedule({
      rating: 'good',
      state: state({ skillLevel: 5, lastIntervalDays: 60, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });
    expect(second.intervalDays).toBe(120);

    const third = mvpScheduler.schedule({
      rating: 'good',
      state: state({ skillLevel: 5, lastIntervalDays: 120, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });
    expect(third.intervalDays).toBe(180);

    const fourth = mvpScheduler.schedule({
      rating: 'good',
      state: state({ skillLevel: 5, lastIntervalDays: 180, scheduleId: 'old' }),
      now: T0,
      newScheduleId: idFactory(),
    });
    expect(fourth.intervalDays).toBe(180);
  });
});
