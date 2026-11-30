import { levelFromTotalXP } from '../../domain/level';
import { streakFromDates } from '../../domain/stats';
import { DAY_MS, shiftLocalDate } from '../../domain/time';
import type { DailyStat, LevelInfo } from '../../domain/types';
import { totalXP } from '../commands/common';
import type { DailyStatRow } from '../rows';
import type { AppDatabase } from '../sqlite/appDatabase';

export interface GrowthSnapshot {
  level: LevelInfo;
  today: DailyStat;
  streak: number;
  activeDays: number;
  totalUpgrades: number;
  dueToday: number;
  dueNext7: number;
  source: { task: number; review: number; other: number };
  /** 下标即技能等级 0..5 */
  mastery: number[];
  days: DailyStat[];
}

function emptyStat(localDate: string): DailyStat {
  return {
    localDate,
    taskCount: 0,
    reviewCount: 0,
    xpGained: 0,
    levelUpCount: 0,
    active: false,
  };
}

export async function readGrowth(
  db: AppDatabase,
  options: { today: string; now: number; days?: number },
): Promise<GrowthSnapshot> {
  const days = options.days ?? 30;
  const start = shiftLocalDate(options.today, -(days - 1));

  return db.read(async (tx) => {
    const total = await totalXP(tx);
    const dailyRows = await tx.all<DailyStatRow>(
      `SELECT * FROM daily_stat
       WHERE local_date >= ? AND local_date <= ?
       ORDER BY local_date ASC`,
      [start, options.today],
    );
    const activeRows = await tx.all<{ local_date: string }>(
      'SELECT local_date FROM daily_stat WHERE active_flag = 1 ORDER BY local_date ASC',
    );
    const activeDays = await tx.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM daily_stat WHERE active_flag = 1',
    );
    const upgrades = await tx.get<{ n: number }>(
      'SELECT COALESCE(SUM(level_up_count), 0) AS n FROM daily_stat',
    );
    const sources = await tx.all<{ source_type: string; xp: number }>(
      `SELECT source_type, COALESCE(SUM(xp), 0) AS xp
       FROM action_event GROUP BY source_type`,
    );
    const masteryRows = await tx.all<{ bucket: number; n: number }>(
      `SELECT
         CASE
           WHEN review_count = 0 AND due_at IS NULL THEN 0
           WHEN last_interval_days < 3 THEN 1
           WHEN last_interval_days < 7 THEN 2
           WHEN last_interval_days < 14 THEN 3
           WHEN last_interval_days < 30 THEN 4
           ELSE 5
         END AS bucket,
         COUNT(*) AS n
       FROM memory_state
       WHERE in_study_pool = 1
       GROUP BY bucket`,
    );
    const due = await tx.get<{ due_now: number; due_7: number }>(
      `SELECT
         (SELECT COUNT(*) FROM memory_state
            WHERE due_at IS NOT NULL AND due_at <= ?) AS due_now,
         (SELECT COUNT(*) FROM memory_state
            WHERE due_at IS NOT NULL AND due_at <= ?) AS due_7`,
      [options.now, options.now + 7 * DAY_MS],
    );

    const byDate = new Map<string, DailyStat>();
    for (const row of dailyRows) {
      byDate.set(row.local_date, {
        localDate: row.local_date,
        taskCount: row.task_count,
        reviewCount: row.review_count,
        xpGained: row.xp_gained,
        levelUpCount: row.level_up_count,
        active: row.active_flag === 1,
      });
    }

    const series: DailyStat[] = [];
    for (let index = 0; index < days; index += 1) {
      const date = shiftLocalDate(start, index);
      series.push(byDate.get(date) ?? emptyStat(date));
    }

    const source = { task: 0, review: 0, other: 0 };
    for (const row of sources) {
      const xp = Number(row.xp) || 0;
      if (row.source_type === 'task') source.task += xp;
      else if (row.source_type === 'review') source.review += xp;
      else source.other += xp;
    }

    const mastery = [0, 0, 0, 0, 0, 0];
    for (const row of masteryRows) {
      const bucket = Math.min(5, Math.max(0, Number(row.bucket)));
      mastery[bucket] = (mastery[bucket] ?? 0) + Number(row.n);
    }

    return {
      level: levelFromTotalXP(total),
      today: byDate.get(options.today) ?? emptyStat(options.today),
      streak: streakFromDates(
        activeRows.map((row) => row.local_date),
        options.today,
      ),
      activeDays: Number(activeDays?.n ?? 0),
      totalUpgrades: Number(upgrades?.n ?? 0),
      dueToday: Number(due?.due_now ?? 0),
      dueNext7: Number(due?.due_7 ?? 0),
      source,
      mastery,
      days: series,
    };
  });
}
