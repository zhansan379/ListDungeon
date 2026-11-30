import { describe, expect, it } from 'vitest';
import { BUILTIN_CATEGORIES, BUILTIN_DECKS } from '../src/data/builtinDecks';

describe('builtin deck catalog', () => {
  it('keeps every deck inside a known category and subcategory', () => {
    for (const deck of BUILTIN_DECKS) {
      const category = BUILTIN_CATEGORIES.find(
        (item) => item.key === deck.category,
      );
      expect(category, deck.name).toBeTruthy();
      expect(
        category?.subs.some((sub) => sub.key === deck.subcategory),
        deck.name,
      ).toBe(true);
      expect(deck.cards.length).toBeGreaterThan(0);
      for (const card of deck.cards) {
        expect(card.front.trim()).not.toBe('');
        expect(card.back.trim()).not.toBe('');
      }
    }
  });
});
