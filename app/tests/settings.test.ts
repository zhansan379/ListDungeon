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
      newCardDailyLimit: 10,
      reviewRoundLimit: 20,
      targetRetention: 0.9,
    });
  });

  it('writes learning plan settings', async () => {
    const { db } = await openTestDb();

    await writeSettings(db, {
      new_card_daily_limit: 5,
      review_round_limit: 15,
      target_retention: 0.85,
    });

    expect(await readSettings(db)).toEqual({
      newCardDailyLimit: 5,
      reviewRoundLimit: 15,
      targetRetention: 0.85,
    });
  });
});
