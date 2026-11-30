import { addDays, addMinutes } from '../time';
import type { Scheduler, ScheduleInput, ScheduleResult } from './types';

const GOOD_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const;

/**
 * MVP 透明简化调度（PRD 9.4）。
 * - 认识：按升级后的技能等级取 1/3/7/14/30 天；Lv.5 且上次间隔 ≥30 天时翻倍，最高 180 天。
 * - 模糊：间隔减半，最少 1 天；等级不变。
 * - 忘记：10 分钟后重试，等级 -1，沿用同一 scheduleId，不重复发经验。
 */
export const mvpScheduler: Scheduler = {
  version: 'mvp/v1',

  schedule(input: ScheduleInput): ScheduleResult {
    const { rating, state, now, newScheduleId } = input;
    const gradedScheduleId = state.scheduleId ?? newScheduleId();
    const skillLevelBefore = state.skillLevel;

    let skillLevelAfter = skillLevelBefore;
    if (rating === 'good') {
      skillLevelAfter = Math.min(5, skillLevelBefore + 1);
    } else if (rating === 'again') {
      skillLevelAfter = Math.max(0, skillLevelBefore - 1);
    }

    let intervalDays: number;
    let dueAt: number;
    let nextScheduleId: string;

    if (rating === 'again') {
      intervalDays = 0;
      dueAt = addMinutes(now, 10);
      nextScheduleId = gradedScheduleId;
    } else if (rating === 'hard') {
      intervalDays =
        state.lastIntervalDays <= 0
          ? 1
          : Math.max(1, Math.round(state.lastIntervalDays / 2));
      dueAt = addDays(now, intervalDays);
      nextScheduleId = newScheduleId();
    } else {
      if (skillLevelAfter >= 5 && state.lastIntervalDays >= 30) {
        intervalDays = Math.min(180, state.lastIntervalDays * 2);
      } else {
        intervalDays =
          GOOD_INTERVAL_DAYS[Math.max(0, skillLevelAfter - 1)] ?? 1;
      }
      dueAt = addDays(now, intervalDays);
      nextScheduleId = newScheduleId();
    }

    return {
      gradedScheduleId,
      nextScheduleId,
      skillLevelBefore,
      skillLevelAfter,
      intervalDays,
      dueAt,
      nextState: {
        skillLevel: skillLevelAfter,
        lastIntervalDays: intervalDays,
        lastRating: rating,
        scheduleId: nextScheduleId,
        dueAt,
      },
    };
  },
};
