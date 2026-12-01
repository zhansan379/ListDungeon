import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  createCard,
  createDeck,
  deleteChapter,
  deleteDeck,
  moveCard,
  moveChapter,
  moveDeck,
  reorderCards,
  reorderChapters,
  reorderDecks,
  setCardsStudyPool as setCardsStudyPoolCommand,
  toggleCardFavorite,
  updateDeck,
  type MoveDirection,
} from '@/data/commands/skillCommands';
import type { DeckRow } from '@/data/rows';
import type { LevelInfo } from '@/domain/types';
import {
  getDeckDetail,
  listDeckSummaries,
  type CardWithState,
  type DeckSummary,
} from '@/data/services/skillService';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { messageOf } from '@/utils/error';

export const useSkillStore = defineStore('skill', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const decks = ref<DeckSummary[]>([]);
  const deck = ref<DeckRow | null>(null);
  const deckXP = ref(0);
  const deckLevel = ref<LevelInfo | null>(null);
  const chapters = ref<DeckRow[]>([]);
  const cards = ref<CardWithState[]>([]);
  const loading = ref(false);
  const busy = ref(false);
  const error = ref('');

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) db.value = await getDatabase();
    return db.value;
  }

  async function loadDecks(): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      decks.value = await listDeckSummaries(database, Date.now());
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  async function loadDeck(deckId: string): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const detail = await getDeckDetail(database, deckId);
      if (!detail) throw new Error('DECK_NOT_FOUND');
      deck.value = detail.deck;
      deckXP.value = detail.deckXP;
      deckLevel.value = detail.deckLevel;
      chapters.value = detail.chapters;
      cards.value = detail.cards;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  async function addDeck(name: string): Promise<boolean> {
    const trimmed = name.trim();
    if (!trimmed) return false;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await createDeck(database, makeCommandContext(), { name: trimmed });
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function addCard(
    front: string,
    back: string,
    chapterId: string | null = null,
  ): Promise<boolean> {
    if (!deck.value) return false;
    const trimmedFront = front.trim();
    const trimmedBack = back.trim();
    if (!trimmedFront || !trimmedBack) return false;

    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await createCard(database, makeCommandContext(), {
        deckId: deck.value.id,
        chapterId,
        front: trimmedFront,
        back: trimmedBack,
      });
      await loadDeck(deck.value.id);
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function renameDeck(name: string): Promise<boolean> {
    if (!deck.value) return false;
    const trimmed = name.trim();
    if (!trimmed) return false;

    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await updateDeck(database, makeCommandContext(), {
        deckId: deck.value.id,
        name: trimmed,
      });
      await loadDeck(deck.value.id);
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function removeDeck(): Promise<boolean> {
    if (!deck.value) return false;

    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const removedCards = await deleteDeck(
        database,
        makeCommandContext(),
        deck.value.id,
      );
      deck.value = null;
      deckXP.value = 0;
      deckLevel.value = null;
      cards.value = [];
      await loadDecks();
      return removedCards >= 0;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function renameDeckById(
    deckId: string,
    name: string,
  ): Promise<boolean> {
    const trimmed = name.trim();
    if (!trimmed) return false;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await updateDeck(database, makeCommandContext(), {
        deckId,
        name: trimmed,
      });
      await loadDecks();
      if (deck.value?.id === deckId) await loadDeck(deckId);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function removeDeckById(deckId: string): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const removedCards = await deleteDeck(
        database,
        makeCommandContext(),
        deckId,
      );
      if (deck.value?.id === deckId) {
        deck.value = null;
        cards.value = [];
      }
      await loadDecks();
      return removedCards >= 0;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function moveDeckItem(
    deckId: string,
    direction: MoveDirection,
  ): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const moved = await moveDeck(database, makeCommandContext(), {
        deckId,
        direction,
      });
      if (moved) await loadDecks();
      return moved;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function reorderDeckItems(orderedIds: string[]): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await reorderDecks(database, makeCommandContext(), orderedIds);
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function reorderChapterItems(orderedIds: string[]): Promise<boolean> {
    if (!deck.value) return false;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await reorderChapters(database, makeCommandContext(), orderedIds);
      await loadDeck(deck.value.id);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function createEmptyDeck(
    name = '未命名技能系',
  ): Promise<string | null> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const deck = await createDeck(database, makeCommandContext(), { name });
      await loadDecks();
      return deck.id;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return null;
    } finally {
      busy.value = false;
    }
  }

  async function reorderCardsInSection(
    chapterId: string | null,
    orderedIds: string[],
  ): Promise<boolean> {
    if (!deck.value) return false;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await reorderCards(database, makeCommandContext(), {
        deckId: deck.value.id,
        chapterId,
        orderedIds,
      });
      await loadDeck(deck.value.id);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function setCardsStudyPool(
    cardIds: string[],
    inPool: boolean,
  ): Promise<boolean> {
    if (cardIds.length === 0) return false;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await setCardsStudyPoolCommand(
        database,
        makeCommandContext(),
        cardIds,
        inPool,
      );
      if (deck.value) await loadDeck(deck.value.id);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function toggleFavorite(cardId: string): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await toggleCardFavorite(database, makeCommandContext(), cardId);
      if (deck.value) await loadDeck(deck.value.id);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function addChapter(name: string): Promise<boolean> {
    if (!deck.value) return false;
    const trimmed = name.trim();
    if (!trimmed) return false;

    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await createDeck(database, makeCommandContext(), {
        name: trimmed,
        parentId: deck.value.id,
      });
      await loadDeck(deck.value.id);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function renameChapter(
    chapterId: string,
    name: string,
  ): Promise<boolean> {
    const trimmed = name.trim();
    if (!trimmed) return false;

    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await updateDeck(database, makeCommandContext(), {
        deckId: chapterId,
        name: trimmed,
      });
      if (deck.value) await loadDeck(deck.value.id);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function removeChapter(chapterId: string): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await deleteChapter(database, makeCommandContext(), chapterId);
      if (deck.value) await loadDeck(deck.value.id);
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function moveCardItem(
    cardId: string,
    direction: MoveDirection,
  ): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const moved = await moveCard(database, makeCommandContext(), {
        cardId,
        direction,
      });
      if (moved && deck.value) await loadDeck(deck.value.id);
      return moved;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function moveChapterItem(
    chapterId: string,
    direction: MoveDirection,
  ): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const moved = await moveChapter(database, makeCommandContext(), {
        chapterId,
        direction,
      });
      if (moved && deck.value) await loadDeck(deck.value.id);
      return moved;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  return {
    decks,
    deck,
    deckXP,
    deckLevel,
    chapters,
    cards,
    loading,
    busy,
    error,
    loadDecks,
    loadDeck,
    addDeck,
    addCard,
    addChapter,
    renameDeck,
    removeDeck,
    renameDeckById,
    removeDeckById,
    moveDeckItem,
    reorderDeckItems,
    reorderCardsInSection,
    reorderChapterItems,
    setCardsStudyPool,
    createEmptyDeck,
    renameChapter,
    removeChapter,
    toggleFavorite,
    moveCardItem,
    moveChapterItem,
  };
});
