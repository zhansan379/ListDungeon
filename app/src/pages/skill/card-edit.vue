<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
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
import { splitAnswerLineText } from '@/utils/flashcardMarkdown';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();

const mode = ref<'edit' | 'preview'>('edit');
const cardId = ref('');
const deckId = ref('');
const chapterId = ref<string | null>(null);
const originalChapterId = ref<string | null>(null);
const chapters = ref<DeckRow[]>([]);
/** 单框编辑：题面和答案写在同一个输入框里，用「答案线」分隔。 */
const body = ref('');
const order = ref(1);
const total = ref(1);
const saving = ref(false);
const error = ref('');
const previewRevealed = ref(false);
const bodyCursor = ref(0);
const bodyCursorKnown = ref(false);
const showImage = ref(false);
const imageUrl = ref('');
const pickingImage = ref(false);
const showChoiceSheet = ref(false);

const choiceTypeItems: ActionSheetItem[] = [
  { key: 'single', label: '单选题' },
  { key: 'multiple', label: '多选题' },
  { key: 'judge', label: '判断题' },
];

const BODY_MAX = 200000;

const questionText = computed(() => {
  const split = splitAnswerLineText(body.value);
  return (split ? split.question : body.value).trim();
});
const answerText = computed(() => {
  const split = splitAnswerLineText(body.value);
  return (split ? split.answer : '').trim();
});
const charCount = computed(() => body.value.length);
const canSave = computed(() => questionText.value.length > 0 && !saving.value);

function setMode(next: 'edit' | 'preview'): void {
  mode.value = next;
  previewRevealed.value = false;
}

function goBack(): void {
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

/** input / blur 都带 detail.cursor，用它记录光标，工具条插入才有位置可用。 */
function trackCursor(event: { detail?: { cursor?: number } }): void {
  const cursor = Number(event?.detail?.cursor);
  if (!Number.isFinite(cursor) || cursor < 0) return;
  bodyCursor.value = Math.min(Math.round(cursor), body.value.length);
  bodyCursorKnown.value = true;
}

function insert(text: string): void {
  if (body.value.length + text.length > BODY_MAX) {
    uni.showToast({ title: '内容超出长度限制', icon: 'none' });
    return;
  }
  // 光标未知时直接追加到末尾
  const at = bodyCursorKnown.value
    ? Math.min(bodyCursor.value, body.value.length)
    : body.value.length;
  body.value = body.value.slice(0, at) + text + body.value.slice(at);
  bodyCursor.value = at + text.length;
  bodyCursorKnown.value = true;
  mode.value = 'edit';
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
    if (areas.indexOf(element) !== 0) return;
    bodyCursor.value = Math.min(element.selectionEnd, body.value.length);
    bodyCursorKnown.value = true;
  };
  document.addEventListener('selectionchange', sync);
  detachSelectionSync = () =>
    document.removeEventListener('selectionchange', sync);
});

onUnmounted(() => detachSelectionSync?.());
// #endif

function insertHighlight(): void {
  insert('==高亮==');
}

function insertCloze(): void {
  insert('{{填空}}');
}

function insertAnswerLine(): void {
  insert('\n?\n');
}

function insertChoice(): void {
  showChoiceSheet.value = true;
}

function pickChoiceType(key: string): void {
  showChoiceSheet.value = false;
  if (key === 'multiple') {
    insert(
      '\n\n- [x] 正确选项 A\n- [x] 正确选项 B\n- [ ] 错误选项 C\n- [ ] 错误选项 D\n',
    );
    return;
  }
  if (key === 'judge') {
    insert('\n\n- [x] 正确\n- [ ] 错误\n');
    return;
  }
  insert('\n\n- [ ] 选项 A\n- [ ] 选项 B\n- [ ] 选项 C\n- [x] 正确选项\n');
}

function insertImage(): void {
  imageUrl.value = '';
  showImage.value = true;
}

function confirmImage(): void {
  const url = imageUrl.value.trim();
  if (url) insert(`\n![图片](${url})\n`);
  showImage.value = false;
}

async function chooseLocalImage(): Promise<void> {
  if (pickingImage.value) return;
  pickingImage.value = true;
  try {
    const dataUrl = await pickImageAsDataUrl();
    if (!dataUrl) return;
    insert(`\n![图片](${dataUrl})\n`);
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

/** 把分开存储的题面/答案拼回单框文本；已有答案线时也合并成一条。 */
function composeBody(question: string, answer: string): string {
  const normalized = question.replace(/\r\n/g, '\n');
  const split = splitAnswerLineText(normalized);
  const head = (split ? split.question : normalized).trim();
  const parts = [split?.answer ?? '', answer.replace(/\r\n/g, '\n')]
    .map((part) => part.trim())
    .filter((part) => part !== '');
  if (parts.length === 0) return head;
  return `${head}\n?\n${parts.join('\n\n')}`;
}

async function save(): Promise<void> {
  if (!canSave.value) return;
  saving.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    const ctx = makeCommandContext();
    const question = questionText.value;
    const answer = answerText.value;
    if (cardId.value) {
      await updateCard(db, ctx, {
        cardId: cardId.value,
        front: question,
        back: answer,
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
        front: question,
        back: answer,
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
      body.value = composeBody(detail.card.front, detail.card.back);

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
  <view
    class="ld-page editor-page has-fixed-bar"
    :class="[theme.themeClass, { 'is-editing': mode === 'edit' }]"
  >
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
        v-model="body"
        class="editor-textarea"
        placeholder="题面：支持 Markdown、==高亮==、{{挖空}}；点「答案线」在下方写答案"
        :maxlength="BODY_MAX"
        @input="trackCursor($event)"
        @blur="trackCursor($event)"
      />
      <text class="char-count">字符 {{ charCount }}</text>
    </view>

    <view v-else class="preview-wrap">
      <view class="preview-card">
        <FlashcardView
          :front="body"
          :back="''"
          :revealed="previewRevealed"
          @reveal="previewRevealed = true"
        />
      </view>
    </view>

    <view v-if="mode === 'edit'" class="toolbar">
      <view class="tool" @click="insertHighlight">
        <view class="tool-icon icon-highlight" />
        <text class="tool-label">高亮</text>
      </view>
      <view class="tool" @click="insertAnswerLine">
        <view class="tool-icon icon-answer-line" />
        <text class="tool-label">答案线</text>
      </view>
      <view class="tool" @click="insertImage">
        <view class="tool-icon icon-image" />
        <text class="tool-label">图片</text>
      </view>
      <view class="tool" @click="insertCloze">
        <view class="tool-icon icon-cloze" />
        <text class="tool-label">挖空</text>
      </view>
      <view class="tool" @click="insertChoice">
        <view class="tool-icon icon-choice" />
        <text class="tool-label">选择题</text>
      </view>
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

    <ActionSheet
      :visible="showChoiceSheet"
      :items="choiceTypeItems"
      @close="showChoiceSheet = false"
      @select="pickChoiceType"
    />
  </view>
</template>

<style scoped>
.editor-page {
  padding-bottom: 108px;
}

/* 编辑模式铺满整页：输入框吃掉剩余高度，页面本身不滚动 */
.editor-page.is-editing {
  display: flex;
  flex-direction: column;
  height: 100vh;
  padding-bottom: calc(76px + env(safe-area-inset-bottom));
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

.editor-page.is-editing .editor-body {
  flex: 1;
  min-height: 0;
}

.image-link {
  margin-top: 10px;
}

.editor-textarea {
  width: 100%;
  min-height: 320px;
  padding: 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 14px;
  line-height: 1.7;
  color: var(--ld-ink);
  box-sizing: border-box;
}

.editor-page.is-editing .editor-textarea {
  flex: 1;
  min-height: 0;
}

.editor-page.is-editing .editor-textarea :deep(textarea) {
  height: 100%;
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
  padding: 7px 6px calc(7px + env(safe-area-inset-bottom));
  background-color: var(--ld-bg);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
}

.tool {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 0;
  color: var(--ld-text);
}

.tool-icon {
  width: 20px;
  height: 20px;
  background-color: var(--ld-text-soft);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: contain;
  mask-size: contain;
  transition: transform 0.12s ease;
}

.tool:active .tool-icon {
  transform: scale(0.88);
}

.tool-label {
  font-size: 13px;
  line-height: 1.2;
  color: var(--ld-text);
}

.icon-highlight {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 20h14'/%3E%3Cpath d='M15.5 4.5l4 4L9 19H5v-4z'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 20h14'/%3E%3Cpath d='M15.5 4.5l4 4L9 19H5v-4z'/%3E%3C/svg%3E");
}

.icon-answer-line {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 18h16'/%3E%3Cpath d='M9 5.5a3 3 0 1 1 5 2.2c-.8.7-1.3 1.2-1.3 2.3'/%3E%3Cpath d='M12.7 13.2h.01'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 18h16'/%3E%3Cpath d='M9 5.5a3 3 0 1 1 5 2.2c-.8.7-1.3 1.2-1.3 2.3'/%3E%3Cpath d='M12.7 13.2h.01'/%3E%3C/svg%3E");
}

.icon-image {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.5' y='4.5' width='17' height='15' rx='2'/%3E%3Ccircle cx='8.5' cy='9.5' r='1.4'/%3E%3Cpath d='M20.5 15.5l-4.8-4.8L5.5 20.5'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.5' y='4.5' width='17' height='15' rx='2'/%3E%3Ccircle cx='8.5' cy='9.5' r='1.4'/%3E%3Cpath d='M20.5 15.5l-4.8-4.8L5.5 20.5'/%3E%3C/svg%3E");
}

.icon-cloze {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 4H5.5v16H9'/%3E%3Cpath d='M15 4h3.5v16H15'/%3E%3Cpath d='M9.5 12h5'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M9 4H5.5v16H9'/%3E%3Cpath d='M15 4h3.5v16H15'/%3E%3Cpath d='M9.5 12h5'/%3E%3C/svg%3E");
}

.icon-choice {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.5' y='4.5' width='17' height='15' rx='2'/%3E%3Cpath d='M7 9.5h.01M7 14.5h.01'/%3E%3Cpath d='M10.5 9.5h6M10.5 14.5h6'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3.5' y='4.5' width='17' height='15' rx='2'/%3E%3Cpath d='M7 9.5h.01M7 14.5h.01'/%3E%3Cpath d='M10.5 9.5h6M10.5 14.5h6'/%3E%3C/svg%3E");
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

/* 选择题类型面板：只留三个选项，字号比默认列表大一点 */
.editor-page :deep(.as-sheet.is-row .as-item) {
  height: 56px;
}

.editor-page :deep(.as-sheet.is-row .as-title) {
  font-size: 16px;
}
</style>
