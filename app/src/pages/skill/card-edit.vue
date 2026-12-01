<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  createCard,
  moveCardToChapter,
  updateCard,
} from '@/data/commands/skillCommands';
import type { DeckRow } from '@/data/rows';
import { getCardDetail, getDeckDetail } from '@/data/services/skillService';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { pickImageAsDataUrl } from '@/platform/image';
import { messageOf } from '@/utils/error';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();

const mode = ref<'edit' | 'preview'>('edit');
const cardId = ref('');
const deckId = ref('');
const chapterId = ref<string | null>(null);
const originalChapterId = ref<string | null>(null);
const chapters = ref<DeckRow[]>([]);
const front = ref('');
const back = ref('');
const order = ref(1);
const total = ref(1);
const saving = ref(false);
const error = ref('');
const previewRevealed = ref(false);
const activeField = ref<'front' | 'back'>('front');
const frontCursor = ref(0);
const backCursor = ref(0);
const frontCursorKnown = ref(false);
const backCursorKnown = ref(false);
const showImage = ref(false);
const imageUrl = ref('');
const pickingImage = ref(false);

const FRONT_MAX = 200000;
const BACK_MAX = 200000;

const charCount = computed(() => front.value.length + back.value.length);
const canSave = computed(() => front.value.trim().length > 0 && !saving.value);

function setMode(next: 'edit' | 'preview'): void {
  mode.value = next;
  previewRevealed.value = false;
}

function goBack(): void {
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

function valueOf(target: 'front' | 'back') {
  return target === 'front' ? front : back;
}

function cursorOf(target: 'front' | 'back') {
  return target === 'front' ? frontCursor : backCursor;
}

function cursorKnown(target: 'front' | 'back') {
  return target === 'front' ? frontCursorKnown : backCursorKnown;
}

/** input / blur 都带 detail.cursor，用它记录光标，工具条插入才有位置可用。 */
function trackCursor(
  target: 'front' | 'back',
  event: { detail?: { cursor?: number } },
): void {
  activeField.value = target;
  const cursor = Number(event?.detail?.cursor);
  if (!Number.isFinite(cursor) || cursor < 0) return;
  cursorOf(target).value = Math.min(
    Math.round(cursor),
    valueOf(target).value.length,
  );
  cursorKnown(target).value = true;
}

function insert(text: string, target?: 'front' | 'back'): void {
  const field = target ?? activeField.value;
  const refValue = valueOf(field);
  const limit = field === 'front' ? FRONT_MAX : BACK_MAX;
  if (refValue.value.length + text.length > limit) {
    uni.showToast({ title: '内容超出长度限制', icon: 'none' });
    return;
  }
  // 只有正在编辑且光标位置已知的输入框才用光标；否则直接追加
  const at =
    activeField.value === field && cursorKnown(field).value
      ? Math.min(cursorOf(field).value, refValue.value.length)
      : refValue.value.length;
  refValue.value =
    refValue.value.slice(0, at) + text + refValue.value.slice(at);
  cursorOf(field).value = at + text.length;
  cursorKnown(field).value = true;
  activeField.value = field;
  mode.value = 'edit';
}

function insertAtActive(text: string): void {
  insert(text, activeField.value);
}

// #ifdef H5
/**
 * H5 的 textarea 是真实 DOM，用户点选光标不一定触发 blur，
 * 这里监听 selectionchange，保证工具条插入用的是当前光标。
 */
let detachSelectionSync: (() => void) | undefined;

onMounted(() => {
  const sync = () => {
    const element = document.activeElement as HTMLTextAreaElement | null;
    if (!element || element.tagName !== 'TEXTAREA') return;
    const areas = Array.from(document.querySelectorAll('textarea'));
    const index = areas.indexOf(element);
    if (index !== 0 && index !== 1) return;
    const field = index === 0 ? 'front' : 'back';
    activeField.value = field;
    cursorOf(field).value = Math.min(
      element.selectionEnd,
      valueOf(field).value.length,
    );
    cursorKnown(field).value = true;
  };
  document.addEventListener('selectionchange', sync);
  detachSelectionSync = () =>
    document.removeEventListener('selectionchange', sync);
});

onUnmounted(() => detachSelectionSync?.());
// #endif

function insertHighlight(): void {
  insertAtActive('==高亮==');
}

function insertCloze(): void {
  insertAtActive('{{填空}}');
}

function insertAnswerLine(): void {
  insert('\n?\n', 'front');
}

function insertChoice(): void {
  insert(
    '\n\n- [ ] 选项 A\n- [ ] 选项 B\n- [ ] 选项 C\n- [x] 正确选项\n',
    'front',
  );
}

function insertImage(): void {
  imageUrl.value = '';
  showImage.value = true;
}

function confirmImage(): void {
  const url = imageUrl.value.trim();
  if (url) insertAtActive(`\n![图片](${url})\n`);
  showImage.value = false;
}

async function chooseLocalImage(): Promise<void> {
  if (pickingImage.value) return;
  pickingImage.value = true;
  try {
    const dataUrl = await pickImageAsDataUrl();
    if (!dataUrl) return;
    insertAtActive(`\n![图片](${dataUrl})\n`);
    showImage.value = false;
  } catch (errorValue) {
    const message = messageOf(errorValue);
    uni.showToast({
      title:
        message === 'IMAGE_TOO_LARGE'
          ? '图片太大，换一张或先用链接'
          : '图片读取失败',
      icon: 'none',
    });
  } finally {
    pickingImage.value = false;
  }
}

async function save(): Promise<void> {
  if (!canSave.value) return;
  saving.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    const ctx = makeCommandContext();
    if (cardId.value) {
      await updateCard(db, ctx, {
        cardId: cardId.value,
        front: front.value,
        back: back.value,
      });
      if (chapterId.value !== originalChapterId.value) {
        await moveCardToChapter(db, ctx, {
          cardId: cardId.value,
          chapterId: chapterId.value,
        });
      }
    } else {
      await createCard(db, ctx, {
        deckId: deckId.value,
        chapterId: chapterId.value,
        front: front.value,
        back: back.value,
      });
    }
    navigateBackOr({ url: '/pages/skill/index', tab: true });
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    saving.value = false;
  }
}

onLoad(async (options) => {
  try {
    const db = await getDatabase();
    const id = typeof options?.id === 'string' ? options.id : '';
    const incomingDeckId =
      typeof options?.deckId === 'string' ? options.deckId : '';
    const incomingChapterId =
      typeof options?.chapterId === 'string' && options.chapterId
        ? options.chapterId
        : null;

    if (id) {
      const detail = await getCardDetail(db, id);
      if (!detail) throw new Error('CARD_NOT_FOUND');
      cardId.value = id;
      deckId.value = detail.card.deck_id;
      chapterId.value = detail.card.chapter_id;
      originalChapterId.value = detail.card.chapter_id;
      front.value = detail.card.front;
      back.value = detail.card.back;

      const deckDetail = await getDeckDetail(db, detail.card.deck_id);
      chapters.value = deckDetail?.chapters ?? detail.chapters;
      const cards = deckDetail?.cards ?? [];
      const index = cards.findIndex((item) => item.card.id === id);
      total.value = Math.max(1, cards.length);
      order.value = index >= 0 ? index + 1 : 1;
      return;
    }

    if (!incomingDeckId) throw new Error('DECK_NOT_FOUND');
    const deckDetail = await getDeckDetail(db, incomingDeckId);
    if (!deckDetail) throw new Error('DECK_NOT_FOUND');
    deckId.value = incomingDeckId;
    chapterId.value = incomingChapterId;
    originalChapterId.value = incomingChapterId;
    chapters.value = deckDetail.chapters;
    total.value = Math.max(1, deckDetail.cards.length + 1);
    order.value = total.value;
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  }
});
</script>

<template>
  <view class="ld-page editor-page has-fixed-bar" :class="theme.themeClass">
    <view class="top-line editor-top">
      <text class="back" @click="goBack">‹ 返回</text>
      <view class="mode-switch">
        <text
          class="mode-item"
          :class="{ 'is-active': mode === 'edit' }"
          @click="setMode('edit')"
          >编辑</text
        >
        <text
          class="mode-item"
          :class="{ 'is-active': mode === 'preview' }"
          @click="setMode('preview')"
          >预览</text
        >
      </view>
      <text
        class="save-link"
        :class="{ 'is-disabled': !canSave }"
        @click="save"
        >{{ saving ? '保存中' : '保存' }}</text
      >
    </view>

    <view class="meta-row">
      <scroll-view scroll-x class="chapter-scroll" :show-scrollbar="false">
        <view
          class="chapter-chip"
          :class="{ 'is-active': chapterId === null }"
          @click="chapterId = null"
          >未分组</view
        >
        <view
          v-for="chapter in chapters"
          :key="chapter.id"
          class="chapter-chip"
          :class="{ 'is-active': chapterId === chapter.id }"
          @click="chapterId = chapter.id"
          >{{ chapter.name }}</view
        >
      </scroll-view>
      <text class="order-label">{{ order }} / {{ total }}</text>
    </view>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
    </view>

    <view v-if="mode === 'edit'" class="editor-body">
      <textarea
        v-model="front"
        class="editor-textarea is-front"
        placeholder="题面：支持 Markdown、==高亮==、{{挖空}}、- [x] 选择题"
        :maxlength="FRONT_MAX"
        @focus="activeField = 'front'"
        @input="trackCursor('front', $event)"
        @blur="trackCursor('front', $event)"
      />
      <textarea
        v-model="back"
        class="editor-textarea is-back"
        placeholder="答案：可留空；补充解释写在这里"
        :maxlength="BACK_MAX"
        @focus="activeField = 'back'"
        @input="trackCursor('back', $event)"
        @blur="trackCursor('back', $event)"
      />
      <text class="char-count">字符 {{ charCount }}</text>
    </view>

    <view v-else class="preview-wrap">
      <view class="preview-card">
        <FlashcardView
          :front="front"
          :back="back"
          :revealed="previewRevealed"
          @reveal="previewRevealed = true"
        />
      </view>
    </view>

    <view v-if="mode === 'edit'" class="toolbar">
      <view class="tool" @click="insertHighlight">高亮</view>
      <view class="tool" @click="insertAnswerLine">答案线</view>
      <view class="tool" @click="insertImage">图片</view>
      <view class="tool" @click="insertCloze">挖空</view>
      <view class="tool" @click="insertChoice">选择题</view>
    </view>

    <view v-else class="preview-bottom">
      <PixelButton block @click="previewRevealed = !previewRevealed">
        {{ previewRevealed ? '收起答案' : '查看答案' }}
      </PixelButton>
    </view>

    <PixelModal
      :visible="showImage"
      title="插入图片"
      @close="showImage = false"
    >
      <PixelButton block :disabled="pickingImage" @click="chooseLocalImage"
        >{{ pickingImage ? '处理中…' : '从相册选择' }}
      </PixelButton>
      <view class="image-link">
        <PixelInput
          v-model="imageUrl"
          placeholder="粘贴图片链接 https://..."
          :maxlength="500"
          @confirm="confirmImage"
        />
      </view>
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showImage = false"
          >取消</PixelButton
        >
        <PixelButton :disabled="!imageUrl.trim()" @click="confirmImage"
          >插入链接</PixelButton
        >
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.editor-page {
  padding-bottom: 108px;
}

.editor-top {
  height: 40px;
  margin-bottom: 4px;
}

.mode-switch {
  display: flex;
  padding: 2px;
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
}

.mode-item {
  padding: 4px 12px;
  font-size: 12px;
  color: var(--ld-muted);
}

.mode-item.is-active {
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  box-shadow: 0 1px 3px var(--ld-shadow);
}

.save-link {
  width: 48px;
  text-align: right;
  font-size: 12px;
  font-weight: 600;
  color: var(--ld-accent-deep);
}

.save-link.is-disabled {
  color: var(--ld-disabled);
}

.meta-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}

.chapter-scroll {
  flex: 1;
  min-width: 0;
  height: 34px;
  white-space: nowrap;
}

.chapter-chip {
  display: inline-block;
  padding: 4px 9px;
  margin-right: 6px;
  font-size: 10.5px;
  color: var(--ld-text);
  background-color: var(--ld-panel);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.chapter-chip.is-active {
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
}

.order-label {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--ld-muted);
}

.editor-body {
  display: flex;
  flex-direction: column;
  margin-top: 10px;
}

.image-link {
  margin-top: 10px;
}

.editor-textarea {
  width: 100%;
  padding: 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 14px;
  line-height: 1.7;
  color: var(--ld-ink);
  box-sizing: border-box;
}

.editor-textarea.is-front {
  min-height: 180px;
}

.editor-textarea.is-back {
  min-height: 150px;
  margin-top: 10px;
}

.char-count {
  margin-top: 6px;
  text-align: right;
  font-size: 9.5px;
  color: var(--ld-muted);
}

.preview-wrap {
  margin-top: 12px;
}

.preview-card {
  padding: 18px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.toolbar {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 60;
  display: flex;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 8px 8px calc(8px + env(safe-area-inset-bottom));
  background-color: var(--ld-bg);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
}

.tool {
  flex: 1;
  padding: 8px 0;
  text-align: center;
  font-size: 11px;
  color: var(--ld-text);
}

.modal-actions {
  display: flex;
  margin-top: 16px;
}

.error-box {
  margin-top: 12px;
  padding: 10px;
  background-color: var(--ld-danger-soft);
  border: 2px solid var(--ld-danger);
}

.error-text {
  font-size: 12px;
  color: var(--ld-danger-deep);
}
</style>
