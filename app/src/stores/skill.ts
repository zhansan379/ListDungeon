import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  createCard,
  createDeck,
  createDeckFromBuiltin,
  createDeckGroup,
  deleteChapter,
  deleteDeck,
  deleteDeckGroup,
  moveDeckToGroup,
  renameDeckGroup,
  reorderCards,
  reorderChapters,
  reorderDeckGroups,
  reorderDecks,
  setCardsStudyPool as setCardsStudyPoolCommand,
  setDeckBuiltinSource,
  toggleCardFavorite,
  updateDeck,
} from '@/data/commands/skillCommands';
import type { DeckGroupRow, DeckRow } from '@/data/rows';
import type { LevelInfo } from '@/domain/types';
import type { BuiltinDeck } from '@/data/builtinDecks';
import { BUILTIN_DECK_META } from '@/data/builtinDeckMeta';
import {
  getDeckDetail,
  listDeckGroups,
  listDeckSummaries,
  type CardWithState,
  type DeckSummary,
} from '@/data/services/skillService';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { currentUiText } from '@/platform/uiPrefs';
import { messageOf } from '@/utils/error';

/** 旧版本内置技能系没有 builtin_id，只回填一次，避免长期按名称猜测。 */
let builtinBackfillChecked = false;

/** 短时间内在 tab 之间来回切时复用技能库数据。 */
const SHOW_REFRESH_MS = 20_000;

export const useSkillStore = defineStore('skill', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const decks = ref<DeckSummary[]>([]);
  const groups = ref<DeckGroupRow[]>([]);
  const deck = ref<DeckRow | null>(null);
  const deckXP = ref(0);
  const deckLevel = ref<LevelInfo | null>(null);
  const chapters = ref<DeckRow[]>([]);
  const cards = ref<CardWithState[]>([]);
  const loading = ref(false);
  const busy = ref(false);
  const error = ref('');
  let loaded = false;
  let refreshedAt = 0;

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) db.value = await getDatabase();
    return db.value;
  }

  async function backfillBuiltinSources(database: AppDatabase): Promise<void> {
    if (builtinBackfillChecked) return;
    builtinBackfillChecked = true;
    try {
      const done = await database.read((tx) =>
        tx.get<{ value: string }>(
          "SELECT value FROM meta WHERE key = 'builtin_source_backfill_v1'",
        ),
      );
      if (done?.value === '1') return;

      for (const item of BUILTIN_DECK_META) {
        const row = await database.read((tx) =>
          tx.get<{ id: string }>(
            `SELECT id FROM deck
             WHERE parent_id IS NULL AND deleted_at IS NULL
               AND builtin_id IS NULL AND name = ?
             ORDER BY created_at ASC
             LIMIT 1`,
            [item.name],
          ),
        );
        if (!row?.id) continue;
        await setDeckBuiltinSource(database, makeCommandContext(), {
          deckId: row.id,
          builtinId: item.id,
          builtinVersion: item.version ?? 1,
        });
      }

      await database.write(async (tx) => {
        await tx.exec(
          `INSERT INTO meta(key, value) VALUES ('builtin_source_backfill_v1', '1')
           ON CONFLICT(key) DO UPDATE SET value = '1'`,
        );
      });
    } catch {
      // 回填失败不阻塞技能库加载，下次启动再试
      builtinBackfillChecked = false;
    }
  }

  async function loadDecks(
    options: { skipIfFresh?: boolean } = {},
  ): Promise<void> {
    if (
      options.skipIfFresh &&
      loaded &&
      Date.now() - refreshedAt < SHOW_REFRESH_MS
    ) {
      return;
    }
    loading.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await backfillBuiltinSources(database);
      decks.value = await listDeckSummaries(database, Date.now());
      groups.value = await listDeckGroups(database);
      loaded = true;
      refreshedAt = Date.now();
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

  async function addGroup(name: string): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const group = await createDeckGroup(database, makeCommandContext(), {
        name: trimmed,
      });
      await loadDecks();
      return group.id;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return null;
    } finally {
      busy.value = false;
    }
  }

  async function renameGroup(groupId: string, name: string): Promise<boolean> {
    const trimmed = name.trim();
    if (!trimmed) return false;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await renameDeckGroup(database, makeCommandContext(), {
        groupId,
        name: trimmed,
      });
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function removeGroup(groupId: string): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await deleteDeckGroup(database, makeCommandContext(), groupId);
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function moveDeckIntoGroup(
    deckId: string,
    groupId: string | null,
  ): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await moveDeckToGroup(database, makeCommandContext(), {
        deckId,
        groupId,
      });
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function reorderGroupItems(orderedIds: string[]): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await reorderDeckGroups(database, makeCommandContext(), orderedIds);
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
    name = currentUiText().unnamedDeck,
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

  async function findBuiltinDeckId(item: BuiltinDeck): Promise<string | null> {
    const database = await ensureDb();
    await backfillBuiltinSources(database);
    const bySource = await database.read((tx) =>
      tx.get<{ id: string }>(
        `SELECT id FROM deck
         WHERE parent_id IS NULL AND deleted_at IS NULL AND builtin_id = ?
         ORDER BY created_at ASC
         LIMIT 1`,
        [item.id],
      ),
    );
    return bySource?.id ?? null;
  }

  async function addBuiltinDeck(
    item: BuiltinDeck,
    options: { allowDuplicate?: boolean } = {},
  ): Promise<string | null> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();

      if (!options.allowDuplicate) {
        const existing = await findBuiltinDeckId(item);
        if (existing) {
          await loadDecks();
          return existing;
        }
      }

      let name = item.name;
      if (options.allowDuplicate) {
        const rows = await database.read((tx) =>
          tx.all<{ name: string }>(
            `SELECT name FROM deck
             WHERE parent_id IS NULL AND deleted_at IS NULL`,
          ),
        );
        const names = new Set(rows.map((row) => row.name));
        const base = currentUiText().copyName(item.name);
        let name = base;
        let suffix = 2;
        while (names.has(name)) {
          name = `${base} ${suffix}`;
          suffix += 1;
        }
      }

      const deck = await createDeckFromBuiltin(
        database,
        makeCommandContext(),
        item,
        { name, version: item.version ?? 1 },
      );
      await loadDecks();
      return deck.id;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return null;
    } finally {
      busy.value = false;
    }
  }

  async function syncBuiltinDeck(
    deckId: string,
    item: BuiltinDeck,
  ): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const deck = await database.read((tx) =>
        tx.get<DeckRow>(
          'SELECT * FROM deck WHERE id = ? AND deleted_at IS NULL',
          [deckId],
        ),
      );
      if (!deck) return false;

      const existingCards = await database.read((tx) =>
        tx.all<{ front: string; back: string }>(
          'SELECT front, back FROM card WHERE deck_id = ? AND deleted_at IS NULL',
          [deckId],
        ),
      );
      const keys = new Set(
        existingCards.map((card) => `${card.front}\u0000${card.back}`),
      );

      const chapterRows = await database.read((tx) =>
        tx.all<DeckRow>(
          `SELECT * FROM deck
           WHERE parent_id = ? AND deleted_at IS NULL
           ORDER BY sort_order ASC, created_at ASC, rowid ASC`,
          [deckId],
        ),
      );
      const chapterIds = new Map<string, string>(
        chapterRows.map((chapter) => [chapter.name, chapter.id]),
      );

      for (const card of item.cards) {
        const key = `${card.front}\u0000${card.back}`;
        if (keys.has(key)) continue;

        const chapterName = card.chapter?.trim() ?? '';
        let chapterId: string | null = null;
        if (chapterName) {
          const cached = chapterIds.get(chapterName);
          if (cached) {
            chapterId = cached;
          } else {
            const chapter = await createDeck(database, makeCommandContext(), {
              name: chapterName,
              parentId: deckId,
            });
            chapterIds.set(chapterName, chapter.id);
            chapterId = chapter.id;
          }
        }

        await createCard(database, makeCommandContext(), {
          deckId,
          chapterId,
          front: card.front,
          back: card.back,
        });
        keys.add(key);
      }

      await setDeckBuiltinSource(database, makeCommandContext(), {
        deckId,
        builtinId: item.id,
        builtinVersion: item.version ?? 1,
      });
      await loadDecks();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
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

  return {
    decks,
    groups,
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
    reorderDeckItems,
    reorderCardsInSection,
    reorderChapterItems,
    addGroup,
    renameGroup,
    removeGroup,
    moveDeckIntoGroup,
    reorderGroupItems,
    setCardsStudyPool,
    createEmptyDeck,
    addBuiltinDeck,
    findBuiltinDeckId,
    syncBuiltinDeck,
    renameChapter,
    removeChapter,
    toggleFavorite,
  };
});
