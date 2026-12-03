<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  choiceKind,
  parseFlashcard,
  renderMarkdown,
  shuffleChoices,
  splitMarkdownImages,
} from '@/utils/flashcardMarkdown';
import ImageViewer from './ImageViewer.vue';

const props = defineProps<{
  front: string;
  back: string;
  revealed: boolean;
  /** 预览页自己提供答案开关时，隐藏卡内「题型 / 点此显示答案」行 */
  hideChoiceFooter?: boolean;
  /** 由外层统一渲染图片查看器，避免卡片 transform 把 fixed 定位困住 */
  externalViewer?: boolean;
}>();

const emit = defineEmits<{
  reveal: [];
  preview: [{ images: string[]; index: number }];
}>();

const parsed = computed(() => parseFlashcard(props.front, props.back));
const { t } = useI18n();
const selected = ref<number[]>([]);
const shuffled = computed(() => shuffleChoices(parsed.value.choices));
const kind = computed(() => choiceKind(parsed.value.choices));
const isMultiple = computed(() => kind.value === 'multiple');
const choiceLabel = computed(() => {
  if (kind.value === 'judge') return t('components.flashJudge');
  return isMultiple.value
    ? t('components.flashMultiple')
    : t('components.flashSingle');
});

type RenderSegment =
  | { type: 'text'; html: string }
  | { type: 'image'; src: string; alt: string };

function toSegments(
  text: string,
  mode: 'question' | 'answer',
): RenderSegment[] {
  return splitMarkdownImages(text).map((segment) =>
    segment.type === 'image'
      ? segment
      : { type: 'text' as const, html: renderMarkdown(segment.text, mode) },
  );
}

const questionSegments = computed(() =>
  toSegments(parsed.value.question, 'question'),
);
const answerSegments = computed(() =>
  toSegments(parsed.value.answer, 'answer'),
);

const cardImages = computed(() => {
  const question = questionSegments.value
    .filter((segment) => segment.type === 'image')
    .map((segment) => segment.src);
  if (!props.revealed) return question;
  const answer = answerSegments.value
    .filter((segment) => segment.type === 'image')
    .map((segment) => segment.src);
  return [...question, ...answer];
});

// 不要用 answerSegments 判断：那会在未揭晓时就把整段答案 Markdown 渲染出来
const hasAnswer = computed(() => parsed.value.answer.trim().length > 0);

const viewerVisible = ref(false);
const viewerIndex = ref(0);

function openImage(src: string): void {
  const index = cardImages.value.indexOf(src);
  const target = index >= 0 ? index : 0;
  if (props.externalViewer) {
    emit('preview', { images: cardImages.value, index: target });
    return;
  }
  viewerIndex.value = target;
  viewerVisible.value = true;
}

watch(
  () => [props.front, props.back],
  () => {
    selected.value = [];
    viewerVisible.value = false;
  },
);

watch(
  () => props.revealed,
  (value) => {
    if (!value) selected.value = [];
  },
);

function isSelected(index: number): boolean {
  return selected.value.includes(index);
}

function choose(index: number): void {
  if (props.revealed) return;
  if (isMultiple.value) {
    selected.value = isSelected(index)
      ? selected.value.filter((item) => item !== index)
      : [...selected.value, index];
    return;
  }
  selected.value = isSelected(index) ? [] : [index];
}
</script>

<template>
  <view class="flashcard-view">
    <view v-if="parsed.isChoice" class="choice-question">
      <rich-text
        v-if="parsed.questionHtml"
        class="md-body"
        :nodes="revealed ? parsed.questionRevealedHtml : parsed.questionHtml"
      />

      <view class="choice-list">
        <view
          v-for="option in shuffled"
          :key="option.index"
          class="choice-row"
          :class="{
            'is-selected': isSelected(option.index),
            'is-correct': revealed && option.correct,
            'is-wrong': revealed && isSelected(option.index) && !option.correct,
          }"
          @touchstart.stop
          @mousedown.stop
          @click="choose(option.index)"
        >
          <view class="choice-radio" />
          <rich-text class="choice-text" :nodes="option.html" />
        </view>
      </view>

      <view
        v-if="!hideChoiceFooter"
        class="choice-footer"
        @touchstart.stop
        @mousedown.stop
        @click="!revealed && emit('reveal')"
      >
        <text class="choice-type">{{ choiceLabel }}</text>
        <text v-if="!revealed" class="choice-action">{{
          t('components.flashReveal')
        }}</text>
      </view>
    </view>

    <template v-if="!parsed.isChoice">
      <template
        v-for="(segment, index) in questionSegments"
        :key="`q-${index}`"
      >
        <rich-text
          v-if="segment.type === 'text'"
          class="md-body"
          :nodes="segment.html"
        />
        <image
          v-else
          class="card-image"
          :src="segment.src"
          mode="widthFix"
          lazy-load
          @touchstart.stop
          @mousedown.stop
          @click="openImage(segment.src)"
        />
      </template>
    </template>

    <view v-if="revealed && hasAnswer" class="answer-block">
      <text class="answer-label">{{ t('components.flashAnswer') }}</text>
      <template v-for="(segment, index) in answerSegments" :key="`a-${index}`">
        <rich-text
          v-if="segment.type === 'text'"
          class="md-body"
          :nodes="segment.html"
        />
        <image
          v-else
          class="card-image"
          :src="segment.src"
          mode="widthFix"
          lazy-load
          @touchstart.stop
          @mousedown.stop
          @click="openImage(segment.src)"
        />
      </template>
    </view>

    <ImageViewer
      v-if="!externalViewer"
      v-model:visible="viewerVisible"
      v-model:index="viewerIndex"
      :images="cardImages"
    />
  </view>
</template>

<style scoped>
.flashcard-view {
  color: var(--ld-ink);
}

.md-body {
  display: block;
  font-size: var(--ld-fs-section);
  line-height: 1.7;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.card-image {
  display: block;
  width: 100%;
  margin: 8px 0;
  border-radius: 4px;
  background-color: var(--ld-bg-alt);
}

.choice-question > .md-body {
  margin-bottom: 10px;
}

.choice-list {
  display: flex;
  flex-direction: column;
}

.choice-row {
  display: flex;
  align-items: center;
  min-height: 48px;
  padding: 9px 12px;
  margin-top: 7px;
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.choice-radio {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  margin-right: 12px;
  background-color: var(--ld-surface);
  border: 2px solid var(--ld-accent);
  border-radius: 999px;
}

.choice-row.is-selected .choice-radio {
  box-shadow: inset 0 0 0 4px var(--ld-surface);
  background-color: var(--ld-accent);
}

.choice-row.is-correct {
  border-color: var(--ld-success);
  background-color: var(--ld-accent-soft);
}

.choice-row.is-correct .choice-radio {
  border-color: var(--ld-success);
  background-color: var(--ld-success);
  box-shadow: inset 0 0 0 4px var(--ld-surface);
}

.choice-row.is-wrong {
  border-color: var(--ld-danger);
  background-color: var(--ld-danger-soft);
}

.choice-row.is-wrong .choice-radio {
  border-color: var(--ld-danger);
  background-color: var(--ld-danger);
  box-shadow: inset 0 0 0 4px var(--ld-surface);
}

.choice-text {
  flex: 1;
  min-width: 0;
  font-size: var(--ld-fs-section);
  line-height: 1.6;
  color: var(--ld-ink);
}

.choice-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 42px;
  margin-top: 9px;
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.choice-type {
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.choice-action {
  font-size: var(--ld-fs-caption);
  color: var(--ld-accent-dark);
}

.answer-block {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed var(--ld-line);
}

.answer-label {
  display: block;
  margin-bottom: 6px;
  font-size: var(--ld-fs-micro);
  letter-spacing: 1px;
  color: var(--ld-muted);
}
</style>
