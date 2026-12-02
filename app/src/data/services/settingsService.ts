import type { AppDatabase } from '../sqlite/appDatabase';

export interface AppSettings {
  /** 每日新学上限（卡/天） */
  dailyNewLimit: number;
  /** 每日复习上限（卡/天） */
  reviewDailyLimit: number;
  /** 新学是否计入每日复习上限 */
  newCountsInReviewLimit: boolean;
  targetRetention: number;
}

export type SettingKey =
  | 'new_card_daily_limit'
  | 'review_daily_limit'
  | 'new_card_counts_in_review_limit'
  | 'target_retention';

export type SettingValue = number | boolean;

/** 四个设置一次读完，避免每次 onShow 四次 SQL 往返。 */
export async function readSettings(db: AppDatabase): Promise<AppSettings> {
  return db.read(async (tx) => {
    const rows = await tx.all<{ key: string; value: string }>(
      `SELECT key, value FROM meta WHERE key IN (?,?,?,?)`,
      [
        'new_card_daily_limit',
        'review_daily_limit',
        'new_card_counts_in_review_limit',
        'target_retention',
      ],
    );
    const values = new Map(rows.map((row) => [row.key, row.value]));

    const number = (key: string, fallback: number): number => {
      const parsed = Number(values.get(key));
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    const flag = (key: string, fallback: boolean): boolean => {
      const value = values.get(key);
      if (value === undefined) return fallback;
      return value === '1' || value === 'true';
    };

    return {
      dailyNewLimit: number('new_card_daily_limit', 10),
      reviewDailyLimit: number('review_daily_limit', 100),
      newCountsInReviewLimit: flag('new_card_counts_in_review_limit', true),
      targetRetention: number('target_retention', 0.9),
    };
  });
}

export async function writeSettings(
  db: AppDatabase,
  patch: Partial<Record<SettingKey, SettingValue>>,
): Promise<void> {
  const entries = Object.entries(patch).filter(
    (entry): entry is [SettingKey, SettingValue] =>
      typeof entry[1] === 'number' || typeof entry[1] === 'boolean',
  );
  if (entries.length === 0) return;

  await db.write(async (tx) => {
    for (const [key, value] of entries) {
      const stored =
        typeof value === 'boolean' ? (value ? '1' : '0') : String(value);
      await tx.exec(
        `INSERT INTO meta(key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [key, stored],
      );
    }
  });
}
