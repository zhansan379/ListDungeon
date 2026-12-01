import { describe, expect, it } from 'vitest';
import { MOCK_ENABLED } from '../src/mock/config';
import { maybeSeedMockData } from '../src/mock/seed';
import { listDeckSummaries } from '../src/data/services/skillService';
import { T0, openTestDb } from './helpers/testDb';

describe('mock seed', () => {
  it.skipIf(!MOCK_ENABLED)('writes tasks but no card decks', async () => {
    const { db } = await openTestDb();
    await maybeSeedMockData(db);

    const tasks = await db.read((tx) =>
      tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM task'),
    );
    expect(Number(tasks?.n ?? 0)).toBeGreaterThan(0);

    // 技能系与卡片不再预置，避免和真实牌组混在一起
    expect(await listDeckSummaries(db, T0)).toHaveLength(0);
    const cards = await db.read((tx) =>
      tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM card'),
    );
    expect(Number(cards?.n ?? 0)).toBe(0);
  });
});
