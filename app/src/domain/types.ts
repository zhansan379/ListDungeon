export type Difficulty = 'easy' | 'normal' | 'hard';

export type Rating = 'again' | 'hard' | 'good';

export type EventType =
  | 'task_completed'
  | 'task_reversed'
  | 'review_recorded'
  | 'server_reconcile';

export type SourceType = 'task' | 'review' | 'server';

export interface LevelInfo {
  level: number;
  /** 当前等级内已获得的经验；满级后为 0 */
  currentLevelXP: number;
  /** 当前等级升级所需经验；满级后为 0 */
  needXP: number;
  /** 生涯累计有效经验，可为 0，不会为负 */
  totalValidXP: number;
  isMax: boolean;
}

export interface MemorySnapshot {
  skillLevel: number;
  lastIntervalDays: number;
  lastRating: Rating | null;
  scheduleId: string | null;
  dueAt: number | null;
}

export interface DailyStat {
  localDate: string;
  taskCount: number;
  reviewCount: number;
  xpGained: number;
  levelUpCount: number;
  active: boolean;
}

export interface StatEvent {
  eventId: string;
  type: EventType;
  xp: number;
  localDate: string;
  reversesEventId: string | null;
}
