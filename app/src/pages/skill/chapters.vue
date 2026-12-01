<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import DragScrollLock from '@/components/DragScrollLock.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import type { DeckRow } from '@/data/rows';
import { useSkillStore } from '@/stores/skill';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const skill = useSkillStore();
const { deck, chapters, cards, loading, busy, error } = storeToRefs(skill);

const deckId = ref('');
const showChapter = ref(false);
const chapterMode = ref<'create' | 'rename'>('create');
const editingChapterId = ref('');
const chapterInput = ref('');
const showChapterSheet = ref(false);
const sheetChapter = ref<DeckRow | null>(null);

const {
  order,
  draggingId,
  armed,
  rowStyle,
  suppressClick,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onMouseDown,
} = useDragReorder({
  rowSelector: '.chapter-drag-row',
  ids: () => chapters.value.map((chapter) => chapter.id),
  gap: 0,
  useRectTops: true,
  commit: (orderedIds) => skill.reorderChapterItems(orderedIds),
});

const displayChapters = computed<DeckRow[]>(() => {
  if (!order.value) return chapters.value;
  const byId = new Map(chapters.value.map((chapter) => [chapter.id, chapter]));
  return order.value
    .map((id) => byId.get(id))
    .filter((chapter): chapter is DeckRow => Boolean(chapter));
});

const cardCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const item of cards.value) {
    const chapterId = item.card.chapter_id;
    if (!chapterId) continue;
    counts.set(chapterId, (counts.get(chapterId) ?? 0) + 1);
  }
  return counts;
});

function countOf(chapter: DeckRow): number {
  return cardCounts.value.get(chapter.id) ?? 0;
}

function openCreateChapter(): void {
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
      title: '删除章节',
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
  if (suppressClick()) return;
  sheetChapter.value = chapter;
  showChapterSheet.value = true;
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

function onChapterTouchStart(chapter: DeckRow, event: any): void {
  onTouchStart(chapter.id, event);
}

function onChapterMouseDown(chapter: DeckRow, event: MouseEvent): void {
  onMouseDown(chapter.id, event);
}

function goBack(): void {
  navigateBackOr({
    url: deckId.value
      ? `/pages/skill/study?deckId=${deckId.value}`
      : '/pages/skill/index',
    tab: !deckId.value,
  });
}

onLoad((options) => {
  deckId.value = typeof options?.deckId === 'string' ? options.deckId : '';
});

onShow(() => {
  if (!deckId.value) return;
  void skill.loadDeck(deckId.value);
});
</script>

<template>
  <view
    class="ld-page chapters-page has-fixed-bar"
    :class="[theme.themeClass, { 'drag-active': draggingId }]"
  >
    <DragScrollLock :active="armed" />
    <view class="top-line">
      <text class="back" @click="goBack">← {{ deck?.name ?? '技能系' }}</text>
    </view>

    <text class="ld-title">章节管理</text>
    <text class="chapters-hint">长按拖动排序，点按章节重命名或删除。</text>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="skill.loadDeck(deckId)"
        >重试</PixelButton
      >
    </view>

    <view v-if="loading && chapters.length === 0" class="empty">
      正在加载章节…
    </view>

    <view v-else-if="chapters.length === 0" class="empty">
      还没有章节，先新增一个。
    </view>

    <view v-else class="chapter-list">
      <view
        v-for="chapter in displayChapters"
        :key="chapter.id"
        class="chapter-row chapter-drag-row"
        :class="{ 'is-dragging': draggingId === chapter.id }"
        :style="rowStyle(chapter.id)"
        @click="openChapterActions(chapter)"
        @touchstart="onChapterTouchStart(chapter, $event)"
        @touchmove="onTouchMove($event)"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @mousedown="onChapterMouseDown(chapter, $event)"
      >
        <text class="chapter-grip">≡</text>
        <view class="chapter-main">
          <text class="chapter-name">{{ chapter.name }}</text>
          <text class="chapter-count">{{ countOf(chapter) }} 张卡片</text>
        </view>
        <text class="chapter-arrow">›</text>
      </view>
    </view>

    <view class="bottom-bar">
      <PixelButton :disabled="!deck || loading" block @click="openCreateChapter"
        >＋ 新增章节</PixelButton
      >
    </view>

    <view
      v-if="showChapterSheet"
      class="sheet-mask"
      @click="showChapterSheet = false"
    />
    <view v-if="showChapterSheet" class="sheet">
      <view class="sheet-row" @click="sheetRenameChapter">重命名章节</view>
      <view class="sheet-row is-danger" @click="sheetDeleteChapter">
        删除章节
      </view>
      <view class="sheet-cancel" @click="showChapterSheet = false">取消</view>
    </view>

    <PixelModal
      :visible="showChapter"
      :title="chapterMode === 'create' ? '新增章节' : '重命名章节'"
      @close="showChapter = false"
    >
      <input
        v-model="chapterInput"
        class="pixel-input"
        placeholder="章节名称，例如：第一章"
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
  </view>
</template>

<style scoped>
.chapters-page {
  padding-bottom: 110px;
}

.chapters-page .bottom-bar {
  bottom: 0;
  z-index: 60;
}

.chapters-hint {
  display: block;
  margin-top: 6px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--ld-muted);
}

.chapter-list {
  margin-top: 14px;
}

.chapter-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 10px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.chapter-row + .chapter-row {
  margin-top: 8px;
}

.chapter-drag-row {
  cursor: grab;
}

.chapter-row.is-dragging {
  position: relative;
  z-index: 20;
  cursor: grabbing;
  box-shadow: var(--ld-drag-shadow);
}

.chapter-grip {
  flex-shrink: 0;
  width: 18px;
  text-align: center;
  font-size: 15px;
  line-height: 1;
  color: var(--ld-muted);
}

.chapter-main {
  flex: 1;
  min-width: 0;
}

.chapter-name {
  display: block;
  font-size: 13.5px;
  font-weight: 700;
  line-height: 1.4;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.chapter-count {
  display: block;
  margin-top: 3px;
  font-size: 10px;
  color: var(--ld-muted);
}

.chapter-arrow {
  flex-shrink: 0;
  font-size: 16px;
  line-height: 1;
  color: var(--ld-muted);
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
  padding: 12px 0 calc(12px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
}

.sheet-row {
  display: flex;
  align-items: center;
  height: 50px;
  padding: 0 16px;
  font-size: 14px;
  color: var(--ld-ink);
  border-bottom: 1px solid var(--ld-line);
}

.sheet-row.is-danger {
  color: var(--ld-danger-text);
}

.sheet-cancel {
  margin-top: 8px;
  padding: 14px 0;
  text-align: center;
  font-size: 14px;
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-line);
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

.modal-actions {
  display: flex;
}
</style>
