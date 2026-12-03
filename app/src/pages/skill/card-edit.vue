<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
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
const { t } = useI18n();
const clozeToken = computed(() => `{{${t('skill.cardEdit.clozeWord')}}}`);
const editorPlaceholder = computed(() =>
  t('skill.cardEdit.editorPlaceholder', { cloze: clozeToken.value }),
);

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

/**
 * App 端 100vh 不随软键盘重算，键盘弹起只能靠窗口高度反推。
 * keyboardHeight 由 onKeyboardHeightChange 持续更新，页面高度 = 窗口高 - 键盘高。
 */
const viewportHeight = ref(0);
const keyboardHeight = ref(0);

const choiceTypeItems = computed<ActionSheetItem[]>(() => [
  { key: 'single', label: t('skill.cardEdit.single') },
  { key: 'multiple', label: t('skill.cardEdit.multiple') },
  { key: 'judge', label: t('skill.cardEdit.judge') },
]);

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

function readViewportHeight(): void {
  try {
    const info =
      typeof (uni as any).getWindowInfo === 'function'
        ? (uni as any).getWindowInfo()
        : uni.getSystemInfoSync();
    const height = Number(info?.windowHeight);
    if (Number.isFinite(height) && height > 0) viewportHeight.value = height;
  } catch {
    viewportHeight.value = 0;
  }
}

function onKeyboardHeightChange(res: { height: number }): void {
  keyboardHeight.value = Math.max(0, Number(res?.height) || 0);
}

/** 编辑模式固定高度：顶部栏始终可见，工具栏贴键盘上沿，输入框吃剩余空间。 */
const pageStyle = computed(() => {
  if (mode.value !== 'edit' || viewportHeight.value <= 0) return {};
  const height = Math.max(viewportHeight.value - keyboardHeight.value, 200);
  return { height: `${height}px`, minHeight: `${height}px` };
});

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
    uni.showToast({ title: t('skill.cardEdit.contentTooLong'), icon: 'none' });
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

onMounted(() => {
  readViewportHeight();
  (uni as any).onKeyboardHeightChange?.(onKeyboardHeightChange);
});

onUnmounted(() => {
  (uni as any).offKeyboardHeightChange?.(onKeyboardHeightChange);
});

function insertHighlight(): void {
  insert(t('skill.cardEdit.highlightInsert'));
}

function insertCloze(): void {
  insert(clozeToken.value);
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
    insert(t('skill.cardEdit.choiceMultipleTemplate'));
    return;
  }
  if (key === 'judge') {
    insert(t('skill.cardEdit.choiceJudgeTemplate'));
    return;
  }
  insert(t('skill.cardEdit.choiceSingleTemplate'));
}

function insertImage(): void {
  imageUrl.value = '';
  showImage.value = true;
}

function confirmImage(): void {
  const url = imageUrl.value.trim();
  if (url) insert(`\n![${t('skill.cardEdit.imageAlt')}](${url})\n`);
  showImage.value = false;
}

async function chooseLocalImage(): Promise<void> {
  if (pickingImage.value) return;
  pickingImage.value = true;
  try {
    const dataUrl = await pickImageAsDataUrl();
    if (!dataUrl) return;
    insert(`\n![${t('skill.cardEdit.imageAlt')}](${dataUrl})\n`);
    showImage.value = false;
  } catch (errorValue) {
    const message = messageOf(errorValue);
    uni.showToast({
      title:
        message === 'IMAGE_TOO_LARGE'
          ? t('skill.cardEdit.imageTooLarge')
          : t('skill.cardEdit.imageReadFailed'),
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
    :style="pageStyle"
  >
    <view class="ld-appbar">
      <ThemeIcon
        class="ld-appbar-back"
        name="arrow-left"
        glyph="‹"
        :size="20"
        @click="goBack"
      />
      <view class="ld-appbar-title mode-switch">
        <text
          class="mode-item"
          :class="{ 'is-active': mode === 'edit' }"
          @click="setMode('edit')"
          >{{ t('common.edit') }}</text
        >
        <text
          class="mode-item"
          :class="{ 'is-active': mode === 'preview' }"
          @click="setMode('preview')"
          >{{ t('common.preview') }}</text
        >
      </view>
      <view class="ld-appbar-actions">
        <text
          class="ld-appbar-action"
          :class="{ 'is-disabled': !canSave }"
          @click="save"
          >{{ saving ? t('skill.cardEdit.saving') : t('common.save') }}</text
        >
      </view>
    </view>

    <view class="meta-row">
      <scroll-view scroll-x class="chapter-scroll" :show-scrollbar="false">
        <view
          class="chapter-chip"
          :class="{ 'is-active': chapterId === null }"
          @click="chapterId = null"
          >{{ t('skill.study.ungrouped') }}</view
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
        :placeholder="editorPlaceholder"
        :maxlength="BODY_MAX"
        :adjust-position="false"
        @input="trackCursor($event)"
        @blur="trackCursor($event)"
      />
      <text class="char-count">{{
        t('skill.cardEdit.charCount', { count: charCount })
      }}</text>
    </view>

    <view v-else class="preview-wrap">
      <view class="preview-card">
        <FlashcardView
          :front="body"
          :back="''"
          :revealed="previewRevealed"
          hide-choice-footer
          @reveal="previewRevealed = true"
        />
      </view>
    </view>

    <view v-if="mode === 'edit'" class="toolbar">
      <view class="tool" @click="insertHighlight">
        <view class="tool-icon icon-highlight" />
        <PixelIcon class="tool-pixel" name="highlight" :size="18" tone="soft" />
        <text class="tool-label">{{ t('skill.cardEdit.toolHighlight') }}</text>
      </view>
      <view class="tool" @click="insertAnswerLine">
        <view class="tool-icon icon-answer-line" />
        <PixelIcon
          class="tool-pixel"
          name="answer-line"
          :size="18"
          tone="soft"
        />
        <text class="tool-label">{{ t('skill.cardEdit.toolAnswerLine') }}</text>
      </view>
      <view class="tool" @click="insertImage">
        <view class="tool-icon icon-image" />
        <PixelIcon class="tool-pixel" name="image" :size="18" tone="soft" />
        <text class="tool-label">{{ t('skill.cardEdit.toolImage') }}</text>
      </view>
      <view class="tool" @click="insertCloze">
        <view class="tool-icon icon-cloze" />
        <PixelIcon class="tool-pixel" name="cloze" :size="18" tone="soft" />
        <text class="tool-label">{{ t('skill.cardEdit.toolCloze') }}</text>
      </view>
      <view class="tool" @click="insertChoice">
        <view class="tool-icon icon-choice" />
        <PixelIcon class="tool-pixel" name="choice" :size="18" tone="soft" />
        <text class="tool-label">{{ t('skill.cardEdit.toolChoice') }}</text>
      </view>
    </view>

    <view v-else class="preview-bottom">
      <PixelButton block @click="previewRevealed = !previewRevealed">
        {{
          previewRevealed
            ? t('skill.cardEdit.collapseAnswer')
            : t('skill.cardEdit.viewAnswer')
        }}
      </PixelButton>
    </view>

    <PixelModal
      :visible="showImage"
      :title="t('skill.cardEdit.insertImageTitle')"
      @close="showImage = false"
    >
      <PixelButton block :disabled="pickingImage" @click="chooseLocalImage"
        >{{
          pickingImage
            ? t('skill.cardEdit.processing')
            : t('skill.cardEdit.chooseFromAlbum')
        }}
      </PixelButton>
      <view class="image-link">
        <PixelInput
          v-model="imageUrl"
          :placeholder="t('skill.cardEdit.imageUrlPlaceholder')"
          :maxlength="500"
          @confirm="confirmImage"
        />
      </view>
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showImage = false">{{
          t('common.cancel')
        }}</PixelButton>
        <PixelButton :disabled="!imageUrl.trim()" @click="confirmImage">{{
          t('skill.cardEdit.insertLink')
        }}</PixelButton>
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

/* 编辑模式铺满整页：高度由脚本按「窗口高度 - 键盘高度」写入（:style），
   输入框吃剩余高度，顶部栏不被顶出，工具栏留在文档流里贴键盘上沿。 */
.editor-page.is-editing {
  display: flex;
  flex-direction: column;
  padding-bottom: 0;
}

.mode-switch {
  display: flex;
  padding: 2px;
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
}

.mode-item {
  padding: 4px 12px;
  font-size: var(--ld-fs-caption);
  color: var(--ld-muted);
}

.mode-item.is-active {
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  box-shadow: 0 1px 3px var(--ld-shadow);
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
  font-size: var(--ld-fs-note);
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
  font-size: var(--ld-fs-micro);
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
  font-size: var(--ld-fs-body);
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
  font-size: var(--ld-fs-micro);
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

/* 工具栏跟随页面高度，不再 fixed：键盘弹起时页面变矮，它自然落到键盘上沿 */
.toolbar {
  display: flex;
  flex-shrink: 0;
  width: auto;
  margin-right: -16px;
  margin-left: -16px;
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
  transition: transform var(--ld-dur-tap) var(--ld-ease-feedback);
}

.tool:active .tool-icon {
  transform: scale(0.88);
}

.tool-pixel {
  display: none;
  transition: transform var(--ld-dur-tap) var(--ld-ease-feedback);
}

.tool:active .tool-pixel {
  transform: scale(0.88);
}

.theme-paper .tool-icon {
  display: none;
}

.theme-paper .tool-pixel {
  display: block;
}

.tool-label {
  font-size: var(--ld-fs-body-sm);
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
  font-size: var(--ld-fs-caption);
  color: var(--ld-danger-deep);
}
</style>
