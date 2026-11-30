<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { parseFlashcard } from '@/utils/flashcardMarkdown';

const props = defineProps<{
  front: string;
  back: string;
  revealed: boolean;
}>();

const emit = defineEmits<{ reveal: [] }>();

const parsed = computed(() => parseFlashcard(props.front, props.back));
const selected = ref<number | null>(null);

watch(
  () => [props.front, props.back],
  () => {
    selected.value = null;
  },
);

watch(
  () => props.revealed,
  (value) => {
    if (!value) selected.value = null;
  },
);

function choose(index: number): void {
  if (props.revealed) return;
  selected.value = selected.value === index ? null : index;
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
          v-for="option in parsed.choices"
          :key="option.index"
          class="choice-row"
          :class="{
            'is-selected': selected === option.index,
            'is-correct': revealed && option.correct,
            'is-wrong':
              revealed && selected === option.index && !option.correct,
          }"
          @click="choose(option.index)"
        >
          <view class="choice-radio" />
          <rich-text class="choice-text" :nodes="option.html" />
        </view>
      </view>

      <view class="choice-footer" @click="!revealed && emit('reveal')">
        <text class="choice-type">单选题</text>
        <text v-if="!revealed" class="choice-action">点此显示答案</text>
      </view>
    </view>

    <rich-text
      v-else
      class="md-body"
      :nodes="revealed ? parsed.questionRevealedHtml : parsed.questionHtml"
    />

    <view v-if="revealed && parsed.answerHtml" class="answer-block">
      <text class="answer-label">答案</text>
      <rich-text class="md-body" :nodes="parsed.answerHtml" />
    </view>
  </view>
</template>

<style scoped>
.flashcard-view {
  color: var(--ld-ink);
}

.md-body {
  display: block;
  font-size: 15px;
  line-height: 1.7;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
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
  font-size: 15px;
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
  font-size: 11px;
  color: var(--ld-muted);
}

.choice-action {
  font-size: 12px;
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
  font-size: 10px;
  letter-spacing: 1px;
  color: var(--ld-muted);
}
</style>
