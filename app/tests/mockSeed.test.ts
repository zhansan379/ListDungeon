import { describe, expect, it } from 'vitest';
import { MOCK_ENABLED } from '../src/mock/config';
import { maybeSeedMockData } from '../src/mock/seed';
import { listDeckSummaries } from '../src/data/services/skillService';
import { T0, openTestDb } from './helpers/testDb';

describe('mock seed', () => {
  it.skipIf(!MOCK_ENABLED)(
    'writes decks, cards and review states',
    async () => {
      const { db } = await openTestDb();
      await maybeSeedMockData(db);

      const decks = await listDeckSummaries(db, T0);
      expect(decks.length).toBeGreaterThanOrEqual(4);
      expect(decks.some((item) => item.cardCount > 0)).toBe(true);

      const cards = await db.read((tx) =>
        tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM card'),
      );
      expect(Number(cards?.n ?? 0)).toBeGreaterThan(0);

      const reviews = await db.read((tx) =>
        tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM review'),
      );
      expect(Number(reviews?.n ?? 0)).toBeGreaterThan(0);
    },
  );
});
