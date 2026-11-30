<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useSkillStore } from '@/stores/skill';
import type { DeckRow } from '@/data/rows';
import type { CardWithState } from '@/data/services/skillService';
import { filterCards, type CardFilterKey } from '@/utils/cardFilter';
import { formatDueLabel } from '@/utils/cardFormat';

const skill = useSkillStore();
const theme = usePageTheme();
const { deck, deckLevel, chapters, cards, loading, busy, error } =
  storeToRefs(skill);

const deckId = ref('');
const now = ref(Date.now());
const showAdd = ref(false);
const front = ref('');
const back = ref('');
const search = ref('');
const activeFilter = ref<CardFilterKey>('all');
const showRename = ref(false);
const deckNameInput = ref('');
const sortMode = ref(false);
const selectedChapterId = ref<string | null>(null);
const showChapter = ref(false);
const chapterMode = ref<'create' | 'rename'>('create');
const editingChapterId = ref('');
const chapterInput = ref('');

const filterOptions: Array<{ key: CardFilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'new', label: '新卡' },
  { key: 'due', label: '到期' },
  { key: 'weak', label: '薄弱' },
  { key: 'mastered', label: '掌握' },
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

const sections = computed<
  Array<{
    key: string;
    chapter: DeckRow | null;
    name: string;
    cards: CardWithState[];
  }>
>(() => {
  const list = filteredCards.value;
  const result: Array<{
    key: string;
    chapter: DeckRow | null;
    name: string;
    cards: CardWithState[];
  }> = chapters.value.map((chapter) => ({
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
  () => cards.value.filter((item) => item.state.review_count === 0).length,
);

const masteredCount = computed(
  () =>
    cards.value.filter((item) => item.state.last_interval_days >= 30).length,
);

function openAdd(): void {
  front.value = '';
  back.value = '';
  selectedChapterId.value = null;
  showAdd.value = true;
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
  uni.showActionSheet({
    itemList: ['重命名', '上移', '下移', '删除'],
    success: (result) => {
      if (result.tapIndex === 0) openRenameChapter(chapter);
      else if (result.tapIndex === 1)
        void skill.moveChapterItem(chapter.id, 'up');
      else if (result.tapIndex === 2)
        void skill.moveChapterItem(chapter.id, 'down');
      else if (result.tapIndex === 3) void removeChapter(chapter);
    },
  });
}

function openSectionActions(chapter: DeckRow | null): void {
  if (chapter) openChapterActions(chapter);
}

async function submitCard(): Promise<void> {
  const ok = await skill.addCard(
    front.value,
    back.value,
    selectedChapterId.value,
  );
  if (ok) {
    showAdd.value = false;
    front.value = '';
    back.value = '';
    now.value = Date.now();
  }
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
});

onShow(() => {
  if (!deckId.value) return;
  void skill.loadDeck(deckId.value).then(() => {
    now.value = Date.now();
  });
});
</script>

<template>
  <view class="ld-page deck-page" :class="theme.themeClass">
    <view class="top-line">
      <text class="back" @click="goBack">← 技能库</text>
      <text class="ld-eyebrow"
        >{{ filteredCards.length }} / {{ cards.length }} 张卡</text
      >
    </view>

    <view class="title-line">
      <text class="ld-title">{{ deck?.name ?? '技能系' }}</text>
      <text v-if="deckLevel" class="deck-level">Lv.{{ deckLevel.level }}</text>
    </view>
    <text class="ld-sub">先回忆，再看答案；诚实评分比全对更重要。</text>

    <view class="deck-actions">
      <text class="deck-action" @click="openRename">编辑名称</text>
      <text class="deck-action" @click="openAddChapter">新增章节</text>
      <text class="deck-action" @click="sortMode = !sortMode">
        {{ sortMode ? '完成排序' : '排序' }}
      </text>
      <text class="deck-action is-danger" @click="removeDeckAction"
        >删除牌组</text
      >
    </view>

    <view class="stats">
      <view class="stat">
        <text class="stat-num">{{ dueCount }}</text>
        <text class="stat-label">到期</text>
      </view>
      <view class="stat">
        <text class="stat-num">{{ newCount }}</text>
        <text class="stat-label">新卡</text>
      </view>
      <view class="stat">
        <text class="stat-num">{{ masteredCount }}</text>
        <text class="stat-label">掌握</text>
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

    <PixelButton :disabled="busy" block @click="startReview">
      开始训练
    </PixelButton>

    <view v-if="loading && cards.length === 0" class="empty">
      正在加载卡片…
    </view>

    <view v-else class="card-list">
      <view
        v-for="section in sections"
        :key="section.key"
        class="chapter-section"
      >
        <view class="chapter-head">
          <text class="chapter-name">{{ section.name }}</text>
          <text class="chapter-count">{{ section.cards.length }}</text>
          <text
            v-if="section.chapter"
            class="chapter-menu"
            @click.stop="openSectionActions(section.chapter)"
          >
            ⋯
          </text>
        </view>

        <view
          v-for="item in section.cards"
          :key="item.card.id"
          class="card-row"
          @click="openCard(item.card.id)"
        >
          <view class="card-main">
            <text class="card-front">{{ item.card.front }}</text>
            <text class="card-back">{{ item.card.back }}</text>
          </view>
          <view class="card-side">
            <view class="card-side-top">
              <text
                class="card-star"
                :class="{ 'is-on': item.card.is_favorite === 1 }"
                @click.stop="skill.toggleFavorite(item.card.id)"
              >
                {{ item.card.is_favorite ? '★' : '☆' }}
              </text>
              <view v-if="sortMode" class="sort-controls">
                <text
                  class="sort-btn"
                  @click.stop="skill.moveCardItem(item.card.id, 'up')"
                >
                  ↑
                </text>
                <text
                  class="sort-btn"
                  @click.stop="skill.moveCardItem(item.card.id, 'down')"
                >
                  ↓
                </text>
              </view>
            </view>
            <text
              class="card-due"
              :class="{ 'is-out': item.state.in_study_pool === 0 }"
              >{{
                item.state.in_study_pool === 0
                  ? '未加入学习'
                  : formatDueLabel(item.state, now)
              }}</text
            >
          </view>
        </view>

        <view v-if="section.cards.length === 0" class="empty-small">
          这个分支还没有卡片。
        </view>
      </view>

      <view v-if="cards.length === 0" class="empty-small">
        还没有卡片，先添加一张。
      </view>
      <view v-else-if="filteredCards.length === 0" class="empty-small">
        没有匹配的卡片。
        <text class="clear-filter" @click="resetFilters">清除筛选</text>
      </view>
    </view>

    <text class="ld-footer">认识 / 模糊 / 忘记，都是有效反馈</text>

    <view class="bottom-bar">
      <PixelButton block @click="openAdd">＋ 新增技能卡</PixelButton>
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

    <PixelModal :visible="showAdd" title="新增技能卡" @close="showAdd = false">
      <text class="field-label">所属分支</text>
      <view class="chapter-chips">
        <view
          class="chapter-chip"
          :class="{ 'is-active': selectedChapterId === null }"
          @click="selectedChapterId = null"
        >
          <text class="chapter-chip-label">未分组</text>
        </view>
        <view
          v-for="chapter in chapters"
          :key="chapter.id"
          class="chapter-chip"
          :class="{ 'is-active': selectedChapterId === chapter.id }"
          @click="selectedChapterId = chapter.id"
        >
          <text class="chapter-chip-label">{{ chapter.name }}</text>
        </view>
      </view>

      <textarea
        v-model="front"
        class="pixel-textarea"
        placeholder="题面：要回忆的内容"
        :maxlength="200"
      />
      <textarea
        v-model="back"
        class="pixel-textarea"
        placeholder="答案：完整解释"
        :maxlength="500"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showAdd = false">取消</PixelButton>
        <PixelButton
          :disabled="!front.trim() || !back.trim() || busy"
          @click="submitCard"
        >
          保存卡片
        </PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.deck-page {
  padding-bottom: 120px;
}

.title-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.deck-level {
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 700;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.deck-actions {
  display: flex;
  margin-top: 8px;
}

.deck-action {
  margin-right: 16px;
  font-size: 11px;
  color: var(--ld-accent);
}

.deck-action.is-danger {
  color: var(--ld-danger-text);
}

.card-star {
  display: block;
  margin-bottom: 2px;
  font-size: 16px;
  line-height: 1;
  color: var(--ld-faint);
}

.card-star.is-on {
  color: var(--ld-warn);
}

.stats {
  display: flex;
  margin-top: 16px;
  margin-bottom: 14px;
}

.search-row {
  margin-top: 14px;
}

.search-input {
  min-height: 44px;
  padding: 8px 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 13px;
  color: var(--ld-ink);
  box-sizing: border-box;
}

.search-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 13px;
  color: var(--ld-ink);
  background-color: transparent;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  margin-top: 8px;
}

.filter-chip {
  padding: 6px 10px;
  margin: 0 6px 6px 0;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.filter-chip.is-active {
  background-color: var(--ld-accent-soft);
  box-shadow: inset 0 0 0 2px var(--ld-accent);
}

.filter-label {
  font-size: 11px;
  color: var(--ld-ink);
}

.card-list {
  margin-top: 14px;
}

.chapter-section {
  margin-top: 16px;
}

.chapter-head {
  display: flex;
  align-items: center;
  padding: 6px 0;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.chapter-name {
  flex: 1;
  font-size: 13px;
  font-weight: 700;
  color: var(--ld-ink);
}

.chapter-count {
  margin-right: 10px;
  font-size: 10px;
  color: var(--ld-muted);
}

.chapter-menu {
  padding: 0 4px;
  font-size: 16px;
  line-height: 1;
  color: var(--ld-accent);
}

.field-label {
  display: block;
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--ld-text-soft);
}

.card-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 0;
  border-bottom: 1px dashed var(--ld-line);
}

.card-main {
  flex: 1;
  min-width: 0;
}

.card-front {
  display: block;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.card-back {
  display: -webkit-box;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ld-muted);
  word-break: break-word;
  overflow-wrap: anywhere;
  overflow: hidden;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.card-side {
  flex-shrink: 0;
  margin-left: 10px;
  text-align: right;
}

.card-side-top {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.sort-controls {
  display: flex;
  margin-left: 6px;
}

.sort-btn {
  padding: 0 3px;
  font-size: 12px;
  color: var(--ld-danger-text);
}

.card-level {
  display: block;
  font-size: 12px;
  font-weight: 700;
  color: var(--ld-accent);
}

.card-due {
  display: block;
  margin-top: 3px;
  font-size: 10px;
  color: var(--ld-muted);
}

.card-due.is-out {
  color: var(--ld-faint);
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

.error-box {
  margin: 14px 0;
  padding: 12px;
  background-color: var(--ld-danger-soft);
  border: 2px solid var(--ld-danger);
  border-radius: var(--ld-radius);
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
</style>
