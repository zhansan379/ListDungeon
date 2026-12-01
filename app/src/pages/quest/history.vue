<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import TagFilterBar from '@/components/TagFilterBar.vue';
import TaskSteps from '@/components/TaskSteps.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import type { TaskListItem } from '@/data/services/taskService';
import { parseTaskTags } from '@/domain/taskMeta';
import { localDate, shiftLocalDate } from '@/domain/time';
import { xpForDifficultyValue } from '@/domain/xp';
import { getTimeZone } from '@/platform/device';
import { useQuestStore } from '@/stores/quest';

const theme = usePageTheme();
const quest = useQuestStore();
const { doneTasks, loading, busy, error } = storeToRefs(quest);

const zone = getTimeZone();
const activeTags = ref<string[]>([]);
const closedDates = ref<string[]>([]);
let collapseInitialized = false;

function completedAt(task: TaskListItem): number {
  return task.completed_at ?? task.updated_at;
}

function localDayOf(timestamp: number): string {
  return localDate(timestamp, zone);
}

function taskXp(task: TaskListItem): number {
  return xpForDifficultyValue(task.difficulty);
}

function rowChips(task: TaskListItem): string[] {
  return parseTaskTags(task.tags).slice(0, 4);
}

function dateLabel(date: string): string {
  const today = localDate(Date.now(), zone);
  if (date === today) return '今天';
  if (date === shiftLocalDate(today, -1)) return '昨天';
  const [year, month, day] = date.split('-');
  const label = `${Number(month)}月${Number(day)}日`;
  return year === today.slice(0, 4) ? label : `${year}年${label}`;
}

/** 最近完成在前，再按完成日期分组。 */
const sortedDone = computed(() =>
  [...doneTasks.value].sort((a, b) => completedAt(b) - completedAt(a)),
);

const filteredDone = computed(() => {
  if (activeTags.value.length === 0) return sortedDone.value;
  return sortedDone.value.filter((task) =>
    parseTaskTags(task.tags).some((tag) => activeTags.value.includes(tag)),
  );
});

/** 档案里的标签数量只统计已完成，和主页的“全部任务”口径不同。 */
const tagOptions = computed(() => {
  const counts = new Map<string, number>();
  for (const task of sortedDone.value) {
    for (const tag of parseTaskTags(task.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort(
      (a, b) =>
        b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0),
    );
});

const groups = computed(() => {
  const map = new Map<string, TaskListItem[]>();
  for (const task of filteredDone.value) {
    const date = localDayOf(completedAt(task));
    const list = map.get(date) ?? [];
    list.push(task);
    map.set(date, list);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, tasks]) => ({ date, label: dateLabel(date), tasks }));
});

/** 首次进入只展开最近 7 天，更早的日期收起来。 */
watch(groups, (next) => {
  if (collapseInitialized || next.length === 0) return;
  const cutoff = shiftLocalDate(localDate(Date.now(), zone), -6);
  closedDates.value = next
    .filter((group) => group.date < cutoff)
    .map((group) => group.date);
  collapseInitialized = true;
});

/** 换筛选条件时全部展开，方便直接看到匹配结果。 */
watch(activeTags, () => {
  closedDates.value = [];
  collapseInitialized = true;
});

function isOpen(date: string): boolean {
  return !closedDates.value.includes(date);
}

function toggleDate(date: string): void {
  closedDates.value = isOpen(date)
    ? [...closedDates.value, date]
    : closedDates.value.filter((item) => item !== date);
}

function isTagActive(tag: string): boolean {
  return activeTags.value.includes(tag);
}

function toggleTag(tag: string): void {
  activeTags.value = isTagActive(tag)
    ? activeTags.value.filter((item) => item !== tag)
    : [...activeTags.value, tag];
}

function onRowClick(task: TaskListItem): void {
  if (busy.value) return;
  void quest.toggleTask(task);
}

function openEdit(task: TaskListItem): void {
  uni.navigateTo({ url: `/pages/quest/editor?mode=edit&id=${task.id}` });
}

const taskSheetVisible = ref(false);
const sheetTask = ref<TaskListItem | null>(null);

const taskSheetItems: ActionSheetItem[] = [
  { key: 'edit', label: '编辑任务' },
  { key: 'delete', label: '删除任务', danger: true },
];

function openTaskActions(task: TaskListItem): void {
  sheetTask.value = task;
  taskSheetVisible.value = true;
}

function onTaskSheetSelect(key: string): void {
  const task = sheetTask.value;
  if (!task) return;
  if (key === 'edit') openEdit(task);
  else if (key === 'delete') void removeTask(task);
}

function askDeleteTask(task: TaskListItem): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '删除任务',
      content: `「${task.title}」会移出列表；历史与已获得经验保留。`,
      confirmText: '删除',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

async function removeTask(task: TaskListItem): Promise<void> {
  const confirmed = await askDeleteTask(task);
  if (!confirmed) return;
  await quest.removeTask(task.id);
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.switchTab({ url: '/pages/quest/index' }),
  });
}

onShow(() => {
  void quest.init();
});
</script>

<template>
  <view class="ld-page history-page" :class="theme.themeClass">
    <view class="top-line">
      <text class="back" @click="goBack">← 冒险任务Todo</text>
    </view>

    <text class="ld-title">已完成档案</text>
    <text class="history-total">共 {{ doneTasks.length }} 项</text>

    <TagFilterBar
      class="history-filter"
      :options="tagOptions"
      :active="activeTags"
      @toggle="toggleTag"
    />

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="quest.init()">重试</PixelButton>
    </view>

    <view v-if="loading && doneTasks.length === 0" class="empty">
      正在打开本地数据库…
    </view>

    <view v-else-if="filteredDone.length === 0" class="empty">
      {{
        activeTags.length > 0
          ? '没有带这些标签的完成记录。'
          : '还没有完成记录。'
      }}
    </view>

    <view v-else class="history-list">
      <view v-for="group in groups" :key="group.date" class="history-group">
        <view class="history-head" @click="toggleDate(group.date)">
          <text class="history-date">{{ group.label }}</text>
          <text class="history-count">{{ group.tasks.length }}</text>
          <text class="history-caret">{{
            isOpen(group.date) ? '⌄' : '›'
          }}</text>
        </view>

        <template v-if="isOpen(group.date)">
          <view
            v-for="task in group.tasks"
            :key="task.id"
            class="task-row"
            @click="onRowClick(task)"
          >
            <view class="check is-checked">
              <text class="check-mark">✓</text>
            </view>
            <view class="task-body">
              <view class="task-title-line">
                <text class="task-title">{{ task.title }}</text>
                <text class="task-xp">+{{ taskXp(task) }}</text>
              </view>

              <view v-if="rowChips(task).length" class="chip-row">
                <text v-for="tag in rowChips(task)" :key="tag" class="chip">{{
                  tag
                }}</text>
              </view>

              <text v-if="task.note" class="task-note">{{ task.note }}</text>

              <TaskSteps
                v-if="task.steps.length"
                :steps="task.steps"
                @toggle="quest.toggleStep"
              />
            </view>
            <text class="task-menu" @click.stop="openTaskActions(task)">⋯</text>
          </view>
        </template>
      </view>
    </view>

    <ActionSheet
      :visible="taskSheetVisible"
      :items="taskSheetItems"
      @select="onTaskSheetSelect"
      @close="taskSheetVisible = false"
    />
  </view>
</template>

<style scoped>
.history-page {
  padding-bottom: 60px;
}

.history-total {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--ld-muted);
}

.history-filter {
  margin: 12px 0 0;
}

.history-list {
  margin-top: 4px;
}

.history-group {
  margin-top: 14px;
}

.history-head {
  display: flex;
  align-items: center;
  padding: 6px 0;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.history-date {
  flex: 1;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.5px;
  color: var(--ld-ink);
}

.history-count {
  font-size: 11px;
  color: var(--ld-muted);
  font-variant-numeric: tabular-nums;
}

.history-caret {
  margin-left: 8px;
  font-size: 12px;
  color: var(--ld-muted);
}

.task-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 2px;
  border-bottom: 1px dashed var(--ld-line);
}

.check {
  width: 18px;
  height: 18px;
  margin-right: 10px;
  flex-shrink: 0;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.check.is-checked {
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--ld-accent);
}

.check-mark {
  font-size: 11px;
  line-height: 1;
  color: var(--ld-on-accent);
}

.task-body {
  flex: 1;
  min-width: 0;
}

.task-title-line {
  display: flex;
  align-items: baseline;
}

.task-title {
  flex: 1;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ld-ink);
}

.task-xp {
  margin-left: 8px;
  flex-shrink: 0;
  font-size: 12px;
  color: var(--ld-text-soft);
}

.task-menu {
  margin-left: 6px;
  padding: 0 4px;
  font-size: 14px;
  line-height: 1;
  color: var(--ld-muted);
}

.task-note {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--ld-muted);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.task-body .chip-row {
  margin-top: 4px;
}
</style>
