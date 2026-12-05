export type ReminderLedgerAction = 'keep' | 'drop' | 'cancel';

/**
 * 账本里的旧提醒该怎么处理：
 * - keep：时间没变，继续沿用
 * - drop：已经到点触发过，只清账本，不能 cancel（会把通知栏里的通知一起撤掉）
 * - cancel：还没到点，但任务已删除 / 改了时间，撤掉旧闹钟和通知
 */
export function reminderLedgerAction(
  remindAt: number,
  next: number | undefined,
  now: number,
): ReminderLedgerAction {
  if (next === remindAt) return 'keep';
  if (remindAt <= now) return 'drop';
  return 'cancel';
}
