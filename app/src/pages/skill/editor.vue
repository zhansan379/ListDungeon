<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import DragScrollLock from '@/components/DragScrollLock.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  createDeck,
  deleteChapter,
  moveCardToChapterAt,
  reorderChapters,
  updateDeck,
} from '@/data/commands/skillCommands';
import type { DeckRow } from '@/data/rows';
import type { CardWithState } from '@/data/services/skillService';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { vibrateShort } from '@/platform/feedback';
import { useSkillStore } from '@/stores/skill';
import { messageOf } from '@/utils/error';
import { plainFlashcardText } from '@/utils/flashcardMarkdown';
import { navigateBackOr } from '@/utils/navigation';

interface EditorSection {
  key: string;
  chapter: DeckRow | null;
  name: string;
  cards: CardWithState[];
}

const theme = usePageTheme();
const skill = useSkillStore();
const { deck, chapters, cards, loading, error } = storeToRefs(skill);

const deckId = ref('');
const openChapters = ref<Record<string, boolean>>({});
const saving = ref(false);
const actionError = ref('');
const showChapterSheet = ref(false);
const sheetChapter = ref<DeckRow | null>(null);
const sheetChapterCount = ref(0);
const showChapterModal = ref(false);
const chapterMode = ref<'create' | 'rename'>('create');
const chapterInput = ref('');
const insertAfterId = ref('');
const editingChapterId = ref('');
const showRenameDeck = ref(false);
const deckNameInput = ref('');
const keyboardHeight = ref(0);

const draggingCard = ref<CardWithState | null>(null);
const dragArmed = ref(false);
const dragY = ref(0);
const dragTargetKey = ref('');
const dragInsertIndex = ref(0);
const dragInsertY = ref(0);
const dragSections = ref<Array<{ key: string; top: number; bottom: number }>>(
  [],
);
const lastDragAt = ref(0);

let dragCardRects = new Map<string, { top: number; bottom: number }>();
let dragTimer: ReturnType<typeof setTimeout> | undefined;
let dragStart = { x: 0, y: 0 };

const sections = computed<EditorSection[]>(() => {
  const result: EditorSection[] = chapters.value.map((chapter) => ({
    key: chapter.id,
    chapter,
    name: chapter.name,
    cards: cards.value.filter((item) => item.card.chapter_id === chapter.id),
  }));

  const unassigned = cards.value.filter((item) => !item.card.chapter_id);
  if (unassigned.length > 0 || chapters.value.length > 0) {
    result.push({
      key: '__unassigned',
      chapter: null,
      name: '未分组',
      cards: unassigned,
    });
  }

  return result;
});

function chapterOpen(key: string): boolean {
  return openChapters.value[key] ?? true;
}

function noop(): void {}

function toggleChapter(key: string): void {
  openChapters.value = {
    ...openChapters.value,
    [key]: !chapterOpen(key),
  };
}

function goBack(): void {
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

function openChaptersPage(): void {
  uni.navigateTo({ url: `/pages/skill/chapters?deckId=${deckId.value}` });
}

function openCreateCard(): void {
  uni.navigateTo({ url: `/pages/skill/card-edit?deckId=${deckId.value}` });
}

function openCreateCardForSection(section: EditorSection): void {
  const chapterId = section.chapter?.id;
  uni.navigateTo({
    url: `/pages/skill/card-edit?deckId=${deckId.value}${chapterId ? `&chapterId=${chapterId}` : ''}`,
  });
}

function openRenameDeck(): void {
  if (!deck.value) return;
  deckNameInput.value = deck.value.name;
  showRenameDeck.value = true;
}

async function submitRenameDeck(): Promise<void> {
  const name = deckNameInput.value.trim();
  if (!name || saving.value) return;
  saving.value = true;
  actionError.value = '';
  try {
    const db = await getDatabase();
    await updateDeck(db, makeCommandContext(), {
      deckId: deckId.value,
      name,
    });
    await skill.loadDeck(deckId.value);
    showRenameDeck.value = false;
  } catch (errorValue) {
    actionError.value = messageOf(errorValue);
  } finally {
    saving.value = false;
  }
}

function openChapterActions(section: EditorSection): void {
  if (!section.chapter) return;
  sheetChapter.value = section.chapter;
  sheetChapterCount.value = section.cards.length;
  showChapterSheet.value = true;
}

function sheetCreateCard(): void {
  const chapter = sheetChapter.value;
  if (!chapter) return;
  showChapterSheet.value = false;
  uni.navigateTo({
    url: `/pages/skill/card-edit?deckId=${deckId.value}&chapterId=${chapter.id}`,
  });
}

function sheetRenameChapter(): void {
  const chapter = sheetChapter.value;
  if (!chapter) return;
  showChapterSheet.value = false;
  chapterMode.value = 'rename';
  editingChapterId.value = chapter.id;
  insertAfterId.value = '';
  chapterInput.value = chapter.name;
  showChapterModal.value = true;
}

function sheetDeleteChapter(): void {
  const chapter = sheetChapter.value;
  if (!chapter) return;
  showChapterSheet.value = false;
  void removeChapter(chapter);
}

function sheetAddBelow(): void {
  const chapter = sheetChapter.value;
  if (!chapter) return;
  showChapterSheet.value = false;
  chapterMode.value = 'create';
  editingChapterId.value = '';
  insertAfterId.value = chapter.id;
  chapterInput.value = '';
  showChapterModal.value = true;
}

function closeChapterModal(): void {
  showChapterModal.value = false;
  chapterInput.value = '';
}

async function submitChapter(): Promise<void> {
  const name = chapterInput.value.trim();
  if (!name || saving.value) return;
  saving.value = true;
  actionError.value = '';
  try {
    const db = await getDatabase();
    const ctx = makeCommandContext();
    if (chapterMode.value === 'rename') {
      await updateDeck(db, ctx, { deckId: editingChapterId.value, name });
    } else {
      const created = await createDeck(db, ctx, {
        name,
        parentId: deckId.value,
      });
      if (insertAfterId.value) {
        const ids = chapters.value.map((chapter) => chapter.id);
        const index = ids.indexOf(insertAfterId.value);
        const next = [...ids];
        next.splice(index >= 0 ? index + 1 : next.length, 0, created.id);
        await reorderChapters(db, ctx, next);
      }
    }
    await skill.loadDeck(deckId.value);
    closeChapterModal();
  } catch (errorValue) {
    actionError.value = messageOf(errorValue);
  } finally {
    saving.value = false;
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
  saving.value = true;
  actionError.value = '';
  try {
    const db = await getDatabase();
    await deleteChapter(db, makeCommandContext(), chapter.id);
    await skill.loadDeck(deckId.value);
  } catch (errorValue) {
    actionError.value = messageOf(errorValue);
  } finally {
    saving.value = false;
  }
}

function onKeyboardHeightChange(res: { height: number }): void {
  keyboardHeight.value = res.height;
}

function pointXY(event: any): { x: number; y: number } {
  const touch = event?.touches?.[0] ?? event?.changedTouches?.[0];
  if (touch) {
    return {
      x: Number(touch.clientX ?? touch.pageX ?? 0),
      y: Number(touch.clientY ?? touch.pageY ?? 0),
    };
  }
  return {
    x: Number(event?.clientX ?? 0),
    y: Number(event?.clientY ?? 0),
  };
}

function clearDragTimer(): void {
  if (dragTimer) {
    clearTimeout(dragTimer);
    dragTimer = undefined;
  }
}

function measureLayout(): Promise<void> {
  return new Promise((resolve) => {
    const query = uni.createSelectorQuery();
    query.selectAll('.editor-chapter').boundingClientRect();
    query.selectAll('.editor-card').boundingClientRect();
    query.exec((results: any[]) => {
      const sectionRects = Array.isArray(results?.[0]) ? results[0] : [];
      const cardRects = Array.isArray(results?.[1]) ? results[1] : [];

      dragSections.value = sections.value.map((section, index) => ({
        key: section.key,
        top: Number(sectionRects[index]?.top ?? 0),
        bottom: Number(sectionRects[index]?.bottom ?? 0),
      }));

      const visibleCards = sections.value
        .filter((section) => chapterOpen(section.key))
        .flatMap((section) => section.cards);
      const next = new Map<string, { top: number; bottom: number }>();
      visibleCards.forEach((item, index) => {
        const rect = cardRects[index];
        if (!rect) return;
        next.set(item.card.id, {
          top: Number(rect.top),
          bottom: Number(rect.bottom),
        });
      });
      dragCardRects = next;
      resolve();
    });
  });
}

async function startDrag(item: CardWithState, clientY: number): Promise<void> {
  if (draggingCard.value) return;
  draggingCard.value = item;
  dragArmed.value = true;
  dragY.value = clientY;
  vibrateShort();
  await measureLayout();
  if (draggingCard.value?.card.id === item.card.id) {
    updateDragTarget(clientY);
  }
}

function updateDragTarget(clientY: number): void {
  const section = dragSections.value.find(
    (item) => clientY >= item.top && clientY <= item.bottom,
  );
  dragTargetKey.value = section?.key ?? '';
  if (!section) {
    dragInsertIndex.value = 0;
    dragInsertY.value = 0;
    return;
  }

  const group = sections.value.find((item) => item.key === section.key);
  if (!group) {
    dragInsertIndex.value = 0;
    dragInsertY.value = 0;
    return;
  }

  if (!chapterOpen(section.key)) {
    dragInsertIndex.value = group.cards.length;
    dragInsertY.value = section.bottom;
    return;
  }

  const visible = group.cards.filter(
    (item) => item.card.id !== draggingCard.value?.card.id,
  );
  let index = 0;
  for (const item of visible) {
    const rect = dragCardRects.get(item.card.id);
    if (!rect) continue;
    if (clientY > rect.top + (rect.bottom - rect.top) / 2) index += 1;
  }
  dragInsertIndex.value = index;

  if (visible.length === 0) {
    dragInsertY.value = section.top + 44;
    return;
  }
  if (index <= 0) {
    dragInsertY.value =
      dragCardRects.get(visible[0]?.card.id ?? '')?.top ?? section.top + 44;
    return;
  }
  const previous = visible[index - 1];
  dragInsertY.value =
    dragCardRects.get(previous?.card.id ?? '')?.bottom ?? section.bottom;
}

function scheduleDrag(item: CardWithState, event: any): void {
  if (draggingCard.value) return;
  const point = pointXY(event);
  dragStart = point;
  clearDragTimer();
  const isTouch =
    event?.type === 'touchstart' || Boolean(event?.touches?.length);
  const delay = isTouch ? 350 : 280;
  dragTimer = setTimeout(() => {
    dragTimer = undefined;
    void startDrag(item, dragStart.y);
  }, delay);

  if (typeof window !== 'undefined') {
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
  }
}

function onWindowMouseMove(event: MouseEvent): void {
  if (draggingCard.value) {
    onDragMove(event);
    return;
  }
  if (!dragTimer) {
    removeWindowListeners();
    return;
  }
  const dx = event.clientX - dragStart.x;
  const dy = event.clientY - dragStart.y;
  if (dx * dx + dy * dy > 100) {
    clearDragTimer();
    removeWindowListeners();
  }
}

function onWindowMouseUp(): void {
  onDragEnd();
  removeWindowListeners();
}

function removeWindowListeners(): void {
  if (typeof window === 'undefined') return;
  window.removeEventListener('mousemove', onWindowMouseMove);
  window.removeEventListener('mouseup', onWindowMouseUp);
}

function onDragMove(event: any): void {
  if (!draggingCard.value) {
    if (dragTimer) {
      const point = pointXY(event);
      const dx = point.x - dragStart.x;
      const dy = point.y - dragStart.y;
      if (dx * dx + dy * dy > 100) clearDragTimer();
    }
    return;
  }
  event?.preventDefault?.();
  event?.stopPropagation?.();
  const point = pointXY(event);
  dragY.value = point.y;
  updateDragTarget(point.y);
}

function onDragEnd(): void {
  clearDragTimer();
  if (!draggingCard.value) {
    dragArmed.value = false;
    removeWindowListeners();
    return;
  }

  const item = draggingCard.value;
  const targetKey = dragTargetKey.value;
  const targetIndex = dragInsertIndex.value;
  draggingCard.value = null;
  dragArmed.value = false;
  dragTargetKey.value = '';
  dragInsertIndex.value = 0;
  dragInsertY.value = 0;
  lastDragAt.value = Date.now();
  removeWindowListeners();

  if (!targetKey) return;
  const targetChapterId = targetKey === '__unassigned' ? null : targetKey;
  void moveCard(item, targetChapterId, targetIndex);
}

async function moveCard(
  item: CardWithState,
  chapterId: string | null,
  index: number,
): Promise<void> {
  saving.value = true;
  actionError.value = '';
  try {
    const db = await getDatabase();
    await moveCardToChapterAt(db, makeCommandContext(), {
      cardId: item.card.id,
      chapterId,
      index,
    });
    await skill.loadDeck(deckId.value);
  } catch (errorValue) {
    actionError.value = messageOf(errorValue);
  } finally {
    saving.value = false;
  }
}

function onCardClick(item: CardWithState): void {
  if (Date.now() - lastDragAt.value < 500) return;
  uni.navigateTo({ url: `/pages/skill/card-edit?id=${item.card.id}` });
}

onLoad((options) => {
  deckId.value = typeof options?.deckId === 'string' ? options.deckId : '';
  openChapters.value = {};
  (uni as any).onKeyboardHeightChange?.(onKeyboardHeightChange);
});

onShow(() => {
  if (deckId.value) void skill.loadDeck(deckId.value);
});

onUnmounted(() => {
  clearDragTimer();
  removeWindowListeners();
  (uni as any).offKeyboardHeightChange?.(onKeyboardHeightChange);
});
</script>

<template>
  <view class="ld-page editor-page has-fixed-bar" :class="theme.themeClass">
    <DragScrollLock :active="dragArmed || Boolean(draggingCard)" />

    <view class="editor-top">
      <text class="editor-exit" @click="goBack">退出</text>
      <view class="editor-title-wrap">
        <text class="editor-title">{{ deck?.name ?? '技能系' }}</text>
        <text class="editor-pen" @click="openRenameDeck">✎</text>
      </view>
    </view>

    <view class="editor-actions">
      <view class="editor-action" @click="openChaptersPage">
        <text class="editor-action-icon">☰</text>
        <text>编辑章节</text>
      </view>
      <view class="editor-action" @click="openCreateCard">
        <text class="editor-action-icon">＋</text>
        <text>新建卡片</text>
      </view>
    </view>

    <view class="editor-note">
      特别说明：APP 编辑只适合小修小补，强烈推荐使用电脑网页编辑
    </view>

    <view v-if="loading && cards.length === 0" class="empty">
      正在加载卡片…
    </view>

    <view v-else-if="error || actionError" class="error-box">
      <text class="error-text">{{ error || actionError }}</text>
      <PixelButton variant="ghost" @click="skill.loadDeck(deckId)"
        >重试</PixelButton
      >
    </view>

    <view v-else class="editor-list">
      <view
        v-for="section in sections"
        :key="section.key"
        class="editor-chapter"
        :class="{
          'is-drop-target': draggingCard && dragTargetKey === section.key,
        }"
      >
        <view class="editor-chapter-head" @click="toggleChapter(section.key)">
          <view class="editor-chapter-check">✓</view>
          <text class="editor-chapter-name">{{ section.name }}</text>
          <text class="editor-chapter-count">{{ section.cards.length }}</text>
          <text
            v-if="section.chapter"
            class="editor-chapter-menu"
            @click.stop="openChapterActions(section)"
            @touchstart.stop="noop"
            @mousedown.stop="noop"
            >⋯</text
          >
        </view>

        <template v-if="chapterOpen(section.key)">
          <view
            v-for="item in section.cards"
            :key="item.card.id"
            class="editor-card"
            :class="{
              'is-dragging': draggingCard?.card.id === item.card.id,
            }"
            @click="onCardClick(item)"
            @touchstart="scheduleDrag(item, $event)"
            @touchmove="onDragMove($event)"
            @touchend="onDragEnd"
            @touchcancel="onDragEnd"
            @mousedown="scheduleDrag(item, $event)"
          >
            <text class="editor-card-text">{{
              plainFlashcardText(item.card.front)
            }}</text>
            <text
              class="editor-chevron"
              @click.stop="onCardClick(item)"
              @touchstart.stop="noop"
              @mousedown.stop="noop"
              >›</text
            >
          </view>
          <view
            v-if="section.cards.length === 0"
            class="editor-empty"
            @click="openCreateCardForSection(section)"
          >
            这个章节还没有卡片。
          </view>
        </template>
      </view>

      <view
        v-if="sections.length === 0"
        class="editor-empty-state"
        @click="openCreateCard"
      >
        <text class="editor-empty-text">暂无卡片，点击新增卡片</text>
      </view>
    </view>

    <view v-if="draggingCard" class="drag-ghost" :style="{ top: dragY + 'px' }">
      <text class="drag-ghost-text">{{
        plainFlashcardText(draggingCard.card.front)
      }}</text>
    </view>
    <view
      v-if="draggingCard && dragTargetKey"
      class="insert-line"
      :style="{ top: dragInsertY + 'px' }"
    />

    <view
      v-if="showChapterSheet"
      class="sheet-mask"
      @click="showChapterSheet = false"
    />
    <view v-if="showChapterSheet" class="sheet">
      <view class="chapter-sheet-head">
        <text class="chapter-sheet-name">{{ sheetChapter?.name }}</text>
        <text class="chapter-sheet-count">({{ sheetChapterCount }})</text>
      </view>
      <view class="sheet-item" @click="sheetCreateCard">
        <view class="sheet-icon"><text class="icon-plus-wide">＋</text></view>
        <view class="sheet-copy">
          <text class="sheet-title">新建卡片</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetRenameChapter">
        <view class="sheet-icon">✎</view>
        <view class="sheet-copy">
          <text class="sheet-title">章节名修改</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetDeleteChapter">
        <view class="sheet-icon">⌫</view>
        <view class="sheet-copy">
          <text class="sheet-title">删除章节</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetAddBelow">
        <view class="sheet-icon">＋</view>
        <view class="sheet-copy">
          <text class="sheet-title">往下添加章节</text>
        </view>
      </view>
    </view>

    <view
      v-if="showChapterModal"
      class="sheet-mask"
      @click="closeChapterModal"
    />
    <view
      v-if="showChapterModal"
      class="chapter-modal"
      :style="{ bottom: keyboardHeight + 'px' }"
    >
      <view class="chapter-modal-head">
        <text class="chapter-modal-cancel" @click="closeChapterModal"
          >取消</text
        >
        <text class="chapter-modal-title">{{
          chapterMode === 'rename' ? '修改章节名' : '新增章节'
        }}</text>
        <text
          class="chapter-modal-submit"
          :class="{ 'is-disabled': !chapterInput.trim() || saving }"
          @click="submitChapter"
          >{{ chapterMode === 'rename' ? '保存' : '新增' }}</text
        >
      </view>
      <input
        v-model="chapterInput"
        class="chapter-modal-input"
        placeholder="请输入章节名"
        :focus="showChapterModal"
        :maxlength="30"
        confirm-type="done"
        @confirm="submitChapter"
      />
    </view>

    <PixelModal
      :visible="showRenameDeck"
      title="修改牌组名"
      @close="showRenameDeck = false"
    >
      <input
        v-model="deckNameInput"
        class="pixel-input"
        placeholder="牌组名称"
        :maxlength="30"
        confirm-type="done"
        @confirm="submitRenameDeck"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showRenameDeck = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!deckNameInput.trim() || saving"
          @click="submitRenameDeck"
          >保存</PixelButton
        >
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.editor-page {
  padding-bottom: 40px;
}

.editor-top {
  position: relative;
  display: flex;
  align-items: center;
  height: 44px;
}

.editor-exit {
  font-size: 14px;
  color: var(--ld-text);
}

.editor-title-wrap {
  position: absolute;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 60%;
  transform: translateX(-50%);
}

.editor-title {
  min-width: 0;
  overflow: hidden;
  font-size: 16px;
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.editor-pen {
  flex-shrink: 0;
  font-size: 13px;
  line-height: 1;
  color: var(--ld-muted);
}

.editor-actions {
  display: flex;
  margin-top: 4px;
  border-top: 1px solid var(--ld-line);
  border-bottom: 1px solid var(--ld-line);
}

.editor-action {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 48px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ld-accent-deep);
}

.editor-action:first-child {
  border-right: 1px solid var(--ld-line);
}

.editor-action-icon {
  font-size: 16px;
  line-height: 1;
}

.editor-note {
  margin: 10px 0 4px;
  padding: 9px 10px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ld-muted);
  background-color: var(--ld-bg-alt);
  border: 1px dashed var(--ld-line);
  border-radius: var(--ld-radius);
}

.editor-list {
  margin-top: 4px;
}

.editor-chapter {
  margin-top: 10px;
}

.editor-chapter-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 12px;
  background-color: var(--ld-bg-alt);
  border-bottom: 1px solid var(--ld-line);
}

.editor-chapter.is-drop-target .editor-chapter-head {
  background-color: var(--ld-accent-soft);
  box-shadow: inset 0 0 0 2px var(--ld-accent);
}

.editor-chapter-check {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  font-size: 10px;
  line-height: 1;
  color: var(--ld-muted);
  border: 1.5px solid var(--ld-muted);
  border-radius: 50%;
}

.editor-chapter-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  color: var(--ld-text-soft);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.editor-chapter-count {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--ld-muted);
}

.editor-chapter-menu {
  flex-shrink: 0;
  width: 24px;
  text-align: center;
  font-size: 16px;
  line-height: 1;
  color: var(--ld-muted);
}

.editor-card {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  padding: 9px 12px;
  background-color: var(--ld-panel);
  border-bottom: 1px solid var(--ld-line);
}

.editor-card.is-dragging {
  opacity: 0.35;
}

.editor-card-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.editor-chevron {
  flex-shrink: 0;
  width: 18px;
  text-align: center;
  font-size: 17px;
  line-height: 1;
  color: var(--ld-faint);
}

.editor-empty {
  padding: 12px;
  font-size: 11px;
  color: var(--ld-muted);
  background-color: var(--ld-panel);
  border-bottom: 1px solid var(--ld-line);
}

.drag-ghost {
  position: fixed;
  right: 16px;
  left: 16px;
  z-index: 90;
  width: auto;
  max-width: 528px;
  margin-right: auto;
  margin-left: auto;
  padding: 10px 12px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow: var(--ld-drag-shadow);
  transform: translateY(-50%);
  pointer-events: none;
}

.drag-ghost-text {
  display: block;
  overflow: hidden;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.insert-line {
  position: fixed;
  right: 16px;
  left: 16px;
  z-index: 91;
  width: auto;
  max-width: 528px;
  height: 3px;
  margin-right: auto;
  margin-left: auto;
  background-color: var(--ld-accent);
  border-radius: 2px;
  pointer-events: none;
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
  padding: 0 16px calc(16px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
}

.chapter-sheet-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 14px 0 10px;
  border-bottom: 1px solid var(--ld-line);
}

.chapter-sheet-name {
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  color: var(--ld-text-soft);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.chapter-sheet-count {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--ld-muted);
}

.sheet-item {
  display: flex;
  align-items: center;
  padding: 12px 0;
  border-bottom: 1px solid var(--ld-line);
}

.sheet-item:last-child {
  border-bottom: 0;
}

.sheet-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin-right: 12px;
  font-size: 18px;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.sheet-copy {
  display: flex;
  flex-direction: column;
}

.sheet-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ld-ink);
}

.chapter-modal {
  position: fixed;
  right: 0;
  left: 0;
  z-index: 80;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding-bottom: env(safe-area-inset-bottom);
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
}

.chapter-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 52px;
  padding: 0 16px;
  border-bottom: 1px solid var(--ld-line);
}

.chapter-modal-cancel {
  font-size: 14px;
  color: var(--ld-text-soft);
}

.chapter-modal-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--ld-ink);
}

.chapter-modal-submit {
  font-size: 14px;
  font-weight: 600;
  color: var(--ld-accent-deep);
}

.chapter-modal-submit.is-disabled {
  color: var(--ld-faint);
}

.chapter-modal-input {
  height: 52px;
  padding: 0 16px;
  font-size: 15px;
  color: var(--ld-ink);
  background-color: transparent;
}

.chapter-modal-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 15px;
  color: var(--ld-ink);
  background-color: transparent;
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

.editor-empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 56vh;
}

.editor-empty-text {
  font-size: 14px;
  color: var(--ld-faint);
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}
</style>
