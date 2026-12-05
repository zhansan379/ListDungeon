<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import ArchiveCalendar from '@/components/ArchiveCalendar.vue';
import LevelUpDialog from '@/components/LevelUpDialog.vue';
import LdToast from '@/components/LdToast.vue';
import QuestTaskRow from '@/components/QuestTaskRow.vue';
import TagFilterBar from '@/components/TagFilterBar.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useTaskActions } from '@/composables/useTaskActions';
import type { TaskListItem } from '@/data/services/taskService';
import { parseTaskTags } from '@/domain/taskMeta';
import { localDate, shiftLocalDate } from '@/domain/time';
import { getTimeZone } from '@/platform/device';
import { useQuestStore } from '@/stores/quest';
import { useUiModeStore } from '@/stores/uiMode';

type CalendarFilter = 'all' | 'open' | 'done';

const theme = usePageTheme();
const quest = useQuestStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { tasks, loading, busy, error, toast } = storeToRefs(quest);

const zone = getTimeZone();
const todayDate = localDate(Date.now(), zone);
const selectedDate = ref(todayDate);
const activeFilter = ref<CalendarFilter>('all');
const activeTags = ref<string[]>([]);

onLoad((query) => {
  const filter = query?.filter;
  if (filter === 'open' || filter === 'done' || filter === 'all') {
    activeFilter.value = filter;
  }
});

const filterTabs = computed<
  Array<{ key: CalendarFilter; label: string; count: number }>
>(() => [
  {
    key: 'all',
    label: t('quest.calendar.all'),
    count: tasks.value.length,
  },
  {
    key: 'open',
    label: t('quest.calendar.open'),
    count: tasks.value.filter((task) => task.status !== 'done').length,
  },
  {
    key: 'done',
    label: t('quest.calendar.done'),
    count: tasks.value.filter((task) => task.status === 'done').length,
  },
]);

const statusTasks = computed(() => {
  if (activeFilter.value === 'open') {
    return tasks.value.filter((task) => task.status !== 'done');
  }
  if (activeFilter.value === 'done') {
    return tasks.value.filter((task) => task.status === 'done');
  }
  return tasks.value;
});

const tagOptions = computed(() => {
  const counts = new Map<string, number>();
  for (const task of statusTasks.value) {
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

const filteredTasks = computed(() => {
  if (activeTags.value.length === 0) return statusTasks.value;
  return statusTasks.value.filter((task) =>
    parseTaskTags(task.tags).some((tag) => activeTags.value.includes(tag)),
  );
});

function isTagActive(tag: string): boolean {
  return activeTags.value.includes(tag);
}

function toggleTag(tag: string): void {
  activeTags.value = isTagActive(tag)
    ? activeTags.value.filter((item) => item !== tag)
    : [...activeTags.value, tag];
}

function taskDate(task: TaskListItem): string | null {
  if (task.status === 'done') {
    const stamp = task.completed_at ?? task.due_at ?? task.start_at;
    return stamp ? localDate(stamp, zone) : null;
  }
  // 有截止日就按截止日归档；只有开始日的任务也进日历，避免日历变空。
  const stamp = task.due_at ?? task.start_at;
  return stamp ? localDate(stamp, zone) : null;
}

const tasksByDate = computed(() => {
  const map = new Map<string, TaskListItem[]>();
  for (const task of filteredTasks.value) {
    const date = taskDate(task);
    if (!date) continue;
    const list = map.get(date);
    if (list) list.push(task);
    else map.set(date, [task]);
  }
  return map;
});

const datedCount = computed(() => {
  let count = 0;
  for (const list of tasksByDate.value.values()) count += list.length;
  return count;
});

const unscheduledTasks = computed(() =>
  filteredTasks.value.filter(
    (task) => task.status !== 'done' && !taskDate(task),
  ),
);

const selectedTasks = computed(
  () => tasksByDate.value.get(selectedDate.value) ?? [],
);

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

const selectedLabel = computed(() =>
  selectedDate.value ? dateLabel(selectedDate.value) : '',
);

function rowVariant(task: TaskListItem): 'open' | 'done' {
  return task.status === 'done' ? 'done' : 'open';
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.switchTab({ url: '/pages/quest/index' }),
  });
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

onShow(() => {
  void quest.loadAll();
});
</script>

<template>
  <view class="ld-page calendar-page" :class="theme.themeClass">
    <view class="top-line">
      <view class="back" @click="goBack">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ ui.labels.appTitle }}</text>
      </view>
    </view>

    <view class="calendar-title-row">
      <text class="ld-title">{{ t('quest.calendar.title') }}</text>
      <text class="calendar-total">{{ filteredTasks.length }}</text>
    </view>

    <view class="calendar-tabs">
      <view
        v-for="tab in filterTabs"
        :key="tab.key"
        class="calendar-tab"
        :class="{ 'is-active': activeFilter === tab.key }"
        @click="activeFilter = tab.key"
      >
        <text>{{ tab.label }}</text>
        <text class="calendar-tab-count">{{ tab.count }}</text>
      </view>
    </view>

    <TagFilterBar
      v-if="tagOptions.length > 0"
      class="calendar-filter"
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

    <view v-if="loading && tasks.length === 0" class="empty">
      {{ t('common.loadingDb') }}
    </view>

    <view v-else-if="filteredTasks.length === 0" class="empty">
      {{
        activeTags.length > 0
          ? t('quest.history.noTagRecords')
          : t('quest.calendar.noAny')
      }}
    </view>

    <template v-else>
      <ArchiveCalendar
        v-if="datedCount > 0"
        compact
        :tasks-by-date="tasksByDate"
        :selected-date="selectedDate"
        :today="todayDate"
        @update:selected-date="selectedDate = $event"
      />

      <view v-if="selectedTasks.length > 0" class="calendar-group">
        <view class="calendar-head">
          <text class="calendar-date">{{ selectedLabel }}</text>
          <text class="calendar-count">{{ selectedTasks.length }}</text>
        </view>
        <QuestTaskRow
          v-for="task in selectedTasks"
          :key="task.id"
          :task="task"
          :variant="rowVariant(task)"
          :busy="busy"
          :show-xp="ui.showXp"
          :show-quadrant="true"
          @click="onRowClick(task)"
          @menu="openTaskActions(task)"
          @step-toggle="quest.toggleStep"
        />
      </view>

      <view v-if="unscheduledTasks.length > 0" class="calendar-group">
        <view class="calendar-head">
          <text class="calendar-date">{{
            t('quest.calendar.unscheduled')
          }}</text>
          <text class="calendar-count">{{ unscheduledTasks.length }}</text>
        </view>
        <QuestTaskRow
          v-for="task in unscheduledTasks"
          :key="task.id"
          :task="task"
          variant="open"
          :busy="busy"
          :show-xp="ui.showXp"
          :show-quadrant="true"
          @click="onRowClick(task)"
          @menu="openTaskActions(task)"
          @step-toggle="quest.toggleStep"
        />
      </view>
    </template>

    <LevelUpDialog
      v-if="ui.showXp"
      :visible="quest.levelUp !== null"
      :from="quest.levelUp?.from ?? 0"
      :to="quest.levelUp?.to ?? 0"
      :source="quest.levelUp?.source"
      :action-text="ui.labels.continueAction"
      :theme="theme.theme"
      @close="quest.dismissLevelUp()"
    />

    <LdToast v-if="toast" :text="toast.text" />

    <ActionSheet
      :visible="taskSheetVisible"
      :items="taskSheetItems"
      @select="onTaskSheetSelect"
      @close="taskSheetVisible = false"
    />
  </view>
</template>

<style scoped>
.calendar-page {
  padding-bottom: calc(24px + env(safe-area-inset-bottom));
}

.top-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 34px;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.calendar-filter {
  margin: 12px 0 0;
}

.calendar-title-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
}

.calendar-total {
  font-size: var(--ld-fs-body);
  color: var(--ld-muted);
}

.calendar-tabs {
  display: flex;
  gap: 6px;
  margin: 14px 0 12px;
}

.calendar-tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
  background-color: var(--ld-bg-alt);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: 999px;
}

.calendar-tab.is-active {
  color: var(--ld-accent-on);
  background-color: var(--ld-accent);
  border-color: var(--ld-accent);
}

.calendar-tab-count {
  font-size: var(--ld-fs-micro);
  opacity: 0.78;
}

.calendar-group {
  margin-top: 14px;
}

.calendar-head {
  display: flex;
  align-items: center;
  padding-bottom: 6px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.calendar-date {
  flex: 1;
  font-size: var(--ld-fs-body);
  font-weight: 700;
}

.calendar-count {
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.error-box,
.empty {
  padding: 18px 0;
  text-align: center;
  font-size: var(--ld-fs-caption);
  color: var(--ld-muted);
}
</style>
