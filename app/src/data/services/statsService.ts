import { buildDailyStats, streakFromDates } from '../../domain/stats';
import type { DailyStat, EventType } from '../../domain/types';
import type { RawSql } from '../driver';
import type { ActionEventRow, DailyStatRow } from '../rows';
import type { AppDatabase } from '../sqlite/appDatabase';

/**
 * 由事件流整表重算每日统计。
 * MVP 数据量下可接受；M3 优化为增量更新 + 定期校验。
 */
export async function rebuildDailyStats(tx: RawSql): Promise<void> {
  const rows = await tx.all<ActionEventRow>(
    'SELECT * FROM action_event ORDER BY occurred_at ASC, event_id ASC',
  );

  const stats = buildDailyStats(
    rows.map((row) => ({
      eventId: row.event_id,
      type: row.type as EventType,
      xp: row.xp,
      localDate: row.local_date,
      reversesEventId: row.reverses_event_id,
    })),
  );

  await tx.exec('DELETE FROM daily_stat');
  for (const stat of stats) {
    await tx.exec(
      `INSERT INTO daily_stat(local_date, task_count, review_count, xp_gained, level_up_count, active_flag)
       VALUES (?,?,?,?,?,?)`,
      [
        stat.localDate,
        stat.taskCount,
        stat.reviewCount,
        stat.xpGained,
        stat.levelUpCount,
        stat.active ? 1 : 0,
      ],
    );
  }
}

export async function readDailyStats(
  db: AppDatabase,
  fromDate: string,
  toDate: string,
): Promise<DailyStat[]> {
  return db.read(async (tx) => {
    const rows = await tx.all<DailyStatRow>(
      `SELECT * FROM daily_stat WHERE local_date >= ? AND local_date <= ? ORDER BY local_date ASC`,
      [fromDate, toDate],
    );
    return rows.map((row) => ({
      localDate: row.local_date,
      taskCount: row.task_count,
      reviewCount: row.review_count,
      xpGained: row.xp_gained,
      levelUpCount: row.level_up_count,
      active: row.active_flag === 1,
    }));
  });
}

export async function readStreak(
  db: AppDatabase,
  today: string,
): Promise<number> {
  return db.read(async (tx) => {
    const rows = await tx.all<{ local_date: string }>(
      'SELECT local_date FROM daily_stat WHERE active_flag = 1 ORDER BY local_date ASC',
    );
    return streakFromDates(
      rows.map((row) => row.local_date),
      today,
    );
  });
}

export async function readTodaySummary(
  db: AppDatabase,
  localDate: string,
): Promise<DailyStat> {
  return db.read(async (tx) => {
    const row = await tx.get<DailyStatRow>(
      'SELECT * FROM daily_stat WHERE local_date = ?',
      [localDate],
    );
    return {
      localDate,
      taskCount: row?.task_count ?? 0,
      reviewCount: row?.review_count ?? 0,
      xpGained: row?.xp_gained ?? 0,
      levelUpCount: row?.level_up_count ?? 0,
      active: (row?.active_flag ?? 0) === 1,
    };
  });
}
