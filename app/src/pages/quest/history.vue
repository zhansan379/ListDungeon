<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import TagFilterBar from '@/components/TagFilterBar.vue';
import ArchiveCalendar from '@/components/ArchiveCalendar.vue';
import QuestTaskRow from '@/components/QuestTaskRow.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useTaskActions } from '@/composables/useTaskActions';
import type { TaskListItem } from '@/data/services/taskService';
import { parseTaskTags } from '@/domain/taskMeta';
import { localDate, shiftLocalDate } from '@/domain/time';
import { getTimeZone } from '@/platform/device';
import { useQuestStore } from '@/stores/quest';
import { useUiModeStore } from '@/stores/uiMode';

const theme = usePageTheme();
const quest = useQuestStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { doneTasks, loading, busy, error } = storeToRefs(quest);

const zone = getTimeZone();
const todayDate = localDate(Date.now(), zone);
const historyView = ref<'calendar' | 'list'>('calendar');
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
  if (date === today) return t('quest.history.today');
  if (date === shiftLocalDate(today, -1)) return t('quest.history.yesterday');
  const [year, month, day] = date.split('-');
  const label = t('quest.history.monthDay', {
    month: Number(month),
    day: Number(day),
  });
  return year === today.slice(0, 4)
    ? label
    : t('quest.history.yearMonth', { year, label });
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

const selectedTasks = computed(
  () => tasksByDate.value.get(selectedDate.value) ?? [],
);
const selectedLabel = computed(() =>
  selectedDate.value ? dateLabel(selectedDate.value) : '',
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

const {
  sheetVisible: taskSheetVisible,
  open: openTaskActions,
  select: selectTaskAction,
} = useTaskActions({
  remove: (task) => quest.removeTask(task.id),
});

const taskSheetItems = computed<ActionSheetItem[]>(() => [
  { key: 'edit', label: t('quest.history.editTask') },
  { key: 'delete', label: t('quest.history.deleteTask'), danger: true },
]);

function onTaskSheetSelect(key: string): void {
  selectTaskAction(key);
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
      <view class="back" @click="goBack">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ ui.labels.appTitle }}</text>
      </view>
    </view>

    <view class="history-title-row">
      <text class="ld-title">{{ t('quest.history.title') }}</text>
      <view class="history-switch">
        <text
          class="history-switch-item"
          :class="{ 'is-active': historyView === 'calendar' }"
          @click="historyView = 'calendar'"
          >{{ t('quest.history.calendar') }}</text
        >
        <text
          class="history-switch-item"
          :class="{ 'is-active': historyView === 'list' }"
          @click="historyView = 'list'"
          >{{ t('quest.history.list') }}</text
        >
      </view>
    </view>
    <text class="history-total">{{
      t('quest.history.total', { count: doneTasks.length })
    }}</text>

    <TagFilterBar
      class="history-filter"
      :options="tagOptions"
      :active="activeTags"
      @toggle="toggleTag"
    />

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="quest.loadAll()">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-if="loading && doneTasks.length === 0" class="empty">
      {{ t('common.loadingDb') }}
    </view>

    <view v-else-if="filteredDone.length === 0" class="empty">
      {{
        activeTags.length > 0
          ? t('quest.history.noTagRecords')
          : t('quest.history.noRecords')
      }}
    </view>

    <view v-else-if="historyView === 'calendar'" class="history-calendar-view">
      <ArchiveCalendar
        :tasks-by-date="tasksByDate"
        :selected-date="selectedDate"
        :today="todayDate"
        @update:selected-date="selectedDate = $event"
      />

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
          <ThemeIcon
            class="history-caret"
            :name="isOpen(group.date) ? 'chevron-down' : 'chevron-right'"
            :glyph="isOpen(group.date) ? '⌄' : '›'"
            :size="14"
            tone="muted"
          />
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
.back {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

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
