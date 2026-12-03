import type { Difficulty } from './types';

export const TASK_XP: Record<Difficulty, number> = {
  easy: 10,
  normal: 20,
  hard: 40,
};

/** 所有有效复习周期统一 4 XP，与认识/模糊/忘记无关。 */
export const REVIEW_XP = 4;

export function xpForTask(difficulty: Difficulty): number {
  return TASK_XP[difficulty];
}

/** 处理数据库里的字符串难度，未知值按标准任务。 */
export function xpForDifficultyValue(value: string): number {
  return xpForTask(value === 'easy' || value === 'hard' ? value : 'normal');
}

export function xpForReview(): number {
  return REVIEW_XP;
}

export interface XpSourceTotals {
  task: number;
  review: number;
  focus: number;
  other: number;
}

/**
 * 经验来源占一段进度条的百分比。
 *
 * 分母固定为四项绝对值之和，负值（例如撤销后产生的「其他调整 -12 XP」）
 * 也占自己的一段，不会被吞掉；数值本身保持正负号由调用方展示。
 */
export function xpSourcePercent(value: number, totals: XpSourceTotals): number {
  const total =
    Math.abs(totals.task) +
    Math.abs(totals.review) +
    Math.abs(totals.focus) +
    Math.abs(totals.other);
  if (total <= 0) return 0;
  return Math.min(100, (Math.abs(value) / total) * 100);
}
