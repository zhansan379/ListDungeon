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

export function xpForReview(): number {
  return REVIEW_XP;
}
