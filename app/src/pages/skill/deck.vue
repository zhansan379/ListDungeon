<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import DragScrollLock from '@/components/DragScrollLock.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import { deleteCard } from '@/data/commands/skillCommands';
import type { DeckRow } from '@/data/rows';
import type { CardWithState } from '@/data/services/skillService';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { useSkillStore } from '@/stores/skill';
import { filterCards, type CardFilterKey } from '@/utils/cardFilter';
import { formatDueLabel } from '@/utils/cardFormat';
import { messageOf } from '@/utils/error';
import { plainFlashcardText } from '@/utils/flashcardMarkdown';

const skill = useSkillStore();
const theme = usePageTheme();
const { deck, deckLevel, chapters, cards, loading, busy, error } =
  storeToRefs(skill);

const deckId = ref('');
const now = ref(Date.now());
const search = ref('');
const activeFilter = ref<CardFilterKey>('all');
const showRename = ref(false);
const deckNameInput = ref('');
const activeSectionKey = ref('');
const showChapter = ref(false);
const chapterMode = ref<'create' | 'rename'>('create');
const editingChapterId = ref('');
const chapterInput = ref('');
const openChapters = ref<Record<string, boolean>>({});
const showDeckSheet = ref(false);
const showCardSheet = ref(false);
const sheetCard = ref<CardWithState | null>(null);
const showChapterSheet = ref(false);
const sheetChapter = ref<DeckRow | null>(null);

const filterOptions: Array<{ key: CardFilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'new', label: '新卡' },
  { key: 'due', label: '到期' },
  { key: 'weak', label: '薄弱' },
  { key: 'favorite', label: '收藏' },
];

const filteredCards = computed(() =>
  filterCards(cards.value, {
    query: search.value,
    filter: activeFilter.value,
    now: now.value,
  }),
);

const filtering = computed(
  () => search.value.trim() !== '' || activeFilter.value !== 'all',
);

interface DeckSection {
  key: string;
  chapter: DeckRow | null;
  name: string;
  cards: CardWithState[];
}

const sections = computed<DeckSection[]>(() => {
  const list = filteredCards.value;
  const result: DeckSection[] = chapters.value.map((chapter) => ({
    key: chapter.id,
    chapter,
    name: chapter.name,
    cards: list.filter((item) => item.card.chapter_id === chapter.id),
  }));

  const unassigned = list.filter((item) => !item.card.chapter_id);
  const showUnassigned =
    unassigned.length > 0 ||
    (chapters.value.length === 0 && cards.value.length > 0 && !filtering.value);
  if (showUnassigned) {
    result.push({
      key: '__unassigned',
      chapter: null,
      name: '未分组',
      cards: unassigned,
    });
  }

  return result.filter(
    (section) => !filtering.value || section.cards.length > 0,
  );
});

const defaultOpenKey = computed(() => sections.value[0]?.key ?? '');

function isChapterOpen(key: string): boolean {
  if (filtering.value) return true;
  return openChapters.value[key] ?? key === defaultOpenKey.value;
}

function toggleChapter(key: string): void {
  openChapters.value = {
    ...openChapters.value,
    [key]: !isChapterOpen(key),
  };
}

const activeSectionCards = computed(
  () =>
    sections.value.find((section) => section.key === activeSectionKey.value)
      ?.cards ?? [],
);

const {
  order: dragOrder,
  draggingId,
  armed,
  rowStyle,
  suppressClick,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onMouseDown,
} = useDragReorder({
  rowSelector: '.drag-row',
  ids: () =>
    filtering.value ? [] : activeSectionCards.value.map((item) => item.card.id),
  gap: 0,
  commit: async (orderedIds) => {
    const section = sections.value.find(
      (item) => item.key === activeSectionKey.value,
    );
    if (!section) return;
    await skill.reorderCardsInSection(section.chapter?.id ?? null, orderedIds);
    activeSectionKey.value = '';
  },
});

function sectionCards(section: {
  key: string;
  cards: CardWithState[];
}): CardWithState[] {
  if (section.key !== activeSectionKey.value || !dragOrder.value) {
    return section.cards;
  }
  const byId = new Map(section.cards.map((item) => [item.card.id, item]));
  return dragOrder.value
    .map((id) => byId.get(id))
    .filter((item): item is CardWithState => Boolean(item));
}

const {
  order: chapterDragOrder,
  draggingId: chapterDraggingId,
  rowStyle: chapterRowStyle,
  suppressClick: suppressChapterClick,
  onTouchStart: onChapterTouchStartRaw,
  onTouchMove: onChapterTouchMove,
  onTouchEnd: onChapterTouchEnd,
  onMouseDown: onChapterMouseDownRaw,
} = useDragReorder({
  rowSelector: '.chapter-drag-row',
  ids: () => (filtering.value ? [] : chapters.value.map((item) => item.id)),
  gap: 0,
  useRectTops: true,
  commit: (orderedIds) => skill.reorderChapterItems(orderedIds),
});

const displaySections = computed<DeckSection[]>(() => {
  const order = chapterDragOrder.value;
  if (!order) return sections.value;
  const byKey = new Map(
    sections.value.map((section) => [section.key, section]),
  );
  const ordered = order
    .map((id) => byKey.get(id))
    .filter((section): section is DeckSection => Boolean(section));
  const unassigned = sections.value.filter((section) => !section.chapter);
  return [...ordered, ...unassigned];
});

function onChapterTouchStart(chapter: DeckRow | null, event: any): void {
  if (!chapter || filtering.value) return;
  onChapterTouchStartRaw(chapter.id, event);
}

function onChapterMouseDown(chapter: DeckRow | null, event: MouseEvent): void {
  if (!chapter || filtering.value) return;
  onChapterMouseDownRaw(chapter.id, event);
}

function onChapterClick(section: DeckSection): void {
  if (suppressChapterClick()) return;
  toggleChapter(section.key);
}

function onCardTouchStart(
  sectionKey: string,
  cardId: string,
  event: any,
): void {
  if (filtering.value) return;
  // 先激活章节，等 350ms 长按确认时该章节已经渲染出来
  activeSectionKey.value = sectionKey;
  onTouchStart(cardId, event);
}

function startCardDragMouse(
  sectionKey: string,
  cardId: string,
  event: MouseEvent,
): void {
  if (filtering.value) return;
  activeSectionKey.value = sectionKey;
  onMouseDown(cardId, event);
}

function onCardClick(cardId: string): void {
  if (suppressClick()) return;
  openCard(cardId);
}

function noop(): void {}

const dueCount = computed(
  () =>
    cards.value.filter(
      (item) =>
        item.state.review_count > 0 &&
        item.state.due_at !== null &&
        item.state.due_at <= now.value,
    ).length,
);

const newCount = computed(
  () =>
    cards.value.filter(
      (item) => item.state.review_count === 0 && item.state.due_at === null,
    ).length,
);

const masteredCount = computed(
  () =>
    cards.value.filter((item) => item.state.last_interval_days >= 30).length,
);

function dueClass(item: CardWithState): Record<string, boolean> {
  return {
    'is-out': item.state.in_study_pool === 0,
    'is-today':
      item.state.in_study_pool === 1 &&
      item.state.review_count > 0 &&
      item.state.due_at !== null &&
      item.state.due_at <= now.value,
  };
}

function openCreateCard(): void {
  uni.navigateTo({
    url: `/pages/skill/card-edit?deckId=${deckId.value}`,
  });
}

function openCard(cardId: string): void {
  uni.navigateTo({ url: `/pages/skill/card?id=${cardId}` });
}

function resetFilters(): void {
  search.value = '';
  activeFilter.value = 'all';
}

function openRename(): void {
  if (!deck.value) return;
  deckNameInput.value = deck.value.name;
  showRename.value = true;
}

async function submitRename(): Promise<void> {
  const renamed = await skill.renameDeck(deckNameInput.value);
  if (renamed) {
    showRename.value = false;
    now.value = Date.now();
  }
}

function askDeleteDeck(): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '删除牌组',
      content: `将删除「${deck.value?.name ?? ''}」和 ${cards.value.length} 张卡片；复习历史与经验保留。`,
      confirmText: '删除',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

async function removeDeckAction(): Promise<void> {
  const confirmed = await askDeleteDeck();
  if (!confirmed) return;
  const removed = await skill.removeDeck();
  if (removed) {
    uni.navigateBack({
      fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
    });
  }
}

function openAddChapter(): void {
  chapterMode.value = 'create';
  editingChapterId.value = '';
  chapterInput.value = '';
  showChapter.value = true;
}

function openRenameChapter(chapter: DeckRow): void {
  chapterMode.value = 'rename';
  editingChapterId.value = chapter.id;
  chapterInput.value = chapter.name;
  showChapter.value = true;
}

async function submitChapter(): Promise<void> {
  const ok =
    chapterMode.value === 'create'
      ? await skill.addChapter(chapterInput.value)
      : await skill.renameChapter(editingChapterId.value, chapterInput.value);
  if (ok) {
    showChapter.value = false;
    chapterInput.value = '';
  }
}

function askDeleteChapter(chapter: DeckRow): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '删除技能分支',
      content: `「${chapter.name}」下的卡片会回到未分组；复习历史与经验保留。`,
      confirmText: '删除',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

async function removeChapter(chapter: DeckRow): Promise<void> {
  const confirmed = await askDeleteChapter(chapter);
  if (!confirmed) return;
  await skill.removeChapter(chapter.id);
}

function openChapterActions(chapter: DeckRow): void {
  sheetChapter.value = chapter;
  showChapterSheet.value = true;
}

function sheetAddCardToChapter(): void {
  const chapter = sheetChapter.value;
  if (!chapter || !deck.value) return;
  showChapterSheet.value = false;
  uni.navigateTo({
    url: `/pages/skill/card-edit?deckId=${deck.value.id}&chapterId=${chapter.id}`,
  });
}

function sheetRenameChapter(): void {
  const chapter = sheetChapter.value;
  if (!chapter) return;
  showChapterSheet.value = false;
  openRenameChapter(chapter);
}

function sheetDeleteChapter(): void {
  const chapter = sheetChapter.value;
  if (!chapter) return;
  showChapterSheet.value = false;
  void removeChapter(chapter);
}

function sheetEditCard(): void {
  const item = sheetCard.value;
  if (!item) return;
  showCardSheet.value = false;
  uni.navigateTo({
    url: `/pages/skill/card-edit?id=${item.card.id}`,
  });
}

function sheetMoveCard(): void {
  const item = sheetCard.value;
  if (!item) return;
  showCardSheet.value = false;
  openCard(item.card.id);
}

function sheetFavoriteCard(): void {
  const item = sheetCard.value;
  if (!item) return;
  showCardSheet.value = false;
  void skill.toggleFavorite(item.card.id);
}

function sheetDeleteCard(): void {
  const item = sheetCard.value;
  if (!item) return;
  showCardSheet.value = false;
  void removeCardAction(item);
}

function openSectionActions(chapter: DeckRow | null): void {
  if (chapter) openChapterActions(chapter);
}

function openDeckActions(): void {
  showDeckSheet.value = true;
}

function sheetRename(): void {
  showDeckSheet.value = false;
  openRename();
}

function sheetAddChapter(): void {
  showDeckSheet.value = false;
  openAddChapter();
}

function sheetDeleteDeck(): void {
  showDeckSheet.value = false;
  void removeDeckAction();
}

function askDeleteCard(item: CardWithState): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '删除卡片',
      content: `「${item.card.front}」会被删除，复习历史保留。`,
      confirmText: '删除',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

async function removeCardAction(item: CardWithState): Promise<void> {
  const confirmed = await askDeleteCard(item);
  if (!confirmed) return;
  try {
    const db = await getDatabase();
    await deleteCard(db, makeCommandContext(), item.card.id);
    if (deck.value) await skill.loadDeck(deck.value.id);
    await skill.loadDecks();
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  }
}

function openCardActions(item: CardWithState): void {
  sheetCard.value = item;
  showCardSheet.value = true;
}

function startReview(): void {
  if (!deck.value) return;
  uni.navigateTo({
    url: `/pages/review/index?deckId=${deck.value.id}&deckName=${encodeURIComponent(deck.value.name)}`,
  });
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

onLoad((options) => {
  const id = typeof options?.id === 'string' ? options.id : '';
  deckId.value = id;
  openChapters.value = {};
});

onShow(() => {
  if (!deckId.value) return;
  void skill.loadDeck(deckId.value).then(() => {
    now.value = Date.now();
  });
});
</script>

<template>
  <view
    class="ld-page deck-page has-fixed-bar"
    :class="[theme.themeClass, { 'drag-active': draggingId }]"
  >
    <DragScrollLock :active="armed" />
    <view class="top-line">
      <text class="back" @click="goBack">← 技能库</text>
      <text class="new-card-link" @click="openCreateCard"
        ><text class="icon-plus-inline">＋</text> 新建卡片</text
      >
    </view>

    <view class="title-row">
      <text class="ld-title">{{ deck?.name ?? '技能系' }}</text>
      <text v-if="deckLevel" class="deck-level">Lv.{{ deckLevel.level }}</text>
      <text class="pen" @click="openRename">✎</text>
      <text class="title-menu" @click="openDeckActions">⋯</text>
    </view>

    <view class="stats">
      <view class="stat">
        <text class="stat-num is-danger">{{ dueCount }}</text>
        <text class="stat-label">到期</text>
      </view>
      <view class="stat">
        <text class="stat-num">{{ newCount }}</text>
        <text class="stat-label">未学</text>
      </view>
      <view class="stat">
        <text class="stat-num">{{ masteredCount }}</text>
        <text class="stat-label">掌握</text>
      </view>
      <view class="stat">
        <text class="stat-num">{{ cards.length }}</text>
        <text class="stat-label">总卡</text>
      </view>
    </view>

    <view class="search-row">
      <input
        v-model="search"
        class="search-input"
        placeholder="搜索题面或答案"
        :maxlength="60"
      />
    </view>

    <view class="filter-row">
      <view
        v-for="option in filterOptions"
        :key="option.key"
        class="filter-chip"
        :class="{ 'is-active': activeFilter === option.key }"
        @click="activeFilter = option.key"
      >
        <text class="filter-label">{{ option.label }}</text>
      </view>
    </view>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="skill.loadDeck(deckId)"
        >重试</PixelButton
      >
    </view>

    <view v-if="loading && cards.length === 0" class="empty">
      正在加载卡片…
    </view>

    <view v-else class="card-list">
      <view
        v-for="section in displaySections"
        :key="section.key"
        class="chapter-section"
        :class="{
          'is-dragging': chapterDraggingId === section.chapter?.id,
        }"
        :style="chapterRowStyle(section.chapter?.id ?? '')"
      >
        <view
          class="chapter-head"
          :class="{ 'chapter-drag-row': Boolean(section.chapter) }"
          @click="onChapterClick(section)"
          @touchstart="onChapterTouchStart(section.chapter, $event)"
          @touchmove="onChapterTouchMove($event)"
          @touchend="onChapterTouchEnd"
          @touchcancel="onChapterTouchEnd"
          @mousedown="onChapterMouseDown(section.chapter, $event)"
        >
          <text class="caret">{{
            isChapterOpen(section.key) ? '⌄' : '›'
          }}</text>
          <text class="chapter-name">{{ section.name }}</text>
          <text class="chapter-count">{{ section.cards.length }}</text>
          <text
            v-if="section.chapter"
            class="chapter-menu"
            @click.stop="openSectionActions(section.chapter)"
            @longpress.stop.prevent="noop"
            @touchstart.stop="noop"
            @mousedown.stop="noop"
          >
            ⋯
          </text>
        </view>

        <template v-if="isChapterOpen(section.key)">
          <view
            v-for="item in sectionCards(section)"
            :key="item.card.id"
            class="card-row"
            :class="{
              'drag-row': activeSectionKey === section.key,
              'is-dragging': draggingId === item.card.id,
            }"
            :style="rowStyle(item.card.id)"
            @click="onCardClick(item.card.id)"
            @touchstart="onCardTouchStart(section.key, item.card.id, $event)"
            @touchmove="onTouchMove($event)"
            @touchend="onTouchEnd"
            @touchcancel="onTouchEnd"
            @mousedown="startCardDragMouse(section.key, item.card.id, $event)"
          >
            <view class="card-main">
              <text class="card-front">{{
                plainFlashcardText(item.card.front)
              }}</text>
              <text class="card-back">{{
                plainFlashcardText(item.card.back)
              }}</text>
              <text class="card-meta" :class="dueClass(item)">
                {{
                  item.state.in_study_pool === 0
                    ? '未加入学习'
                    : formatDueLabel(item.state, now)
                }}
              </text>
            </view>

            <view class="card-side">
              <view class="card-side-top">
                <text
                  class="card-star"
                  :class="{ 'is-on': item.card.is_favorite === 1 }"
                  @click.stop="skill.toggleFavorite(item.card.id)"
                  @longpress.stop.prevent="noop"
                  @touchstart.stop="noop"
                  @mousedown.stop="noop"
                >
                  {{ item.card.is_favorite ? '★' : '☆' }}
                </text>
                <text
                  class="dots"
                  @click.stop="openCardActions(item)"
                  @longpress.stop.prevent="noop"
                  @touchstart.stop="noop"
                  @mousedown.stop="noop"
                  >⋯</text
                >
              </view>
            </view>
          </view>

          <view v-if="section.cards.length === 0" class="empty-small">
            这个分支还没有卡片。
          </view>
        </template>
      </view>

      <view v-if="cards.length === 0" class="empty-small">
        还没有卡片，先添加一张。
      </view>
      <view v-else-if="filteredCards.length === 0" class="empty-small">
        没有匹配的卡片。
        <text class="clear-filter" @click="resetFilters">清除筛选</text>
      </view>
    </view>

    <view class="bottom-bar">
      <PixelButton block @click="startReview">
        {{ dueCount > 0 ? `开始训练 · ${dueCount} 张到期` : '开始训练' }}
      </PixelButton>
    </view>

    <view
      v-if="showDeckSheet"
      class="sheet-mask"
      @click="showDeckSheet = false"
    />
    <view v-if="showDeckSheet" class="sheet">
      <view class="sheet-item" @click="sheetRename">
        <view class="sheet-icon">✎</view>
        <view class="sheet-copy">
          <text class="sheet-title">重命名</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetAddChapter">
        <view class="sheet-icon"><text class="icon-plus-wide">＋</text></view>
        <view class="sheet-copy">
          <text class="sheet-title">新增章节</text>
        </view> </view
      ><view class="sheet-item" @click="sheetDeleteDeck">
        <view class="sheet-icon is-danger">⌫</view>
        <view class="sheet-copy">
          <text class="sheet-title is-danger">删除牌组</text>
        </view>
      </view>
    </view>

    <view
      v-if="showCardSheet"
      class="sheet-mask"
      @click="showCardSheet = false"
    />
    <view v-if="showCardSheet" class="sheet">
      <view class="sheet-item" @click="sheetEditCard">
        <view class="sheet-icon">✎</view>
        <view class="sheet-copy">
          <text class="sheet-title">编辑卡片</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetMoveCard">
        <view class="sheet-icon">⇄</view>
        <view class="sheet-copy">
          <text class="sheet-title">移动分支</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetFavoriteCard">
        <view class="sheet-icon">★</view>
        <view class="sheet-copy">
          <text class="sheet-title">{{
            sheetCard?.card.is_favorite ? '取消收藏' : '收藏卡片'
          }}</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetDeleteCard">
        <view class="sheet-icon is-danger">⌫</view>
        <view class="sheet-copy">
          <text class="sheet-title is-danger">删除卡片</text>
        </view>
      </view>
    </view>

    <view
      v-if="showChapterSheet"
      class="sheet-mask"
      @click="showChapterSheet = false"
    />
    <view v-if="showChapterSheet" class="sheet">
      <view class="sheet-item" @click="sheetAddCardToChapter">
        <view class="sheet-icon">＋</view>
        <view class="sheet-copy">
          <text class="sheet-title">新增卡片</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetRenameChapter">
        <view class="sheet-icon">✎</view>
        <view class="sheet-copy">
          <text class="sheet-title">重命名章节</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetDeleteChapter">
        <view class="sheet-icon is-danger">⌫</view>
        <view class="sheet-copy">
          <text class="sheet-title is-danger">删除章节</text>
        </view>
      </view>
    </view>

    <PixelModal
      :visible="showChapter"
      :title="chapterMode === 'create' ? '新增技能分支' : '重命名分支'"
      @close="showChapter = false"
    >
      <input
        v-model="chapterInput"
        class="pixel-input"
        placeholder="分支名称，例如：第一章"
        :maxlength="30"
        confirm-type="done"
        @confirm="submitChapter"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showChapter = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!chapterInput.trim() || busy"
          @click="submitChapter"
        >
          保存
        </PixelButton>
      </view>
    </PixelModal>

    <PixelModal
      :visible="showRename"
      title="编辑牌组名称"
      @close="showRename = false"
    >
      <input
        v-model="deckNameInput"
        class="pixel-input"
        placeholder="牌组名称"
        :maxlength="30"
        confirm-type="done"
        @confirm="submitRename"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showRename = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!deckNameInput.trim() || busy"
          @click="submitRename"
        >
          保存
        </PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.deck-page {
  padding-bottom: 110px;
}

.deck-page .bottom-bar {
  bottom: 0;
  z-index: 60;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.title-row .ld-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.deck-level {
  flex-shrink: 0;
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 700;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.pen {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  font-size: 12px;
  color: var(--ld-text-soft);
  border: 1px solid var(--ld-line);
}

.title-menu {
  flex-shrink: 0;
  margin-left: auto;
  padding: 0 4px;
  font-size: 18px;
  line-height: 1;
  color: var(--ld-text-soft);
}

.new-card-link {
  font-size: 11px;
  font-weight: 600;
  color: var(--ld-accent-deep);
}

.stats {
  display: flex;
  gap: 6px;
  margin-top: 12px;
}

.stat {
  flex: 1;
  padding: 7px 0 6px;
  text-align: center;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.stat-num {
  display: block;
  font-size: 18px;
  line-height: 1.1;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.stat-num.is-danger {
  color: var(--ld-danger-text);
}

.stat-label {
  display: block;
  margin-top: 2px;
  font-size: 9px;
  line-height: 1.4;
  color: var(--ld-muted);
}

.search-row {
  margin-top: 12px;
}

.search-input {
  height: 40px;
  padding: 0 11px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 12px;
  color: var(--ld-ink);
  box-sizing: border-box;
}

.search-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 12px;
  color: var(--ld-ink);
  background-color: transparent;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  margin-top: 8px;
}

.filter-chip {
  padding: 4px 9px;
  margin: 0 6px 6px 0;
  background-color: var(--ld-panel);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.filter-chip.is-active {
  color: var(--ld-accent-deep);
  font-weight: 600;
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
  box-shadow: inset 0 0 0 1px var(--ld-accent);
}

.filter-label {
  font-size: 10.5px;
  color: var(--ld-ink);
}

.card-list {
  margin-top: 4px;
}

.chapter-section {
  margin-top: 12px;
}

.chapter-section.is-dragging {
  position: relative;
  z-index: 5;
  opacity: 0.96;
}

.chapter-drag-row {
  cursor: grab;
}

.chapter-head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.caret {
  width: 12px;
  font-size: 11px;
  line-height: 1;
  color: var(--ld-muted);
}

.chapter-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.chapter-count {
  font-size: 10px;
  color: var(--ld-muted);
}

.chapter-menu {
  padding: 0 4px;
  font-size: 15px;
  line-height: 1;
  color: var(--ld-accent);
}

.card-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 0 9px;
  border-bottom: 1px dashed var(--ld-line);
}

.card-main {
  flex: 1;
  min-width: 0;
}

.card-front {
  display: block;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.45;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.card-back {
  display: -webkit-box;
  margin-top: 3px;
  overflow: hidden;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--ld-muted);
  word-break: break-word;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.card-meta {
  display: block;
  margin-top: 4px;
  font-size: 9.5px;
  line-height: 1.4;
  color: var(--ld-muted);
}

.card-meta.is-today {
  font-weight: 600;
  color: var(--ld-danger-text);
}

.card-meta.is-out {
  color: var(--ld-faint);
}

.card-side {
  flex-shrink: 0;
  margin-left: 2px;
}

.card-side-top {
  display: flex;
  align-items: center;
}

.card-star {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  font-size: 14px;
  line-height: 1;
  color: var(--ld-faint);
}

.card-star.is-on {
  color: var(--ld-warn);
}

.dots {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  font-size: 14px;
  line-height: 1;
  color: var(--ld-muted);
}

.card-row.is-dragging {
  position: relative;
  z-index: 20;
  padding-right: 8px;
  padding-left: 8px;
  background-color: var(--ld-panel);
  border-bottom-color: transparent;
  border-radius: var(--ld-radius);
  box-shadow: var(--ld-drag-shadow);
}

.empty,
.empty-small {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}

.clear-filter {
  display: block;
  margin-top: 6px;
  font-size: 11px;
  color: var(--ld-accent);
}

.field-label {
  display: block;
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--ld-text-soft);
}

.chapter-chips {
  display: flex;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.chapter-chip {
  padding: 5px 9px;
  margin: 0 6px 6px 0;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.chapter-chip.is-active {
  background-color: var(--ld-accent-soft);
  box-shadow: inset 0 0 0 2px var(--ld-accent);
}

.chapter-chip-label {
  font-size: 11px;
  color: var(--ld-ink);
}

.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 70;
  background-color: var(--ld-mask);
}

.sheet {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 80;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 12px 16px calc(16px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
}

.sheet-item {
  display: flex;
  align-items: center;
  padding: 12px 4px;
  border-bottom: 1px dashed var(--ld-line);
}

.sheet-item:last-child {
  border-bottom: 0;
}

.sheet-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  margin-right: 12px;
  font-size: 20px;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.sheet-icon.is-danger {
  color: var(--ld-danger-text);
  background-color: var(--ld-danger-soft);
  border-color: var(--ld-danger);
}

.sheet-copy {
  display: flex;
  flex-direction: column;
}

.sheet-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-ink);
}

.sheet-title.is-danger {
  color: var(--ld-danger-text);
}

.pixel-input {
  height: 44px;
  padding: 0 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 14px;
  color: var(--ld-ink);
}

.pixel-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 14px;
  color: var(--ld-ink);
  background-color: transparent;
}

.pixel-textarea {
  width: 100%;
  min-height: 84px;
  margin-bottom: 10px;
  padding: 10px 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 13px;
  line-height: 1.5;
  color: var(--ld-ink);
  box-sizing: border-box;
}

.pixel-textarea :deep(textarea) {
  width: 100%;
  height: 100%;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ld-ink);
  background-color: transparent;
}

.modal-actions {
  display: flex;
}
</style>
