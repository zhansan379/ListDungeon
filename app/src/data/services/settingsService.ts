import type { RawSql } from '../driver';
import type { AppDatabase } from '../sqlite/appDatabase';

export interface AppSettings {
  newCardDailyLimit: number;
  reviewRoundLimit: number;
  targetRetention: number;
}

export type SettingKey =
  | 'new_card_daily_limit'
  | 'review_round_limit'
  | 'target_retention';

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

export async function readSettings(db: AppDatabase): Promise<AppSettings> {
  return db.read(async (tx) => ({
    newCardDailyLimit: await readNumber(tx, 'new_card_daily_limit', 10),
    reviewRoundLimit: await readNumber(tx, 'review_round_limit', 20),
    targetRetention: await readNumber(tx, 'target_retention', 0.9),
  }));
}

export async function writeSettings(
  db: AppDatabase,
  patch: Partial<Record<SettingKey, number>>,
): Promise<void> {
  const entries = Object.entries(patch).filter(
    (entry): entry is [SettingKey, number] => typeof entry[1] === 'number',
  );
  if (entries.length === 0) return;

  await db.write(async (tx) => {
    for (const [key, value] of entries) {
      await tx.exec(
        `INSERT INTO meta(key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [key, String(value)],
      );
    }
  });
}
