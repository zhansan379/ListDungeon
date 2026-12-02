<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  createTask,
  updateTask,
  type TaskStepInput,
} from '@/data/commands/taskCommands';
import {
  getTaskDetail,
  listTaskTagUsage,
  type TaskListItem,
  type TaskTagUsage,
} from '@/data/services/taskService';
import {
  MAX_TASK_TAG_LENGTH,
  MAX_TASK_TAGS,
  parseTaskTags,
} from '@/domain/taskMeta';
import type { Difficulty } from '@/domain/types';
import {
  REPEAT_LABELS,
  parseCustomRepeat,
  repeatRuleLabel,
  type CustomRepeatUnit,
  type RepeatRule,
} from '@/domain/repeat';
import { localDate, localDateToEpoch, shiftLocalDate } from '@/domain/time';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { getTimeZone } from '@/platform/device';
import { messageOf } from '@/utils/error';

interface StepDraft {
  id?: string;
  title: string;
  done: boolean;
}

const mode = ref<'create' | 'edit'>('create');
const theme = usePageTheme();
const taskId = ref('');
const loading = ref(true);
const busy = ref(false);
const error = ref('');

const title = ref('');
const difficulty = ref<Difficulty>('normal');
const tags = ref<string[]>([]);
const tagDraft = ref('');
const tagUsage = ref<TaskTagUsage[]>([]);
const dueDate = ref('');
const remindAt = ref<number | null>(null);
const repeatRule = ref('none');
const note = ref('');
const steps = ref<StepDraft[]>([]);
const stepDraft = ref('');
const customInterval = ref(1);
const customUnit = ref<CustomRepeatUnit>('day');
const showCustomRemind = ref(false);
const remindDate = ref('');
const remindTime = ref('09:00');

const difficultyOptions: Array<{
  value: Difficulty;
  label: string;
  xp: number;
}> = [
  { value: 'easy', label: '轻松', xp: 10 },
  { value: 'normal', label: '标准', xp: 20 },
  { value: 'hard', label: '困难', xp: 40 },
];

const difficultyIndex = computed(() =>
  Math.max(
    0,
    difficultyOptions.findIndex((option) => option.value === difficulty.value),
  ),
);

const tagSuggestions = computed(() =>
  tagUsage.value.filter((item) => !tags.value.includes(item.tag)),
);

const tagLimitReached = computed(() => tags.value.length >= MAX_TASK_TAGS);

const repeatRules: RepeatRule[] = [
  'none',
  'daily',
  'weekdays',
  'weekly',
  'monthly',
  'yearly',
  'custom',
];

const reminderLabels = [
  '不提醒',
  '今日晚些时候 12:00',
  '明天 09:00',
  '下周 09:00',
  '选择日期和时间',
];

const remindSheetVisible = ref(false);
const repeatSheetVisible = ref(false);

const remindItems: ActionSheetItem[] = reminderLabels.map((label, index) => ({
  key: String(index),
  label,
}));

const repeatItems: ActionSheetItem[] = repeatRules.map((rule) => ({
  key: rule,
  label: REPEAT_LABELS[rule],
}));

const repeatSelectedKey = computed(() =>
  repeatRule.value.startsWith('custom') ? 'custom' : repeatRule.value,
);

const customUnits: Array<{ value: CustomRepeatUnit; label: string }> = [
  { value: 'day', label: '天' },
  { value: 'week', label: '周' },
  { value: 'month', label: '月' },
  { value: 'year', label: '年' },
];

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function todayAt(hour: number): number {
  const date = new Date();
  date.setHours(hour, 0, 0, 0);
  if (date.getTime() <= Date.now()) date.setDate(date.getDate() + 1);
  return date.getTime();
}

function dayAt(offsetDays: number, hour: number): number {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

function fillForm(task: TaskListItem | null): void {
  title.value = task?.title ?? '';
  difficulty.value =
    task?.difficulty === 'easy' || task?.difficulty === 'hard'
      ? task.difficulty
      : 'normal';
  tags.value = parseTaskTags(task?.tags);
  tagDraft.value = '';
  dueDate.value = task?.due_at ? localDate(task.due_at, getTimeZone()) : '';
  remindAt.value = task?.remind_at ?? null;
  repeatRule.value = task?.repeat_rule ?? 'none';
  note.value = task?.note ?? '';
  steps.value = (task?.steps ?? []).map((step) => ({
    id: step.id,
    title: step.title,
    done: step.done === 1,
  }));
  stepDraft.value = '';
  const custom = parseCustomRepeat(repeatRule.value);
  customInterval.value = custom?.interval ?? 1;
  customUnit.value = custom?.unit ?? 'day';
  showCustomRemind.value = false;
  remindDate.value = localDate(Date.now(), getTimeZone());
  remindTime.value = '09:00';
  error.value = '';
}

async function loadTask(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    const task = await getTaskDetail(db, taskId.value);
    if (!task) throw new Error('TASK_NOT_FOUND');
    fillForm(task);
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    loading.value = false;
    void setupReveal();
  }
}

function onDueChange(event: { detail: { value: string } }): void {
  dueDate.value = event.detail.value;
}

function chooseReminder(): void {
  remindSheetVisible.value = true;
}

function onRemindSelect(key: string): void {
  switch (Number(key)) {
    case 0:
      remindAt.value = null;
      showCustomRemind.value = false;
      break;
    case 1:
      remindAt.value = todayAt(12);
      showCustomRemind.value = false;
      break;
    case 2:
      remindAt.value = dayAt(1, 9);
      showCustomRemind.value = false;
      break;
    case 3:
      remindAt.value = dayAt(7, 9);
      showCustomRemind.value = false;
      break;
    case 4:
      openCustomReminder();
      break;
    default:
      break;
  }
}

function openCustomReminder(): void {
  const base = remindAt.value ?? Date.now();
  remindDate.value = localDate(base, getTimeZone());
  const date = new Date(base);
  remindTime.value = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  showCustomRemind.value = true;
}

function onRemindDate(event: { detail: { value: string } }): void {
  remindDate.value = event.detail.value;
}

function onRemindTime(event: { detail: { value: string } }): void {
  remindTime.value = event.detail.value;
}

function applyCustomReminder(): void {
  if (!remindDate.value || !remindTime.value) return;
  const [hours, minutes] = remindTime.value.split(':').map(Number);
  remindAt.value = localDateToEpoch(remindDate.value, hours ?? 9, minutes ?? 0);
  showCustomRemind.value = false;
}

function reminderText(value: number | null): string {
  if (value === null) return '不提醒';
  const zone = getTimeZone();
  const date = localDate(value, zone);
  const today = localDate(Date.now(), zone);
  const time = `${pad(new Date(value).getHours())}:${pad(
    new Date(value).getMinutes(),
  )}`;
  if (date === today) return `今天 ${time}`;
  if (date === shiftLocalDate(today, 1)) return `明天 ${time}`;
  return `${date.slice(5)} ${time}`;
}

function chooseRepeat(): void {
  repeatSheetVisible.value = true;
}

function onRepeatSelect(key: string): void {
  const rule = repeatRules.find((item) => item === key);
  if (!rule) return;
  if (rule === 'custom') {
    const parsed = parseCustomRepeat(repeatRule.value);
    customInterval.value = parsed?.interval ?? 1;
    customUnit.value = parsed?.unit ?? 'day';
    applyCustomRepeat();
    return;
  }
  repeatRule.value = rule;
}

function applyCustomRepeat(): void {
  const interval = Math.min(365, Math.max(1, Math.round(customInterval.value)));
  customInterval.value = interval;
  repeatRule.value = `custom:${interval}:${customUnit.value}`;
}

function adjustCustomInterval(delta: number): void {
  customInterval.value = Math.min(
    365,
    Math.max(1, customInterval.value + delta),
  );
  applyCustomRepeat();
}

function setCustomUnit(unit: CustomRepeatUnit): void {
  customUnit.value = unit;
  applyCustomRepeat();
}

function unitLabel(unit: CustomRepeatUnit): string {
  return unit === 'day'
    ? '天'
    : unit === 'week'
      ? '周'
      : unit === 'month'
        ? '月'
        : '年';
}

function repeatText(): string {
  return repeatRuleLabel(repeatRule.value);
}

function addStep(): void {
  const text = stepDraft.value.trim();
  if (!text) return;
  steps.value.push({ title: text, done: false });
  stepDraft.value = '';
}

function addTag(): void {
  const tag = tagDraft.value.trim();
  if (!tag) return;
  if (tags.value.length >= MAX_TASK_TAGS) return;
  if (!tags.value.includes(tag)) tags.value.push(tag);
  tagDraft.value = '';
}

function addSuggestedTag(tag: string): void {
  if (tags.value.length >= MAX_TASK_TAGS) return;
  if (!tags.value.includes(tag)) tags.value.push(tag);
}

async function loadTagUsage(): Promise<void> {
  try {
    const db = await getDatabase();
    tagUsage.value = await listTaskTagUsage(db);
  } catch {
    tagUsage.value = [];
  }
}

function removeTag(index: number): void {
  tags.value.splice(index, 1);
}

function removeStep(index: number): void {
  steps.value.splice(index, 1);
}

function toggleStep(step: StepDraft): void {
  step.done = !step.done;
}

async function submit(): Promise<void> {
  if (busy.value) return;
  const trimmedTitle = title.value.trim();
  if (!trimmedTitle) return;

  busy.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    const dueAt = dueDate.value ? localDateToEpoch(dueDate.value) : null;
    const stepInputs: TaskStepInput[] = steps.value
      .filter((step) => step.title.trim())
      .map((step) => ({
        id: step.id,
        title: step.title.trim(),
        done: step.done,
      }));

    if (mode.value === 'create') {
      await createTask(db, makeCommandContext(), {
        title: trimmedTitle,
        difficulty: difficulty.value,
        tags: tags.value,
        dueAt,
        remindAt: remindAt.value,
        repeatRule: repeatRule.value,
        note: note.value.trim() || null,
        steps: stepInputs,
      });
    } else {
      await updateTask(db, makeCommandContext(), {
        taskId: taskId.value,
        title: trimmedTitle,
        difficulty: difficulty.value,
        tags: tags.value,
        dueAt,
        remindAt: remindAt.value,
        repeatRule: repeatRule.value,
        note: note.value.trim() || null,
        steps: stepInputs,
      });
    }

    uni.navigateBack({
      fail: () => uni.reLaunch({ url: '/pages/quest/index' }),
    });
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    busy.value = false;
  }
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/quest/index' }),
  });
}

onLoad((options) => {
  mode.value = options?.mode === 'edit' ? 'edit' : 'create';
  taskId.value = typeof options?.id === 'string' ? options.id : '';
  void loadTagUsage();
  if (mode.value === 'edit') {
    void loadTask();
  } else {
    fillForm(null);
    loading.value = false;
  }
});

let revealObserver: IntersectionObserver | null = null;

/** 表单字段进入视口时淡入上移；无 IntersectionObserver 或减少动态时不处理。 */
async function setupReveal(): Promise<void> {
  revealObserver?.disconnect();
  revealObserver = null;

  if (
    typeof window === 'undefined' ||
    typeof IntersectionObserver === 'undefined'
  ) {
    return;
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    return;
  }

  await nextTick();
  const sections = document.querySelectorAll('.editor-page .form-section');
  if (sections.length === 0) return;

  revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        revealObserver?.unobserve(entry.target);
      }
    },
    { threshold: 0.1, rootMargin: '0px 0px -6% 0px' },
  );
  sections.forEach((section) => revealObserver?.observe(section));
}

onMounted(() => {
  void setupReveal();
});

onUnmounted(() => {
  revealObserver?.disconnect();
  revealObserver = null;
});
</script>

<template>
  <view class="ld-page editor-page" :class="theme.themeClass">
    <view class="ld-appbar">
      <text class="ld-appbar-action is-quiet" @click="goBack">取消</text>
      <text class="ld-appbar-title">{{
        mode === 'create' ? '新增冒险任务' : '编辑任务'
      }}</text>
      <view class="ld-appbar-actions">
        <text
          class="ld-appbar-action"
          :class="{ 'is-disabled': !title.trim() || busy || loading }"
          @click="submit"
          >{{ mode === 'create' ? '完成' : '保存' }}</text
        >
      </view>
    </view>

    <view v-if="loading" class="empty">正在加载任务…</view>

    <view v-else-if="error && mode === 'edit' && !title" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="loadTask">重试</PixelButton>
    </view>

    <view v-else class="form-body">
      <view class="form-section">
        <text class="field-label">标题</text>
        <input
          v-model="title"
          class="form-input"
          placeholder="要完成什么？"
          :maxlength="60"
        />
      </view>

      <view class="form-section">
        <text class="field-label">描述</text>
        <textarea
          v-model="note"
          class="form-textarea"
          placeholder="补充目标、材料或背景（可选）"
          :maxlength="300"
        />
      </view>

      <view class="form-section section-subtasks">
        <view class="field-head">
          <text class="field-label is-inline">子任务</text>
          <text v-if="steps.length" class="field-count"
            >{{ steps.length }} 步</text
          >
        </view>
        <view class="form-card">
          <view
            v-for="(step, index) in steps"
            :key="step.id ?? index"
            class="step-row"
          >
            <view
              class="step-check"
              :class="{ 'is-done': step.done }"
              @click="toggleStep(step)"
            >
              <text v-if="step.done" class="step-mark editor-legacy">✓</text>
              <PixelIcon
                v-if="step.done"
                class="editor-pixel"
                name="check"
                :size="10"
                tone="on-accent"
              />
            </view>
            <input v-model="step.title" class="step-input" :maxlength="60" />
            <text class="step-remove editor-legacy" @click="removeStep(index)"
              >×</text
            >
            <view
              class="step-remove-pixel editor-pixel"
              @click="removeStep(index)"
            >
              <PixelIcon name="close" :size="12" tone="danger" />
            </view>
          </view>
          <view class="add-row">
            <view class="add-icon" @click="addStep">
              <text class="icon-plus editor-legacy">+</text>
              <PixelIcon
                class="editor-pixel"
                name="plus"
                :size="12"
                tone="on-accent"
              />
            </view>
            <input
              v-model="stepDraft"
              class="add-input"
              placeholder="添加子任务"
              :maxlength="60"
              confirm-type="done"
              @confirm="addStep"
            />
          </view>
        </view>
      </view>

      <view class="form-section">
        <view class="field-grid">
          <view class="field-col">
            <text class="field-label">截止日期</text>
            <picker
              class="field-picker"
              mode="date"
              :value="dueDate"
              @change="onDueChange"
            >
              <view class="form-pill" :class="{ 'is-empty': !dueDate }">
                <text class="pill-text">{{ dueDate || '未设置' }}</text>
                <text class="pill-arrow">›</text>
              </view>
            </picker>
            <text v-if="dueDate" class="field-clear" @click="dueDate = ''"
              >清除</text
            >
          </view>
          <view class="field-col">
            <text class="field-label">提醒</text>
            <view
              class="form-pill"
              :class="{ 'is-empty': remindAt === null }"
              @click="chooseReminder"
            >
              <PixelIcon
                name="alarm"
                :size="14"
                tone="muted"
                class="pill-icon editor-pixel"
              />
              <text class="pill-text">{{ reminderText(remindAt) }}</text>
              <text class="pill-arrow">›</text>
            </view>
          </view>
        </view>
        <view v-if="showCustomRemind" class="custom-remind">
          <picker mode="date" :value="remindDate" @change="onRemindDate">
            <view class="date-chip">{{ remindDate }}</view>
          </picker>
          <picker mode="time" :value="remindTime" @change="onRemindTime">
            <view class="date-chip">{{ remindTime }}</view>
          </picker>
          <text class="custom-confirm" @click="applyCustomReminder">确定</text>
        </view>
      </view>

      <view class="form-section">
        <text class="field-label">重复</text>
        <view
          class="form-pill"
          :class="{ 'is-empty': repeatRule === 'none' }"
          @click="chooseRepeat"
        >
          <text class="pill-text">{{ repeatText() }}</text>
          <text class="pill-arrow">›</text>
        </view>

        <view v-if="repeatRule.startsWith('custom:')" class="custom-repeat">
          <view class="custom-repeat-row">
            <text class="custom-label">每</text>
            <view class="stepper">
              <text class="step-btn" @click="adjustCustomInterval(-1)"
                ><text class="icon-minus">−</text></text
              >
              <text class="step-value">{{ customInterval }}</text>
              <text class="step-btn" @click="adjustCustomInterval(1)"
                ><text class="icon-plus-wide">＋</text></text
              >
            </view>
            <view class="unit-row">
              <view
                v-for="unit in customUnits"
                :key="unit.value"
                class="unit-chip"
                :class="{ 'is-active': customUnit === unit.value }"
                @click="setCustomUnit(unit.value)"
              >
                <text class="unit-label">{{ unit.label }}</text>
              </view>
            </view>
          </view>
          <text class="form-hint">
            每 {{ customInterval }} {{ unitLabel(customUnit) }}生成下期任务
          </text>
        </view>
      </view>

      <view class="form-section">
        <text class="field-label">难度与经验</text>
        <view class="seg-track">
          <view
            class="seg-indicator"
            :style="{ transform: `translateX(${difficultyIndex * 100}%)` }"
          />
          <view
            v-for="option in difficultyOptions"
            :key="option.value"
            class="seg-item"
            :class="{ 'is-active': difficulty === option.value }"
            @click="difficulty = option.value"
          >
            <text class="seg-label">{{ option.label }}</text>
            <text class="seg-xp">+{{ option.xp }}</text>
          </view>
        </view>
      </view>

      <view class="form-section section-tags">
        <text class="field-label">标签</text>
        <view class="form-card tag-card">
          <view v-if="tags.length" class="tag-list">
            <text v-for="(tag, index) in tags" :key="tag" class="tag-chip">
              {{ tag }}
              <text class="tag-remove" @click="removeTag(index)">×</text>
            </text>
          </view>
          <view class="add-row">
            <view class="add-icon" @click="addTag">
              <text class="icon-plus editor-legacy">+</text>
              <PixelIcon
                class="editor-pixel"
                name="plus"
                :size="12"
                tone="on-accent"
              />
            </view>
            <input
              v-model="tagDraft"
              class="add-input"
              placeholder="添加标签"
              :maxlength="MAX_TASK_TAG_LENGTH"
              confirm-type="done"
              @confirm="addTag"
            />
          </view>
          <scroll-view
            v-if="tagSuggestions.length && !tagLimitReached"
            scroll-x
            class="tag-suggest"
            :show-scrollbar="false"
          >
            <view class="tag-suggest-track">
              <view
                v-for="item in tagSuggestions"
                :key="item.tag"
                class="tag-suggest-chip"
                @click="addSuggestedTag(item.tag)"
              >
                <text class="tag-suggest-plus">+</text>
                <text>{{ item.tag }}</text>
              </view>
            </view>
          </scroll-view>
        </view>
      </view>

      <text v-if="error" class="form-error">{{ error }}</text>
    </view>

    <ActionSheet
      :visible="remindSheetVisible"
      :items="remindItems"
      @select="onRemindSelect"
      @close="remindSheetVisible = false"
    />

    <ActionSheet
      :visible="repeatSheetVisible"
      :items="repeatItems"
      :selected-key="repeatSelectedKey"
      @select="onRepeatSelect"
      @close="repeatSheetVisible = false"
    />
  </view>
</template>

<style scoped>
.editor-page {
  padding-bottom: 28px;
}

.field-label {
  display: block;
  margin: 16px 0 8px;
  font-size: var(--ld-fs-caption);
  color: var(--ld-text-soft);
}

.field-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.field-head .field-label {
  margin-bottom: 8px;
}

.field-count {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.form-input {
  height: 44px;
  padding: 0 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
}

.form-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
  background-color: transparent;
}

.form-textarea {
  width: 100%;
  height: 104px;
  padding: 10px 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: var(--ld-fs-body-sm);
  line-height: 1.6;
  color: var(--ld-ink);
}

.form-textarea :deep(textarea) {
  width: 100%;
  height: 100%;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.6;
  color: var(--ld-ink);
  background-color: transparent;
}

.form-card {
  padding: 2px 12px 6px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.field-grid {
  display: flex;
}

.field-col {
  flex: 1;
  min-width: 0;
}

.field-col + .field-col {
  margin-left: 10px;
}

.field-picker {
  display: block;
}

.form-pill {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: 0 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
}

.form-pill.is-empty .pill-text {
  color: var(--ld-muted);
}

.pill-text {
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.pill-icon {
  margin-right: 6px;
}

.pill-arrow {
  margin-left: 6px;
  font-size: var(--ld-fs-icon-xs);
  color: var(--ld-muted);
}

.field-clear {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-danger-text);
}

.seg-track {
  position: relative;
  display: flex;
  padding: 4px;
  background-color: var(--ld-bg-alt);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.seg-indicator {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc((100% - 8px) / 3);
  background-color: var(--ld-accent-soft);
  border-radius: var(--ld-radius);
  transition: transform 0.26s cubic-bezier(0.4, 0, 0.2, 1);
}

.seg-item {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: baseline;
  justify-content: center;
  flex: 1;
  padding: 8px 0;
  text-align: center;
  border-radius: var(--ld-radius);
}

.seg-label {
  display: block;
  font-size: var(--ld-fs-body-sm);
  font-weight: 700;
  color: var(--ld-ink);
}

.seg-xp {
  display: inline;
  margin: 0 0 0 4px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-text-soft);
}

.tag-card {
  padding-bottom: 6px;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
}

.tag-chip {
  padding: 2px 8px;
  margin: 6px 6px 0 0;
  font-size: var(--ld-fs-micro);
  color: var(--ld-ink);
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.tag-remove {
  margin-left: 6px;
  color: var(--ld-muted);
}

.add-row {
  display: flex;
  align-items: center;
  padding: 4px 0;
}

.add-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  margin-right: 10px;
  flex-shrink: 0;
  font-size: var(--ld-fs-icon-xs);
  font-weight: 700;
  line-height: 1;
  color: var(--ld-panel);
  background-color: var(--ld-ink);
  border-radius: 999px;
}

.add-input {
  flex: 1;
  height: 30px;
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
}

.tag-suggest {
  width: 100%;
  height: 36px;
  margin-top: 2px;
  border-top: 1px solid var(--ld-line);
  white-space: nowrap;
}

.tag-suggest-track {
  display: inline-flex;
  align-items: center;
  height: 36px;
}

.tag-suggest-chip {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  margin-right: 6px;
  font-size: var(--ld-fs-note);
  color: var(--ld-text-soft);
  border: 1px dashed var(--ld-line);
  border-radius: var(--ld-radius);
}

.tag-suggest-plus {
  margin-right: 3px;
  font-size: var(--ld-fs-note);
  font-weight: 700;
  color: var(--ld-muted);
}

.custom-remind {
  display: flex;
  align-items: center;
  margin-top: 10px;
}

.date-chip {
  margin-right: 8px;
  padding: 8px 10px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: var(--ld-fs-caption);
  color: var(--ld-ink);
}

.custom-confirm {
  font-size: var(--ld-fs-note);
  color: var(--ld-accent);
}

.custom-repeat {
  margin-top: 10px;
  padding: 10px;
  background-color: var(--ld-bg-alt);
  border: var(--ld-stroke-w) solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.custom-repeat-row {
  display: flex;
  align-items: center;
}

.custom-label {
  margin-right: 6px;
  font-size: var(--ld-fs-caption);
  color: var(--ld-text-soft);
}

.step-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  line-height: 1;
  font-size: var(--ld-fs-section);
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.step-value {
  min-width: 34px;
  text-align: center;
  font-size: var(--ld-fs-body-sm);
  font-weight: 700;
  color: var(--ld-ink);
}

.unit-row {
  display: flex;
  margin-left: 10px;
}

.unit-chip {
  margin-right: 4px;
  padding: 3px 8px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.unit-chip.is-active {
  background-color: var(--ld-accent-soft);
  box-shadow: inset 0 0 0 2px var(--ld-accent);
}

.unit-label {
  font-size: var(--ld-fs-note);
  color: var(--ld-ink);
}

.step-row {
  display: flex;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px dashed var(--ld-line);
}

.step-row:first-child {
  padding-top: 0;
}

.step-input {
  flex: 1;
  height: 30px;
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
}

.step-remove {
  padding: 0 4px;
  font-size: var(--ld-fs-section);
  color: var(--ld-danger-text);
}

.step-remove-pixel {
  display: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  color: var(--ld-danger-text);
}

.editor-pixel {
  display: none;
}

.theme-paper .editor-pixel {
  display: flex;
}

.theme-paper .editor-legacy {
  display: none;
}

.form-hint {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-micro);
  line-height: 1.5;
  color: var(--ld-muted);
}

.form-error {
  display: block;
  margin-top: 8px;
  font-size: var(--ld-fs-note);
  color: var(--ld-danger-text);
}
</style>
