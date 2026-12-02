import { describe, expect, it } from 'vitest';
import {
  readSettings,
  writeSettings,
} from '../src/data/services/settingsService';
import { openTestDb } from './helpers/testDb';

describe('settings', () => {
  it('returns defaults for a fresh database', async () => {
    const { db } = await openTestDb();
    const settings = await readSettings(db);

    expect(settings).toEqual({
      dailyNewLimit: 10,
      reviewDailyLimit: 100,
      newCountsInReviewLimit: true,
      targetRetention: 0.9,
    });
  });

  it('writes learning plan settings', async () => {
    const { db } = await openTestDb();

    await writeSettings(db, {
      new_card_daily_limit: 12,
      review_daily_limit: 150,
      new_card_counts_in_review_limit: false,
      target_retention: 0.85,
    });

    expect(await readSettings(db)).toEqual({
      dailyNewLimit: 12,
      reviewDailyLimit: 150,
      newCountsInReviewLimit: false,
      targetRetention: 0.85,
    });
  });
});
