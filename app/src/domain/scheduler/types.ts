import type { MemorySnapshot, Rating } from '../types';

export interface ScheduleInput {
  rating: Rating;
  state: MemorySnapshot;
  now: number;
  /** 需要新周期标识时调用；测试可注入确定性 ID。 */
  newScheduleId: () => string;
}

export interface ScheduleResult {
  /** 本次评分所属的复习周期；复习记录和幂等键使用它 */
  gradedScheduleId: string;
  /** 下一次到期时使用的新周期标识 */
  nextScheduleId: string;
  skillLevelBefore: number;
  skillLevelAfter: number;
  intervalDays: number;
  dueAt: number;
  nextState: MemorySnapshot;
}

export interface Scheduler {
  readonly version: string;
  schedule(input: ScheduleInput): ScheduleResult;
}
