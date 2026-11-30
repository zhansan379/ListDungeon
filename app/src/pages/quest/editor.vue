<script setup lang="ts">
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import PixelButton from '@/components/pixel/PixelButton.vue';
import {
  createTask,
  updateTask,
  type TaskStepInput,
} from '@/data/commands/taskCommands';
import {
  getTaskDetail,
  type TaskListItem,
} from '@/data/services/taskService';
import type { Difficulty } from '@/domain/types';
import {
  REPEAT_LABELS,
  parseCustomRepeat,
  repeatRuleLabel,
  type CustomRepeatUnit,
  type RepeatRule,
} from '@/domain/repeat';
import {
  localDate,
  localDateToEpoch,
  shiftLocalDate,
} from '@/domain/time';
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
const taskId = ref('');
const loading = ref(true);
const busy = ref(false);
const error = ref('');

const title = ref('');
const difficulty = ref<Difficulty>('normal');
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

const difficultyOptions: Array<{ value: Difficulty; label: string; xp: number }> = [
  { value: 'easy', label: '轻松', xp: 10 },
  { value: 'normal', label: '标准', xp: 20 },
  { value: 'hard', label: '困难', xp: 40 },
];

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
  dueDate.value = task?.due_at
    ? localDate(task.due_at, getTimeZone())
    : '';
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
  }
}

function onDueChange(event: { detail: { value: string } }): void {
  dueDate.value = event.detail.value;
}

function chooseReminder(): void {
  uni.showActionSheet({
    itemList: reminderLabels,
    success: (result) => {
      switch (result.tapIndex) {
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
    },
  });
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
  remindAt.value = localDateToEpoch(
    remindDate.value,
    hours ?? 9,
    minutes ?? 0,
  );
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
  uni.showActionSheet({
    itemList: repeatRules.map((rule) => REPEAT_LABELS[rule]),
    success: (result) => {
      const rule = repeatRules[result.tapIndex];
      if (!rule) return;
      if (rule === 'custom') {
        const parsed = parseCustomRepeat(repeatRule.value);
        customInterval.value = parsed?.interval ?? 1;
        customUnit.value = parsed?.unit ?? 'day';
        applyCustomRepeat();
        return;
      }
      repeatRule.value = rule;
    },
  });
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
  if (mode.value === 'edit') {
    void loadTask();
  } else {
    fillForm(null);
    loading.value = false;
  }
});
</script>

<template>
  <view class="ld-page editor-page">
    <view class="top-line">
      <text class="back" @click="goBack">← 返回</text>
      <text class="ld-eyebrow">
        {{ mode === 'create' ? 'NEW QUEST' : 'EDIT QUEST' }}
      </text>
    </view>

    <text class="ld-title">
      {{ mode === 'create' ? '新增讨伐' : '编辑任务' }}
    </text>
    <text class="ld-sub">标题必填，其余都可以晚点补。</text>

    <view v-if="loading" class="empty">正在加载任务…</view>

    <view v-else-if="error && mode === 'edit' && !title" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="loadTask">重试</PixelButton>
    </view>

    <view v-else class="form-body">
      <input
        v-model="title"
        class="pixel-input"
        placeholder="要讨伐什么？"
        :maxlength="60"
      />

      <text class="field-label">难度与经验</text>
      <view class="seg">
        <view
          v-for="option in difficultyOptions"
          :key="option.value"
          class="seg-item"
          :class="{ 'is-active': difficulty === option.value }"
          @click="difficulty = option.value"
        >
          <text class="seg-label">{{ option.label }}</text>
          <text class="seg-xp">+{{ option.xp }} XP</text>
        </view>
      </view>

      <view class="meta-row" @click="chooseReminder">
        <text class="meta-label">提醒我</text>
        <text class="meta-value">{{ reminderText(remindAt) }}</text>
        <text class="meta-arrow">›</text>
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

      <view class="meta-row">
        <text class="meta-label">截止日期</text>
        <picker
          class="meta-picker"
          mode="date"
          :value="dueDate"
          @change="onDueChange"
        >
          <text class="meta-value">{{ dueDate || '添加截止日期' }}</text>
        </picker>
        <text v-if="dueDate" class="meta-clear" @click.stop="dueDate = ''">
          清除
        </text>
      </view>

      <view class="meta-row" @click="chooseRepeat">
        <text class="meta-label">重复</text>
        <text class="meta-value">{{ repeatText() }}</text>
        <text class="meta-arrow">›</text>
      </view>

      <view v-if="repeatRule.startsWith('custom:')" class="custom-repeat">
        <view class="custom-repeat-row">
          <text class="custom-label">每</text>
          <view class="stepper">
            <text class="step-btn" @click="adjustCustomInterval(-1)">−</text>
            <text class="step-value">{{ customInterval }}</text>
            <text class="step-btn" @click="adjustCustomInterval(1)">＋</text>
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

      <textarea
        v-model="note"
        class="pixel-textarea"
        placeholder="备注（可选）"
        :maxlength="300"
      />

      <view class="step-head">
        <text class="field-label">多步骤（可选）</text>
        <text v-if="steps.length" class="step-count">{{ steps.length }} 步</text>
      </view>

      <view class="step-list">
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
            <text v-if="step.done" class="step-mark">✓</text>
          </view>
          <input v-model="step.title" class="step-input" :maxlength="60" />
          <text class="step-remove" @click="removeStep(index)">×</text>
        </view>
      </view>

      <view class="step-add-row">
        <input
          v-model="stepDraft"
          class="step-add-input"
          placeholder="添加一个步骤"
          :maxlength="60"
          confirm-type="done"
          @confirm="addStep"
        />
        <text class="step-add-btn" @click="addStep">添加</text>
      </view>

      <text v-if="error" class="form-error">{{ error }}</text>
    </view>

    <view class="bottom-bar">
      <PixelButton
        block
        :disabled="!title.trim() || busy || loading"
        @click="submit"
      >
        {{ mode === 'create' ? '加入今日' : '保存修改' }}
      </PixelButton>
    </view>
  </view>
</template>

<style scoped>
.editor-page {
  padding-bottom: 110px;
}

.top-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.back {
  font-size: 12px;
  color: #6b7f63;
}

.pixel-input {
  height: 44px;
  padding: 0 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 14px;
  color: #3b3a36;
}

.pixel-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 14px;
  color: #3b3a36;
  background-color: transparent;
}

.field-label {
  display: block;
  margin: 14px 0 8px;
  font-size: 12px;
  color: #6f6a60;
}

.seg {
  display: flex;
}

.seg-item {
  flex: 1;
  margin-right: 6px;
  padding: 8px 0;
  text-align: center;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.seg-item:last-child {
  margin-right: 0;
}

.seg-item.is-active {
  background-color: #e6eadf;
  box-shadow: inset 0 0 0 2px #6b7f63;
}

.seg-label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: #3b3a36;
}

.seg-xp {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: #6f6a60;
}

.meta-row {
  display: flex;
  align-items: center;
  padding: 11px 0;
  border-top: 1px dashed #d8cfc0;
}

.meta-label {
  width: 72px;
  font-size: 12px;
  color: #6f6a60;
}

.meta-value {
  flex: 1;
  font-size: 13px;
  color: #3b3a36;
}

.meta-picker {
  flex: 1;
}

.meta-arrow {
  margin-left: 6px;
  font-size: 16px;
  color: #8a8175;
}

.meta-clear {
  margin-left: 8px;
  font-size: 10px;
  color: #a65d4e;
}

.custom-remind {
  display: flex;
  align-items: center;
  margin: -2px 0 8px;
}

.date-chip {
  margin-right: 8px;
  padding: 8px 10px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 12px;
  color: #3b3a36;
}

.custom-confirm {
  font-size: 11px;
  color: #6b7f63;
}

.custom-repeat {
  margin: 8px 0 4px;
  padding: 10px;
  background-color: #f6f1e5;
  border: 2px solid #d8cfc0;
}

.custom-repeat-row {
  display: flex;
  align-items: center;
}

.custom-label {
  margin-right: 6px;
  font-size: 12px;
  color: #6f6a60;
}

.stepper {
  display: flex;
  align-items: center;
}

.step-btn {
  width: 26px;
  height: 26px;
  text-align: center;
  line-height: 22px;
  font-size: 15px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.step-value {
  min-width: 34px;
  text-align: center;
  font-size: 13px;
  font-weight: 700;
  color: #3b3a36;
}

.unit-row {
  display: flex;
  margin-left: 10px;
}

.unit-chip {
  margin-right: 4px;
  padding: 3px 8px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.unit-chip.is-active {
  background-color: #e6eadf;
  box-shadow: inset 0 0 0 2px #6b7f63;
}

.unit-label {
  font-size: 11px;
  color: #3b3a36;
}

.form-hint {
  display: block;
  margin-top: 6px;
  font-size: 10px;
  line-height: 1.5;
  color: #8a8175;
}

.pixel-textarea {
  width: 100%;
  height: 76px;
  margin-top: 12px;
  padding: 10px 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 13px;
  line-height: 1.5;
  color: #3b3a36;
}

.pixel-textarea :deep(textarea) {
  width: 100%;
  height: 100%;
  font-size: 13px;
  line-height: 1.5;
  color: #3b3a36;
  background-color: transparent;
}

.step-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.step-count {
  font-size: 10px;
  color: #8a8175;
}

.step-list {
  margin-bottom: 6px;
}

.step-row {
  display: flex;
  align-items: center;
  padding: 6px 0;
  border-bottom: 1px dashed #d8cfc0;
}

.step-check {
  width: 18px;
  height: 18px;
  margin-right: 10px;
  flex-shrink: 0;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
}

.step-check.is-done {
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #6b7f63;
}

.step-mark {
  font-size: 11px;
  line-height: 1;
  color: #fbf7ed;
}

.step-input {
  flex: 1;
  height: 30px;
  font-size: 14px;
  color: #3b3a36;
}

.step-remove {
  padding: 0 4px;
  font-size: 15px;
  color: #a65d4e;
}

.step-add-row {
  display: flex;
  align-items: center;
  margin-top: 6px;
}

.step-add-input {
  flex: 1;
  height: 36px;
  padding: 0 10px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 12px;
  color: #3b3a36;
}

.step-add-btn {
  margin-left: 8px;
  padding: 6px 10px;
  font-size: 11px;
  color: #fbf7ed;
  background-color: #6b7f63;
  border: 2px solid #3b3a36;
}

.form-error {
  display: block;
  margin-top: 8px;
  font-size: 11px;
  color: #a65d4e;
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: #8a8175;
}

.error-box {
  margin-top: 16px;
  padding: 12px;
  background-color: #f3e3dc;
  border: 2px solid #b96a5b;
}

.error-text {
  display: block;
  margin-bottom: 10px;
  font-size: 12px;
  line-height: 1.5;
  color: #7a3f34;
}

.bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 0px);
  z-index: 20;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  background-color: #f5f0e6;
  border-top: 2px solid #3b3a36;
}
</style>
