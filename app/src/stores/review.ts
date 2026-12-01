import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  markCardKnown,
  recordReview,
  setCardsStudyPool,
  setCardStudyPool,
  updateCard,
} from '@/data/commands/skillCommands';
import {
  getNewCardsByIds,
  getReviewQueue,
  getReviewRoundLimit,
  listNewCardCandidates,
  type NewCardCandidate,
  type ReviewQueueItem,
} from '@/data/services/reviewQueue';
import { getDeck, getDeckProgress } from '@/data/services/skillService';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { mvpScheduler } from '@/domain/scheduler';
import { localDate } from '@/domain/time';
import type { LevelInfo, MemorySnapshot, Rating } from '@/domain/types';
import { xpForReview } from '@/domain/xp';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { getTimeZone } from '@/platform/device';
import { messageOf } from '@/utils/error';

export interface RatingPreview {
  rating: Rating;
  label: string;
  intervalText: string;
  xpText: string;
}

export interface ReviewSummary {
  total: number;
  newCount: number;
  reviewCount: number;
  good: number;
  hard: number;
  again: number;
  skipped: number;
  markedKnown: number;
  removed: number;
  xp: number;
}

const RATING_LABEL: Record<Rating, string> = {
  again: '忘记',
  hard: '模糊',
  good: '认识',
};

function emptySummary(): ReviewSummary {
  return {
    total: 0,
    newCount: 0,
    reviewCount: 0,
    good: 0,
    hard: 0,
    again: 0,
    skipped: 0,
    markedKnown: 0,
    removed: 0,
    xp: 0,
  };
}

function intervalText(rating: Rating, intervalDays: number): string {
  if (rating === 'again' || intervalDays <= 0) return '10 分钟后';
  return `${intervalDays} 天后`;
}

export const useReviewStore = defineStore('review', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const queue = ref<ReviewQueueItem[]>([]);
  const candidates = ref<NewCardCandidate[]>([]);
  const roundLimit = ref(20);
  const index = ref(0);
  const revealed = ref(false);
  const loading = ref(false);
  const busy = ref(false);
  const started = ref(false);
  const finished = ref(false);
  const empty = ref(false);
  const error = ref('');
  const deckId = ref<string | undefined>(undefined);
  const deckName = ref('');
  const deckLevel = ref<LevelInfo | null>(null);
  const stats = ref<ReviewSummary>(emptySummary());
  const toast = ref<{ text: string } | null>(null);
  const levelUp = ref<{
    from: number;
    to: number;
    xp: number;
    source: string;
  } | null>(null);

  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const current = computed(() => queue.value[index.value] ?? null);
  const remainingSlots = computed(() =>
    Math.max(0, roundLimit.value - queue.value.length),
  );
  const progressLabel = computed(() => {
    if (queue.value.length === 0) return '0 / 0';
    return `${Math.min(index.value + 1, queue.value.length)} / ${queue.value.length}`;
  });

  const previews = computed<RatingPreview[]>(() => {
    const item = current.value;
    if (!item) return [];

    const snapshot: MemorySnapshot = {
      lastIntervalDays: item.state.last_interval_days,
      lastRating: (item.state.last_rating as Rating | null) ?? null,
      scheduleId: item.state.schedule_id,
      dueAt: item.state.due_at,
    };
    const now = Date.now();

    return (['again', 'hard', 'good'] as Rating[]).map((rating) => {
      const result = mvpScheduler.schedule({
        rating,
        state: snapshot,
        now,
        newScheduleId: () => 'preview',
      });
      return {
        rating,
        label: RATING_LABEL[rating],
        intervalText: intervalText(rating, result.intervalDays),
        xpText: item.rewarded ? '本周期已结算' : `+${xpForReview()} XP`,
      };
    });
  });

  function showToast(text: string): void {
    toast.value = { text };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.value = null;
    }, 1600);
  }

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) db.value = await getDatabase();
    return db.value;
  }

  async function start(nextDeckId?: string, nextDeckName = ''): Promise<void> {
    loading.value = true;
    error.value = '';
    started.value = true;
    finished.value = false;
    empty.value = false;
    revealed.value = false;
    index.value = 0;
    queue.value = [];
    candidates.value = [];
    stats.value = emptySummary();
    levelUp.value = null;
    deckId.value = nextDeckId;
    deckName.value = nextDeckName;
    deckLevel.value = null;

    try {
      const database = await ensureDb();

      if (nextDeckId) {
        if (!deckName.value) {
          const deck = await getDeck(database, nextDeckId);
          deckName.value = deck?.name ?? '';
        }
        const progress = await getDeckProgress(database, nextDeckId);
        deckLevel.value = progress.deckLevel;
      }

      roundLimit.value = await getReviewRoundLimit(database);
      queue.value = await getReviewQueue(database, {
        now: Date.now(),
        today: localDate(Date.now(), getTimeZone()),
        deckId: nextDeckId,
      });
      empty.value = queue.value.length === 0;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  function reveal(): void {
    if (current.value) revealed.value = true;
  }

  function advance(): void {
    index.value += 1;
    revealed.value = false;
    if (index.value >= queue.value.length) {
      finished.value = true;
    }
  }

  function skip(): void {
    if (!current.value || busy.value) return;
    stats.value.skipped += 1;
    showToast('已跳过闪卡，下一轮仍会出现');
    advance();
  }

  async function markKnown(): Promise<void> {
    const item = current.value;
    if (!item || busy.value) return;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await markCardKnown(database, makeCommandContext(), item.card.id);
      stats.value.markedKnown += 1;
      showToast('已标记熟识，180 天后再见');
      advance();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      busy.value = false;
    }
  }

  async function removeFromStudy(): Promise<void> {
    const item = current.value;
    if (!item || busy.value) return;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await setCardStudyPool(
        database,
        makeCommandContext(),
        item.card.id,
        false,
      );
      stats.value.removed += 1;
      showToast('已移出学习，卡片仍在原技能系');
      advance();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      busy.value = false;
    }
  }

  async function updateCurrentCard(
    front: string,
    back: string,
  ): Promise<boolean> {
    const item = current.value;
    if (!item || busy.value) return false;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const updated = await updateCard(database, makeCommandContext(), {
        cardId: item.card.id,
        front,
        back,
      });
      item.card.front = updated.front;
      item.card.back = updated.back;
      showToast('卡片已保存');
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  function switchDeck(deckId: string | undefined, name: string): Promise<void> {
    return start(deckId, name);
  }

  async function loadCandidates(): Promise<void> {
    try {
      const database = await ensureDb();
      const inQueue = new Set(queue.value.map((item) => item.card.id));
      const items = await listNewCardCandidates(database, {
        deckId: deckId.value || undefined,
      });
      candidates.value = items.filter((item) => !inQueue.has(item.card.id));
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  async function appendNewCards(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) return 0;
    try {
      const database = await ensureDb();
      const items = await getNewCardsByIds(database, ids);
      if (items.length === 0) return 0;
      // 选卡加入本轮的同时加入学习卡池，返回技能系后仍显示已加入。
      await setCardsStudyPool(
        database,
        makeCommandContext(),
        items.map((item) => item.card.id),
        true,
      );
      queue.value = [...queue.value, ...items];
      const appended = new Set(items.map((item) => item.card.id));
      candidates.value = candidates.value.filter(
        (item) => !appended.has(item.card.id),
      );
      empty.value = false;
      finished.value = false;
      revealed.value = false;
      return items.length;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return 0;
    }
  }

  async function rate(rating: Rating): Promise<void> {
    const item = current.value;
    if (!item || busy.value) return;

    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const result = await recordReview(database, makeCommandContext(), {
        cardId: item.card.id,
        rating,
      });

      stats.value.total += 1;
      if (item.isNew) stats.value.newCount += 1;
      else stats.value.reviewCount += 1;
      stats.value[rating] += 1;
      stats.value.xp += result.xp;

      if (result.xp > 0) {
        showToast(`+${result.xp} XP`);
      } else {
        showToast('本周期已结算，不重复计经验');
      }

      if (result.level.level > result.levelBefore.level) {
        const source =
          item.card.front.length > 24
            ? `${item.card.front.slice(0, 24)}…`
            : item.card.front;
        levelUp.value = {
          from: result.levelBefore.level,
          to: result.level.level,
          xp: result.xp,
          source,
        };
      }

      advance();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      busy.value = false;
    }
  }

  function restart(): Promise<void> {
    return start(deckId.value, deckName.value);
  }

  function dismissLevelUp(): void {
    levelUp.value = null;
  }

  return {
    queue,
    candidates,
    roundLimit,
    remainingSlots,
    index,
    current,
    revealed,
    loading,
    busy,
    started,
    finished,
    empty,
    error,
    deckId,
    deckName,
    deckLevel,
    stats,
    toast,
    levelUp,
    progressLabel,
    previews,
    start,
    reveal,
    rate,
    skip,
    markKnown,
    removeFromStudy,
    updateCurrentCard,
    switchDeck,
    loadCandidates,
    appendNewCards,
    restart,
    dismissLevelUp,
  };
});
