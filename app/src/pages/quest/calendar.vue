<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onLoad, onShow, onUnload } from '@dcloudio/uni-app';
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
import {
  calendarRangeOf,
  calendarStamp,
  isRecurringCalendarTask,
  occurrenceMatchesCalendarDate,
} from '@/domain/calendarTasks';
import { festivalOf } from '@/domain/festivals';
import { isRepeatingRule } from '@/domain/repeat';
import { localDate, shiftLocalDate } from '@/domain/time';
import { getTimeZone } from '@/platform/device';
import { useQuestStore } from '@/stores/quest';
import { useQuestViewPrefsStore } from '@/stores/questViewPrefs';
import { useUiModeStore } from '@/stores/uiMode';

type CalendarFilter = 'open' | 'done';

const theme = usePageTheme();
const quest = useQuestStore();
const questView = useQuestViewPrefsStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { tasks, loading, busy, error, toast } = storeToRefs(quest);
const quadrantEnabled = computed(() => questView.quadrantEnabled);

const zone = getTimeZone();
const todayDate = localDate(Date.now(), zone);
const selectedDate = ref(todayDate);
const activeFilter = ref<CalendarFilter>('open');
const activeTags = ref<string[]>([]);

onLoad((query) => {
  const filter = query?.filter;
  // 兼容旧链接：?filter=all 或未传时都落到待完成
  if (filter === 'done') activeFilter.value = 'done';
  else if (filter === 'open') activeFilter.value = 'open';
});

const filterTabs = computed<
  Array<{ key: CalendarFilter; label: string; count: number }>
>(() => [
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

const statusTasks = computed(() =>
  activeFilter.value === 'done'
    ? tasks.value.filter((task) => task.status === 'done')
    : tasks.value.filter((task) => task.status !== 'done'),
);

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
  // 已完成按完成日；未完成按 截止日 ?? 开始日，与桌面端统一。
  const stamp =
    task.status === 'done'
      ? calendarStamp(task, 'completed')
      : calendarStamp(task, 'due');
  return stamp === null ? null : localDate(stamp, zone);
}

/** 重复任务投影窗口：从今天起向后一年，往回不投影，避免和历史实例重复。 */
const PROJECTION_DAYS = 365;

const recurringCandidates = computed(() =>
  activeFilter.value === 'done'
    ? []
    : filteredTasks.value.filter((task) => isRecurringCalendarTask(task)),
);

const tasksByDate = computed(() => {
  const map = new Map<string, TaskListItem[]>();
  const push = (date: string, task: TaskListItem): void => {
    const list = map.get(date);
    if (list) {
      if (!list.some((item) => item.id === task.id)) list.push(task);
    } else {
      map.set(date, [task]);
    }
  };

  for (const task of filteredTasks.value) {
    // 单次任务的开始→截止区间展开到每一天，日历里画成跨日期色块
    const range = calendarRangeOf(task, zone);
    if (range) {
      for (
        let date = range.start;
        date <= range.end;
        date = shiftLocalDate(date, 1)
      ) {
        push(date, task);
      }
      continue;
    }
    const date = taskDate(task);
    if (date) push(date, task);
  }

  const candidates = recurringCandidates.value;
  if (candidates.length > 0) {
    const end = shiftLocalDate(todayDate, PROJECTION_DAYS);
    for (let date = todayDate; date <= end; date = shiftLocalDate(date, 1)) {
      for (const task of candidates) {
        if (occurrenceMatchesCalendarDate(task, date, zone)) push(date, task);
      }
    }
  }

  return map;
});

const datedCount = computed(
  () => filteredTasks.value.filter((task) => taskDate(task) !== null).length,
);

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

const selectedFestival = computed(() => festivalOf(selectedDate.value));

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
  if (isRepeatingRule(task.repeat_rule) && selectedDate.value > todayDate) {
    // 重复任务的各期共享同一份配置，但完成只作用于当前这一期：
    // 点未来投影格不应当把今天（或当前未完成的一期）勾掉。
    uni.showToast({
      title: t('quest.calendar.repeatCurrentOnly'),
      icon: 'none',
    });
    return;
  }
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

type PlusScreen = { lockOrientation?: (orientation: string) => void };

function plusScreen(): PlusScreen | null {
  const plusApi = (globalThis as { plus?: { screen?: PlusScreen } }).plus;
  return plusApi?.screen ?? null;
}

const isLandscape = ref(false);
/** 只有用户在本页点过旋转才在离开时恢复竖屏，避免打断系统自动旋转 */
let rotatedByButton = false;

function readOrientation(): void {
  const info = uni.getWindowInfo
    ? uni.getWindowInfo()
    : uni.getSystemInfoSync();
  const width = Number(info.windowWidth) || 0;
  const height = Number(info.windowHeight) || 0;
  if (width > 0 && height > 0) isLandscape.value = width > height;
}

const rotateLabel = computed(() =>
  isLandscape.value
    ? t('quest.calendar.rotatePortrait')
    : t('quest.calendar.rotateLandscape'),
);

function notifyRotateUnsupported(): void {
  uni.showToast({
    title: t('quest.calendar.rotateUnsupported'),
    icon: 'none',
  });
}

/** 任务日历在横屏下格子更宽，能同时看到更多任务标题。 */
function toggleOrientation(): void {
  // #ifdef APP-PLUS
  const screen = plusScreen();
  if (!screen?.lockOrientation) {
    notifyRotateUnsupported();
    return;
  }
  const next = isLandscape.value ? 'portrait-primary' : 'landscape-primary';
  try {
    screen.lockOrientation(next);
    rotatedByButton = true;
    // 以 resize 回调为准，这里先给出即时反馈
    isLandscape.value = next === 'landscape-primary';
  } catch {
    notifyRotateUnsupported();
  }
  // #endif
  // #ifndef APP-PLUS
  notifyRotateUnsupported();
  // #endif
}

onMounted(() => {
  readOrientation();
  const api = uni as unknown as {
    onWindowResize?: (handler: () => void) => void;
  };
  api.onWindowResize?.(readOrientation);
});

onUnmounted(() => {
  const api = uni as unknown as {
    offWindowResize?: (handler: () => void) => void;
  };
  api.offWindowResize?.(readOrientation);
});

onUnload(() => {
  // #ifdef APP-PLUS
  if (!rotatedByButton) return;
  try {
    plusScreen()?.lockOrientation?.('portrait-primary');
  } catch {
    // 恢复失败不影响页面返回
  }
  rotatedByButton = false;
  // #endif
});

onShow(() => {
  readOrientation();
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
      <view
        class="rotate-entry"
        :class="{ 'is-active': isLandscape }"
        :title="rotateLabel"
        :aria-label="rotateLabel"
        @click="toggleOrientation"
      >
        <ThemeIcon name="rotate" glyph="⟳" :size="18" tone="current" />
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
        :tasks-by-date="tasksByDate"
        :selected-date="selectedDate"
        :today="todayDate"
        :show-quadrant="quadrantEnabled"
        @update:selected-date="selectedDate = $event"
      />

      <view v-if="selectedTasks.length > 0" class="calendar-group">
        <view class="calendar-head">
          <text class="calendar-date">{{ selectedLabel }}</text>
          <text v-if="selectedFestival" class="calendar-festival">{{
            selectedFestival
          }}</text>
          <text class="calendar-count">{{ selectedTasks.length }}</text>
        </view>
        <QuestTaskRow
          v-for="task in selectedTasks"
          :key="task.id"
          :task="task"
          :variant="rowVariant(task)"
          :busy="busy"
          :show-xp="ui.showXp"
          :show-quadrant="quadrantEnabled"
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
          :show-quadrant="quadrantEnabled"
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

.rotate-entry {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  color: var(--ld-text-soft);
  transition: color var(--ld-dur-feedback) var(--ld-ease-feedback);
}

.rotate-entry.is-active {
  color: var(--ld-accent);
}

.rotate-entry:active {
  opacity: 0.6;
}

/* 横屏时放宽页面，月历七列能铺开显示更多标题 */
@media (orientation: landscape) {
  .calendar-page {
    max-width: 920px;
  }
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

.calendar-festival {
  flex-shrink: 0;
  margin-right: 8px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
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
