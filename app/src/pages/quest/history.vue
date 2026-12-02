<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import TagFilterBar from '@/components/TagFilterBar.vue';
import QuestTaskRow from '@/components/QuestTaskRow.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import type { TaskListItem } from '@/data/services/taskService';
import { parseTaskTags } from '@/domain/taskMeta';
import {
  MONTH_WEEKDAYS,
  buildMonthGrid,
  monthOf,
  shiftMonth,
  type MonthCell,
} from '@/domain/monthGrid';
import { localDate, shiftLocalDate } from '@/domain/time';
import { getTimeZone } from '@/platform/device';
import { useQuestStore } from '@/stores/quest';
import { confirmModal } from '@/utils/confirm';

const theme = usePageTheme();
const quest = useQuestStore();
const { doneTasks, loading, busy, error } = storeToRefs(quest);

const zone = getTimeZone();
const todayDate = localDate(Date.now(), zone);
const historyView = ref<'calendar' | 'list'>('calendar');
const visibleMonth = ref(monthOf(todayDate));
const selectedDate = ref('');
const activeTags = ref<string[]>([]);
const closedDates = ref<string[]>([]);
let collapseInitialized = false;

function completedAt(task: TaskListItem): number {
  return task.completed_at ?? task.updated_at;
}

function localDayOf(timestamp: number): string {
  return localDate(timestamp, zone);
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

interface CalendarDay extends MonthCell {
  tasks: TaskListItem[];
}

const tasksByDate = computed(() => {
  const map = new Map<string, TaskListItem[]>();
  for (const task of filteredDone.value) {
    const date = localDayOf(completedAt(task));
    const list = map.get(date);
    if (list) list.push(task);
    else map.set(date, [task]);
  }
  return map;
});

const monthGrid = computed(() => buildMonthGrid(visibleMonth.value));
const calendarWeeks = computed<CalendarDay[][]>(() =>
  monthGrid.value.weeks.map((week) =>
    week.map((cell) => ({
      ...cell,
      tasks: tasksByDate.value.get(cell.date) ?? [],
    })),
  ),
);

const monthBounds = computed(() => {
  let min = '';
  let max = '';
  for (const date of tasksByDate.value.keys()) {
    const month = monthOf(date);
    if (!min || month < min) min = month;
    if (!max || month > max) max = month;
  }
  return { min, max };
});

const canPrevMonth = computed(
  () =>
    Boolean(monthBounds.value.min) &&
    visibleMonth.value > monthBounds.value.min,
);
const canNextMonth = computed(
  () =>
    Boolean(monthBounds.value.max) &&
    visibleMonth.value < monthBounds.value.max,
);

const selectedTasks = computed(
  () => tasksByDate.value.get(selectedDate.value) ?? [],
);
const selectedLabel = computed(() =>
  selectedDate.value ? dateLabel(selectedDate.value) : '',
);

function latestDateInMonth(month: string): string {
  let latest = '';
  for (const [date, tasks] of tasksByDate.value) {
    if (tasks.length > 0 && monthOf(date) === month && date > latest) {
      latest = date;
    }
  }
  return latest;
}

function defaultDateForMonth(month: string): string {
  if (monthOf(todayDate) === month && tasksByDate.value.has(todayDate)) {
    return todayDate;
  }
  return latestDateInMonth(month);
}

function moveMonth(delta: number): void {
  const next = shiftMonth(visibleMonth.value, delta);
  if (next < monthBounds.value.min || next > monthBounds.value.max) return;
  visibleMonth.value = next;
  selectedDate.value = defaultDateForMonth(next);
}

function selectDay(cell: CalendarDay): void {
  if (cell.tasks.length === 0) return;
  const month = monthOf(cell.date);
  if (month !== visibleMonth.value) {
    if (month < monthBounds.value.min || month > monthBounds.value.max) return;
    visibleMonth.value = month;
  }
  selectedDate.value = cell.date;
}

let calendarInitialized = false;

/** 数据或筛选变化后，把日历和选中日期收敛到仍有记录的月份。 */
watch(
  filteredDone,
  (list) => {
    if (list.length === 0) {
      selectedDate.value = '';
      return;
    }
    if (!calendarInitialized) {
      visibleMonth.value = monthBounds.value.max;
      selectedDate.value = defaultDateForMonth(visibleMonth.value);
      calendarInitialized = true;
      return;
    }
    if (
      visibleMonth.value < monthBounds.value.min ||
      visibleMonth.value > monthBounds.value.max
    ) {
      visibleMonth.value = monthBounds.value.max;
      selectedDate.value = defaultDateForMonth(visibleMonth.value);
      return;
    }
    if (!tasksByDate.value.has(selectedDate.value)) {
      selectedDate.value = defaultDateForMonth(visibleMonth.value);
    }
  },
  { immediate: true },
);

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
  return confirmModal({
    title: '删除任务',
    content: `「${task.title}」会移出列表；历史与已获得经验保留。`,
    confirmText: '删除',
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
  void quest.loadAll();
});
</script>

<template>
  <view class="ld-page history-page" :class="theme.themeClass">
    <view class="top-line">
      <text class="back" @click="goBack">‹ 冒险任务Todo</text>
    </view>

    <view class="history-title-row">
      <text class="ld-title">已完成档案</text>
      <view class="history-switch">
        <text
          class="history-switch-item"
          :class="{ 'is-active': historyView === 'calendar' }"
          @click="historyView = 'calendar'"
          >日历</text
        >
        <text
          class="history-switch-item"
          :class="{ 'is-active': historyView === 'list' }"
          @click="historyView = 'list'"
          >列表</text
        >
      </view>
    </view>
    <text class="history-total">共 {{ doneTasks.length }} 项</text>

    <TagFilterBar
      class="history-filter"
      :options="tagOptions"
      :active="activeTags"
      @toggle="toggleTag"
    />

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="quest.loadAll()">重试</PixelButton>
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

    <view v-else-if="historyView === 'calendar'" class="history-calendar-view">
      <view class="history-calendar">
        <view class="cal-month">
          <view
            class="cal-nav"
            :class="{ 'is-disabled': !canPrevMonth }"
            @click="moveMonth(-1)"
            >‹</view
          >
          <text class="cal-month-label">{{ monthGrid.label }}</text>
          <view
            class="cal-nav"
            :class="{ 'is-disabled': !canNextMonth }"
            @click="moveMonth(1)"
            >›</view
          >
        </view>

        <view class="cal-weekdays">
          <text
            v-for="weekday in MONTH_WEEKDAYS"
            :key="weekday"
            class="cal-weekday"
            >{{ weekday }}</text
          >
        </view>

        <view
          v-for="(week, index) in calendarWeeks"
          :key="index"
          class="cal-week"
        >
          <view
            v-for="cell in week"
            :key="cell.date"
            class="cal-cell"
            :class="{
              'is-outside': !cell.inMonth,
              'is-today': cell.date === todayDate,
              'is-selected': cell.date === selectedDate,
              'has-tasks': cell.tasks.length > 0,
            }"
            @click="selectDay(cell)"
          >
            <text class="cal-day-num">{{ cell.day }}</text>
            <template v-if="cell.tasks.length > 0">
              <view class="cal-pill">
                <text class="cal-pill-text">{{ cell.tasks[0].title }}</text>
                <text v-if="cell.tasks.length > 1" class="cal-pill-more"
                  >+{{ cell.tasks.length - 1 }}</text
                >
              </view>
            </template>
          </view>
        </view>
      </view>

      <view
        v-if="selectedTasks.length > 0"
        class="history-group history-selected"
      >
        <view class="history-head">
          <text class="history-date">{{ selectedLabel }}</text>
          <text class="history-count">{{ selectedTasks.length }}</text>
        </view>
        <QuestTaskRow
          v-for="task in selectedTasks"
          :key="task.id"
          :task="task"
          variant="done"
          @click="onRowClick(task)"
          @menu="openTaskActions(task)"
          @step-toggle="quest.toggleStep"
        />
      </view>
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
          <QuestTaskRow
            v-for="task in group.tasks"
            :key="task.id"
            :task="task"
            variant="done"
            @click="onRowClick(task)"
            @menu="openTaskActions(task)"
            @step-toggle="quest.toggleStep"
          />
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

.history-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.history-switch {
  display: flex;
  flex-shrink: 0;
  padding: 2px;
  background-color: var(--ld-bg-alt);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: 999px;
}

.history-switch-item {
  padding: 2px 10px;
  font-size: var(--ld-fs-note);
  line-height: 1.6;
  color: var(--ld-muted);
  border-radius: 999px;
}

.history-switch-item.is-active {
  background-color: var(--ld-accent);
  color: var(--ld-on-accent);
}

.history-total {
  display: block;
  margin-top: 4px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.history-filter {
  margin: 12px 0 0;
}

.history-calendar {
  margin-top: 12px;
  padding: 10px 10px 6px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.cal-month {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px 6px;
}

.cal-nav {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  font-size: var(--ld-fs-icon);
  color: var(--ld-accent);
}

.cal-nav.is-disabled {
  color: var(--ld-faint);
}

.cal-month-label {
  font-size: var(--ld-fs-body);
  font-weight: 600;
  letter-spacing: 0.5px;
  color: var(--ld-accent);
}

.cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  padding: 2px 0 4px;
}

.cal-weekday {
  text-align: center;
  font-size: var(--ld-fs-note);
  color: var(--ld-accent);
}

.cal-week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  border-top: 1px solid var(--ld-line);
}

.cal-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 58px;
  padding: 4px 3px 3px;
  border-right: 1px solid var(--ld-line);
}

.cal-cell:last-child {
  border-right: none;
}

.cal-cell.has-tasks {
  cursor: pointer;
}

.cal-day-num {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  font-size: var(--ld-fs-caption);
  font-variant-numeric: tabular-nums;
  color: var(--ld-ink);
  border-radius: 50%;
}

.cal-cell.is-outside .cal-day-num {
  color: var(--ld-faint);
}

.cal-cell.is-today .cal-day-num {
  font-weight: 700;
  color: var(--ld-accent);
}

.cal-cell.is-selected .cal-day-num {
  font-weight: 700;
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
}

.cal-pill {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 2px;
  padding: 1px 3px;
  overflow: hidden;
  background-color: var(--ld-accent-soft);
  border-radius: 3px;
}

.cal-pill-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-micro);
  line-height: 1.3;
  color: var(--ld-accent-deep);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.cal-pill-more {
  flex-shrink: 0;
  font-size: var(--ld-fs-micro);
  line-height: 1.3;
  color: var(--ld-accent-deep);
  font-variant-numeric: tabular-nums;
}

.history-selected {
  margin-top: 18px;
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
  font-size: var(--ld-fs-caption);
  font-weight: 600;
  letter-spacing: 0.5px;
  color: var(--ld-ink);
}

.history-count {
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
  font-variant-numeric: tabular-nums;
}

.history-caret {
  margin-left: 8px;
  font-size: var(--ld-fs-caption);
  color: var(--ld-muted);
}
</style>
