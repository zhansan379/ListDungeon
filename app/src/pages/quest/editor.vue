<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useQuestViewPrefsStore } from '@/stores/questViewPrefs';
import { useUiModeStore } from '@/stores/uiMode';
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
  QUADRANTS,
  parseQuadrant,
  quadrantMeta,
  type Quadrant,
} from '@/domain/quadrant';
import {
  dayOfMonth,
  encodeRepeatSpec,
  firstOccurrence,
  parseRepeatSpec,
  weekdayOf,
  type CustomRepeatUnit,
  type RepeatMode,
  type RepeatSpec,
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
const questView = useQuestViewPrefsStore();
const ui = useUiModeStore();
const { t } = useI18n();
const taskId = ref('');
const loading = ref(true);
const busy = ref(false);
const error = ref('');

const title = ref('');
const difficulty = ref<Difficulty>('normal');
const quadrant = ref<Quadrant | null>(null);
const tags = ref<string[]>([]);
const tagDraft = ref('');
const tagUsage = ref<TaskTagUsage[]>([]);
const dueDate = ref('');
const remindAt = ref<number | null>(null);
const repeatRule = ref('none');
const repeatMode = ref<RepeatMode>('none');
const repeatDays = ref<number[]>([]);
const rangeStart = ref('');
const rangeEnd = ref('');
const note = ref('');
const steps = ref<StepDraft[]>([]);
const stepDraft = ref('');
const remindDraft = ref(Date.now());
const remindPickerRef = ref<{ open: () => void } | null>(null);

const difficultyOptions = computed<
  Array<{ value: Difficulty; label: string; xp: number }>
>(() => [
  { value: 'easy', label: t('quest.editor.difficultyEasy'), xp: 10 },
  { value: 'normal', label: t('quest.editor.difficultyNormal'), xp: 20 },
  { value: 'hard', label: t('quest.editor.difficultyHard'), xp: 40 },
]);

const difficultyIndex = computed(() =>
  Math.max(
    0,
    difficultyOptions.value.findIndex(
      (option) => option.value === difficulty.value,
    ),
  ),
);

const tagSuggestions = computed(() =>
  tagUsage.value.filter((item) => !tags.value.includes(item.tag)),
);

const tagLimitReached = computed(() => tags.value.length >= MAX_TASK_TAGS);

const repeatModes: RepeatMode[] = [
  'none',
  'daily',
  'weekly',
  'monthly',
  'range',
];

const REPEAT_I18N: Record<RepeatMode, string> = {
  none: 'domain.repeatNone',
  daily: 'domain.repeatDaily',
  weekdays: 'domain.repeatWeekdays',
  weekly: 'domain.repeatWeekly',
  monthly: 'domain.repeatMonthly',
  yearly: 'domain.repeatYearly',
  custom: 'domain.repeatCustom',
  range: 'domain.repeatCustom',
};

function repeatLabel(mode: RepeatMode): string {
  return t(REPEAT_I18N[mode] ?? 'domain.repeatNone');
}

const reminderLabels = computed(() => [
  t('quest.editor.notRemind'),
  t('quest.editor.in10Min'),
  t('quest.editor.in30Min'),
  t('quest.editor.in1Hour'),
  t('quest.editor.tomorrow9'),
  t('quest.editor.pickDateTime'),
]);

const remindSheetVisible = ref(false);
const quadrantSheetVisible = ref(false);

const quadrantItems = computed<ActionSheetItem[]>(() => [
  ...QUADRANTS.map((item) => ({
    key: item.key,
    label: t(`domain.quadrant${item.key.toUpperCase()}`),
  })),
  { key: 'none', label: t('quest.editor.unclassified') },
]);

const quadrantLabel = computed(() => {
  const meta = quadrantMeta(quadrant.value);
  return meta
    ? t(`domain.quadrant${meta.key.toUpperCase()}`)
    : t('quest.editor.unclassified');
});

function selectQuadrant(key: string): void {
  quadrant.value = key === 'none' ? null : parseQuadrant(key);
}

const remindItems = computed<ActionSheetItem[]>(() =>
  reminderLabels.value.map((label, index) => ({
    key: String(index),
    label,
  })),
);

const repeatIndex = computed(() => {
  const index = repeatModes.findIndex((item) => item === repeatMode.value);
  return index < 0 ? 0 : index;
});

/** 日期字段的含义跟着重复状态走：有重复是周期开始日，无重复是这条待办的可用日。 */
const isRepeating = computed(() => repeatMode.value !== 'none');

const WEEKDAY_LABELS = computed(() => [
  t('quest.editor.weekday0'),
  t('quest.editor.weekday1'),
  t('quest.editor.weekday2'),
  t('quest.editor.weekday3'),
  t('quest.editor.weekday4'),
  t('quest.editor.weekday5'),
  t('quest.editor.weekday6'),
]);
const WEEKDAY_SHORT = computed(() => [
  t('quest.editor.weekdayShort0'),
  t('quest.editor.weekdayShort1'),
  t('quest.editor.weekdayShort2'),
  t('quest.editor.weekdayShort3'),
  t('quest.editor.weekdayShort4'),
  t('quest.editor.weekdayShort5'),
  t('quest.editor.weekdayShort6'),
]);

/** 12-05 周五；跨年时补年份。 */
function formatShortDate(epoch: number, zone: string): string {
  const date = localDate(epoch, zone);
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  const weekday =
    WEEKDAY_LABELS.value[new Date(year, month - 1, day).getDay()] ?? '';
  const today = localDate(Date.now(), zone);
  const head = date.slice(0, 4) === today.slice(0, 4) ? date.slice(5) : date;
  return weekday ? `${head} ${weekday}` : head;
}

const dueDateLabel = computed(() => {
  if (!dueDate.value) return t('quest.editor.today');
  return formatShortDate(localDateToEpoch(dueDate.value, 0, 0), getTimeZone());
});

/** 周几多选：每周。 */
const showWeekdayPicker = computed(() => repeatMode.value === 'weekly');

/** 几号多选：每月。 */
const showMonthDayPicker = computed(() => repeatMode.value === 'monthly');

/** 范围模式：左侧日期字段直接显示区间，点开第三方日历选择 */
const calendarRef = ref<{ open: () => void } | null>(null);
const calendarDefault = computed<[string, string]>(() => [
  rangeStart.value || todayString(),
  rangeEnd.value || todayString(),
]);

const rangeLabel = computed(() => {
  if (!rangeStart.value || !rangeEnd.value) {
    return t('quest.editor.pickRange');
  }
  return `${shortDate(rangeStart.value)} → ${shortDate(rangeEnd.value)}`;
});

function shortDate(date: string): string {
  const [year, month, day] = date.split('-');
  if (!year || !month || !day) return date;
  const today = localDate(Date.now(), getTimeZone());
  return year === today.slice(0, 4) ? `${month}-${day}` : date;
}

function todayString(): string {
  return localDate(Date.now(), getTimeZone());
}

function openRangePicker(): void {
  calendarRef.value?.open();
}

function onRangeConfirm(event: {
  range?: { before?: string; after?: string };
}): void {
  const start = event?.range?.before ?? '';
  const end = event?.range?.after ?? '';
  if (!start || !end) return;
  rangeStart.value = start <= end ? start : end;
  rangeEnd.value = start <= end ? end : start;
  syncRepeatRule();
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** 相对当前时间的提醒，秒级归零到下一分钟，避免出现「10 分钟后 14:23:47」这类时间。 */
function inMinutes(minutes: number): number {
  const date = new Date(Date.now() + minutes * 60_000);
  date.setSeconds(0, 0);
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
  quadrant.value = parseQuadrant(task?.quadrant);
  tags.value = parseTaskTags(task?.tags);
  tagDraft.value = '';
  dueDate.value = task?.due_at ? localDate(task.due_at, getTimeZone()) : '';
  remindAt.value = task?.remind_at ?? null;
  const zone = getTimeZone();
  const todayStart = localDateToEpoch(localDate(Date.now(), zone), 0, 0);
  const rawRule = task?.repeat_rule ?? 'none';
  const anchor = task?.due_at ?? todayStart;
  const parsed = parseRepeatSpec(
    rawRule === 'custom' ? 'custom:1:day' : rawRule,
    anchor,
    zone,
  );
  const spec = toEditableSpec(parsed, anchor, zone);
  rangeStart.value = '';
  rangeEnd.value = '';
  if (spec) {
    repeatMode.value = spec.mode;
    repeatDays.value = spec.days;
    if (spec.mode === 'range') {
      rangeStart.value = spec.start;
      rangeEnd.value = spec.end;
    }
  } else {
    repeatMode.value = 'none';
    repeatDays.value = [];
  }
  syncRepeatRule();
  note.value = task?.note ?? '';
  steps.value = (task?.steps ?? []).map((step) => ({
    id: step.id,
    title: step.title,
    done: step.done === 1,
  }));
  stepDraft.value = '';
  remindDraft.value = remindAt.value ?? Date.now();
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
      break;
    case 1:
      remindAt.value = inMinutes(10);
      break;
    case 2:
      remindAt.value = inMinutes(30);
      break;
    case 3:
      remindAt.value = inMinutes(60);
      break;
    case 4:
      remindAt.value = dayAt(1, 9);
      break;
    case 5:
      openCustomReminder();
      break;
    default:
      break;
  }
}

/** 自定义提醒用 uv-datetime-picker 抽屉，避开原生日期/时间控件 */
function openCustomReminder(): void {
  // 没设过提醒、或原提醒已过期时，默认给一个近期时间
  remindDraft.value =
    remindAt.value !== null && remindAt.value > Date.now()
      ? remindAt.value
      : Date.now() + 30 * 60 * 1000;
  // 等提醒菜单退场，避免两个弹层同时播放动画
  setTimeout(() => remindPickerRef.value?.open(), 220);
}

function onRemindConfirm(event: { value: number | string }): void {
  const value = Number(event?.value);
  if (!Number.isFinite(value)) return;
  remindAt.value = value;
}

function reminderText(value: number | null): string {
  if (value === null) return t('quest.editor.notRemind');
  const zone = getTimeZone();
  const date = localDate(value, zone);
  const today = localDate(Date.now(), zone);
  const time = `${pad(new Date(value).getHours())}:${pad(
    new Date(value).getMinutes(),
  )}`;
  if (date === today) return t('quest.editor.todayAt', { time });
  if (date === shiftLocalDate(today, 1)) {
    return t('quest.editor.tomorrowAt', { time });
  }
  return `${date.slice(5)} ${time}`;
}

/** 保存后任务会先留在「未来」区，用一句轻提示说明它什么时候可用。 */
function startLabel(epoch: number): string {
  const zone = getTimeZone();
  const date = localDate(epoch, zone);
  const today = localDate(Date.now(), zone);
  if (date === today) return t('quest.editor.today');
  if (date === shiftLocalDate(today, 1)) return t('quest.editor.tomorrow');
  if (date === shiftLocalDate(today, 2)) return t('quest.editor.dayAfter');
  return date.slice(5);
}

/** 旧的「每 N 天/周/月/年」入口已下线，打开时映射到最接近的频率。 */
function toEditableSpec(
  spec: RepeatSpec | null,
  anchor: number,
  zone: string,
): RepeatSpec | null {
  if (!spec || spec.mode !== 'custom') return spec;
  if (spec.unit === 'week') {
    return {
      ...spec,
      mode: 'weekly',
      unit: 'week',
      interval: 1,
      days: spec.days.length ? spec.days : [weekdayOf(anchor, zone)],
    };
  }
  if (spec.unit === 'month' || spec.unit === 'year') {
    return {
      ...spec,
      mode: 'monthly',
      unit: 'month',
      interval: 1,
      days: spec.days.length ? spec.days : [dayOfMonth(anchor, zone)],
    };
  }
  return { ...spec, mode: 'daily', unit: 'day', interval: 1, days: [] };
}

/** 开始日（含未设置时的今天）作为多选项的默认锚点。 */
function anchorEpoch(): number {
  const zone = getTimeZone();
  if (dueDate.value) return localDateToEpoch(dueDate.value, 0, 0);
  return localDateToEpoch(localDate(Date.now(), zone), 0, 0);
}

function defaultDays(unit: CustomRepeatUnit): number[] {
  const anchor = anchorEpoch();
  const zone = getTimeZone();
  if (unit === 'week') return [weekdayOf(anchor, zone)];
  if (unit === 'month') return [dayOfMonth(anchor, zone)];
  return [];
}

function modeUnit(value: RepeatMode): CustomRepeatUnit {
  if (value === 'weekly') return 'week';
  if (value === 'monthly') return 'month';
  return 'day';
}

/** 范围默认从锚点开始，先给一周 */
function ensureRange(): void {
  if (rangeStart.value && rangeEnd.value) return;
  const zone = getTimeZone();
  const start = dueDate.value || localDate(Date.now(), zone);
  rangeStart.value = start;
  rangeEnd.value = shiftLocalDate(start, 6);
}

function syncRepeatRule(): void {
  if (repeatMode.value === 'range') {
    ensureRange();
    repeatRule.value = encodeRepeatSpec({
      mode: 'range',
      unit: 'day',
      interval: 1,
      days: [],
      start: rangeStart.value,
      end: rangeEnd.value,
    });
    return;
  }
  repeatRule.value = encodeRepeatSpec({
    mode: repeatMode.value,
    unit: modeUnit(repeatMode.value),
    interval: 1,
    days: repeatDays.value,
    start: '',
    end: '',
  });
}

function selectRepeatMode(value: RepeatMode): void {
  if (value !== repeatMode.value) {
    repeatDays.value = defaultDays(modeUnit(value));
    if (value === 'range') ensureRange();
  }
  repeatMode.value = value;
  syncRepeatRule();
}

function toggleRepeatDay(day: number): void {
  const has = repeatDays.value.includes(day);
  // 至少保留一天；想换日子时先加新的，再取消旧的
  if (has && repeatDays.value.length === 1) {
    uni.showToast({ title: t('quest.editor.keepOneDay'), icon: 'none' });
    return;
  }
  repeatDays.value = has
    ? repeatDays.value.filter((item) => item !== day)
    : [...repeatDays.value, day].sort((a, b) => a - b);
  syncRepeatRule();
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
    const zone = getTimeZone();
    const todayStart = localDateToEpoch(localDate(Date.now(), zone), 0, 0);
    // 范围任务以范围起点为准；其他模式用日期字段，并让首期对齐到选中的星期几/几号
    const rawDue = dueDate.value ? localDateToEpoch(dueDate.value, 0, 0) : null;
    const start =
      repeatMode.value === 'range'
        ? rangeStart.value
          ? localDateToEpoch(rangeStart.value, 0, 0)
          : todayStart
        : (rawDue ?? todayStart);
    const aligned =
      repeatMode.value === 'none'
        ? null
        : firstOccurrence(repeatRule.value, start, zone);
    const dueAt = repeatMode.value === 'none' ? rawDue : (aligned ?? start);
    const stepInputs: TaskStepInput[] = steps.value
      .filter((step) => step.title.trim())
      .map((step) => ({
        id: step.id,
        title: step.title.trim(),
        done: step.done,
      }));
    const quadrantInput = questView.quadrantEnabled
      ? quadrant.value
      : undefined;

    if (mode.value === 'create') {
      await createTask(db, makeCommandContext(), {
        title: trimmedTitle,
        difficulty: difficulty.value,
        quadrant: quadrantInput,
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
        quadrant: quadrantInput,
        tags: tags.value,
        dueAt,
        remindAt: remindAt.value,
        repeatRule: repeatRule.value,
        note: note.value.trim() || null,
        steps: stepInputs,
      });
    }

    if (dueAt !== null && dueAt > Date.now()) {
      uni.showToast({
        title: t('quest.editor.startsAt', { label: startLabel(dueAt) }),
        icon: 'none',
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
    quadrant.value = parseQuadrant(
      typeof options?.quadrant === 'string' ? options.quadrant : null,
    );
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
  <view class="ld-page editor-page has-fixed-bar" :class="theme.themeClass">
    <view class="ld-appbar">
      <text class="ld-appbar-action is-quiet" @click="goBack">{{
        t('common.cancel')
      }}</text>
      <text class="ld-appbar-title">{{
        mode === 'create' ? ui.labels.newTaskTitle : t('quest.editor.editTitle')
      }}</text>
      <view class="ld-appbar-actions">
        <text
          class="ld-appbar-action"
          :class="{ 'is-disabled': !title.trim() || busy || loading }"
          @click="submit"
          >{{ mode === 'create' ? t('common.done') : t('common.save') }}</text
        >
      </view>
    </view>

    <view v-if="loading" class="empty">{{ t('quest.editor.loading') }}</view>

    <view v-else-if="error && mode === 'edit' && !title" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="loadTask">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-else class="form-body">
      <view class="form-section">
        <text class="field-label">{{ t('quest.editor.fieldTitle') }}</text>
        <input
          v-model="title"
          class="form-input"
          :placeholder="t('quest.editor.titlePlaceholder')"
          :maxlength="60"
        />
      </view>

      <view class="form-section">
        <text class="field-label">{{ t('quest.editor.fieldDesc') }}</text>
        <textarea
          v-model="note"
          class="form-textarea"
          :placeholder="t('quest.editor.descPlaceholder')"
          :maxlength="300"
        />
      </view>

      <view class="form-section section-subtasks">
        <view class="field-head">
          <text class="field-label is-inline">{{
            t('quest.editor.fieldSteps')
          }}</text>
          <text v-if="steps.length" class="field-count">{{
            t('quest.editor.stepsCount', { count: steps.length })
          }}</text>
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
              :placeholder="t('quest.editor.stepPlaceholder')"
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
            <text class="field-label">{{
              repeatMode === 'range'
                ? t('quest.editor.dateRange')
                : isRepeating
                  ? t('quest.editor.startFrom')
                  : t('quest.editor.when')
            }}</text>
            <view class="pill-row">
              <view
                v-if="repeatMode === 'range'"
                class="form-pill"
                :class="{ 'is-empty': !rangeStart }"
                @click="openRangePicker"
              >
                <text class="pill-text">{{ rangeLabel }}</text>
                <ThemeIcon
                  class="pill-arrow"
                  name="chevron-right"
                  glyph="›"
                  :size="14"
                />
              </view>
              <template v-else>
                <picker
                  class="field-picker"
                  mode="date"
                  :value="dueDate"
                  @change="onDueChange"
                >
                  <view class="form-pill" :class="{ 'is-empty': !dueDate }">
                    <text class="pill-text">{{ dueDateLabel }}</text>
                    <ThemeIcon
                      class="pill-arrow"
                      name="chevron-right"
                      glyph="›"
                      :size="14"
                    />
                  </view>
                </picker>
                <view v-if="dueDate" class="pill-clear" @click="dueDate = ''">
                  <text class="pill-clear-legacy editor-legacy">×</text>
                  <PixelIcon
                    class="editor-pixel"
                    name="close"
                    :size="12"
                    tone="danger"
                  />
                </view>
              </template>
            </view>
          </view>
          <view class="field-col">
            <text class="field-label">{{
              t('quest.editor.fieldReminder')
            }}</text>
            <view
              class="form-pill"
              :class="{ 'is-empty': remindAt === null }"
              @click="chooseReminder"
            >
              <view class="pill-icon editor-line icon-alarm" />
              <PixelIcon
                name="alarm"
                :size="14"
                tone="muted"
                class="pill-icon editor-pixel"
              />
              <text class="pill-text">{{ reminderText(remindAt) }}</text>
              <ThemeIcon
                class="pill-arrow"
                name="chevron-right"
                glyph="›"
                :size="14"
              />
            </view>
          </view>
        </view>
      </view>

      <view class="form-section">
        <text class="field-label">{{ t('quest.editor.fieldRepeat') }}</text>
        <view class="seg-track repeat-track">
          <view
            class="seg-indicator"
            :style="{ transform: `translateX(${repeatIndex * 100}%)` }"
          />
          <view
            v-for="item in repeatModes"
            :key="item"
            class="seg-item"
            @click="selectRepeatMode(item)"
          >
            <text class="seg-label">{{ repeatLabel(item) }}</text>
          </view>
        </view>

        <view v-if="showWeekdayPicker" class="weekday-row">
          <view
            v-for="(label, index) in WEEKDAY_SHORT"
            :key="label"
            class="weekday-chip"
            :class="{ 'is-active': repeatDays.includes(index + 1) }"
            @click="toggleRepeatDay(index + 1)"
          >
            <text class="weekday-text">{{ label }}</text>
          </view>
        </view>

        <view v-if="showMonthDayPicker" class="monthday-grid">
          <view
            v-for="day in 31"
            :key="day"
            class="monthday-chip"
            :class="{ 'is-active': repeatDays.includes(day) }"
            @click="toggleRepeatDay(day)"
          >
            <text class="monthday-text">{{ day }}</text>
          </view>
        </view>
      </view>

      <view v-if="questView.quadrantEnabled" class="form-section">
        <text class="field-label">{{ t('quest.editor.fieldQuadrant') }}</text>
        <view
          class="form-pill"
          :class="{ 'is-empty': !quadrant }"
          @click="quadrantSheetVisible = true"
        >
          <text class="pill-text">{{ quadrantLabel }}</text>
          <ThemeIcon
            class="pill-arrow"
            name="chevron-right"
            glyph="›"
            :size="14"
          />
        </view>
      </view>

      <view class="form-section">
        <text class="field-label">{{ ui.labels.difficultyLabel }}</text>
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
            <text v-if="ui.showXp" class="seg-xp">+{{ option.xp }}</text>
          </view>
        </view>
      </view>

      <view class="form-section section-tags">
        <text class="field-label">{{ t('quest.editor.fieldTags') }}</text>
        <view class="form-card tag-card">
          <view v-if="tags.length" class="tag-list">
            <view v-for="(tag, index) in tags" :key="tag" class="tag-chip">
              {{ tag }}
              <ThemeIcon
                class="tag-remove"
                name="close"
                glyph="×"
                :size="12"
                tone="muted"
                @click="removeTag(index)"
              />
            </view>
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
              :placeholder="t('quest.editor.tagPlaceholder')"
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
                <ThemeIcon
                  class="tag-suggest-plus"
                  name="plus"
                  glyph="+"
                  :size="12"
                  tone="muted"
                />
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
      :visible="quadrantSheetVisible"
      :items="quadrantItems"
      :selected-key="quadrant ?? 'none'"
      @select="selectQuadrant"
      @close="quadrantSheetVisible = false"
    />

    <uv-datetime-picker
      ref="remindPickerRef"
      mode="datetime"
      :value="remindDraft"
      :title="t('quest.editor.reminderTitle')"
      :confirm-text="t('common.ok')"
      :cancel-text="t('common.cancel')"
      :round="16"
      @confirm="onRemindConfirm"
    />

    <uv-calendars
      ref="calendarRef"
      mode="range"
      :date="calendarDefault"
      :clear-date="false"
      :allow-same-day="true"
      :show-month="false"
      :start-text="t('quest.editor.rangeStart')"
      :end-text="t('quest.editor.rangeEnd')"
      @confirm="onRangeConfirm"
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

.pill-row {
  display: flex;
  align-items: center;
}

.field-picker {
  display: block;
  flex: 1;
  min-width: 0;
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

.pill-clear {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 30px;
  height: 30px;
  margin-left: 6px;
  background-color: var(--ld-danger-soft);
  border-radius: 50%;
}

.pill-clear:active {
  opacity: 0.6;
}

.pill-clear-legacy {
  font-size: var(--ld-fs-section);
  line-height: 1;
  color: var(--ld-danger-text);
}

.editor-line {
  display: block;
  width: 14px;
  height: 14px;
  flex: none;
  background-color: var(--ld-muted);
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-size: contain;
  mask-size: contain;
}

.editor-line.icon-alarm {
  -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9a6 6 0 0 1 12 0v4l1.5 3h-15L6 13z'/%3E%3Cpath d='M10 19a2 2 0 0 0 4 0'/%3E%3C/svg%3E");
  mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9a6 6 0 0 1 12 0v4l1.5 3h-15L6 13z'/%3E%3Cpath d='M10 19a2 2 0 0 0 4 0'/%3E%3C/svg%3E");
}

.theme-paper .editor-line {
  display: none;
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
  transition: transform 0.26s var(--ld-ease-travel);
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

.repeat-track .seg-indicator {
  width: calc((100% - 8px) / 5);
}

.repeat-track .seg-label {
  font-size: var(--ld-fs-body-sm);
  font-weight: 600;
}

.weekday-row {
  display: flex;
  gap: 4px;
  margin-top: 8px;
}

.weekday-chip {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  height: 38px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.weekday-chip.is-active {
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
}

.weekday-text {
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
}

.weekday-chip.is-active .weekday-text {
  font-weight: 700;
}

.monthday-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-top: 8px;
}

.monthday-chip {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.monthday-chip.is-active {
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
}

.monthday-text {
  font-size: var(--ld-fs-note);
  color: var(--ld-ink);
}

.monthday-chip.is-active .monthday-text {
  font-weight: 600;
}

.tag-card {
  padding-bottom: 6px;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
}

.tag-chip {
  display: inline-flex;
  align-items: center;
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
