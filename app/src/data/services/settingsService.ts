import type { RawSql } from '../driver';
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

async function readNumber(
  tx: RawSql,
  key: string,
  fallback: number,
): Promise<number> {
  const row = await tx.get<{ value: string }>(
    'SELECT value FROM meta WHERE key = ?',
    [key],
  );
  const parsed = Number(row?.value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

async function readFlag(
  tx: RawSql,
  key: string,
  fallback: boolean,
): Promise<boolean> {
  const row = await tx.get<{ value: string }>(
    'SELECT value FROM meta WHERE key = ?',
    [key],
  );
  if (!row) return fallback;
  return row.value === '1' || row.value === 'true';
}

export async function readSettings(db: AppDatabase): Promise<AppSettings> {
  return db.read(async (tx) => ({
    dailyNewLimit: await readNumber(tx, 'new_card_daily_limit', 10),
    reviewDailyLimit: await readNumber(tx, 'review_daily_limit', 100),
    newCountsInReviewLimit: await readFlag(
      tx,
      'new_card_counts_in_review_limit',
      true,
    ),
    targetRetention: await readNumber(tx, 'target_retention', 0.9),
  }));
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
