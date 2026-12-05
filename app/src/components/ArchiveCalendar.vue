<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import ThemeIcon from '@/components/ThemeIcon.vue';
import type { TaskListItem } from '@/data/services/taskService';
import {
  buildMonthGrid,
  monthOf,
  monthWeekdays,
  shiftMonth,
  type MonthCell,
} from '@/domain/monthGrid';
import { festivalOf } from '@/domain/festivals';
import { taskColorOf } from '@/domain/taskColor';
import { parseQuadrant } from '@/domain/quadrant';
import { calendarSpanOn } from '@/domain/calendarTasks';
import { getTimeZone } from '@/platform/device';

interface CalendarDay extends MonthCell {
  tasks: TaskListItem[];
  festival: string | null;
}

const props = withDefaults(
  defineProps<{
    tasksByDate: Map<string, TaskListItem[]>;
    selectedDate: string;
    today: string;
    /** 紧凑模式：格子里只显示圆点和数量，不铺任务标题 */
    compact?: boolean;
    /** 开启四象限后，任务条左侧显示象限色条 */
    showQuadrant?: boolean;
    /** 没有任何任务时也显示当前月，并允许自由翻月 */
    alwaysShow?: boolean;
  }>(),
  { compact: false, showQuadrant: false, alwaysShow: false },
);

const weekdays = computed(() => monthWeekdays());
const { t } = useI18n();
const zone = getTimeZone();

function spanOn(task: TaskListItem, date: string) {
  return calendarSpanOn(task, date, zone);
}

function taskColorClass(task: TaskListItem): string {
  return `task-color-${taskColorOf(task.color, task.id)}`;
}

/** 任务条左侧的小色条：红 / 蓝 / 黄 / 灰对应四象限。 */
function quadrantBarClass(task: TaskListItem): string {
  if (!props.showQuadrant) return '';
  const quadrant = parseQuadrant(task.quadrant);
  return quadrant ? `is-${quadrant}` : '';
}

function pillClass(task: TaskListItem, date: string): string[] {
  const span = spanOn(task, date);
  return [taskColorClass(task), span ? `is-span is-span-${span}` : ''];
}

function showPillTitle(task: TaskListItem, date: string): boolean {
  const span = spanOn(task, date);
  return span === null || span === 'start';
}

/** 色块任务排在当天最前，保证跨格子的栏目位置稳定。 */
function sortCellTasks(tasks: TaskListItem[], date: string): TaskListItem[] {
  return [...tasks].sort((a, b) => {
    const sa = spanOn(a, date) ? 0 : 1;
    const sb = spanOn(b, date) ? 0 : 1;
    return sa - sb;
  });
}

const emit = defineEmits<{
  'update:selectedDate': [value: string];
}>();

const todayMonth = computed(() => monthOf(props.today));
const visibleMonth = ref(
  props.selectedDate
    ? monthOf(props.selectedDate)
    : props.alwaysShow
      ? todayMonth.value
      : '',
);

const monthBounds = computed(() => {
  let min = '';
  let max = '';
  for (const date of props.tasksByDate.keys()) {
    const month = monthOf(date);
    if (!min || month < min) min = month;
    if (!max || month > max) max = month;
  }
  return { min, max };
});

const monthGrid = computed(() =>
  buildMonthGrid(
    visibleMonth.value ||
      monthBounds.value.max ||
      (props.alwaysShow ? todayMonth.value : ''),
  ),
);

const calendarWeeks = computed<CalendarDay[][]>(() =>
  monthGrid.value.weeks.map((week) =>
    week.map((cell) => ({
      ...cell,
      tasks: sortCellTasks(props.tasksByDate.get(cell.date) ?? [], cell.date),
      festival: festivalOf(cell.date),
    })),
  ),
);

// 没有任务时没有可参照的数据区间，仅在 alwaysShow 下允许自由翻月
const canPrevMonth = computed(() =>
  monthBounds.value.min
    ? visibleMonth.value > monthBounds.value.min
    : props.alwaysShow,
);

const canNextMonth = computed(() =>
  monthBounds.value.max
    ? visibleMonth.value < monthBounds.value.max
    : props.alwaysShow,
);

function latestDateInMonth(month: string): string {
  let latest = '';
  for (const [date, tasks] of props.tasksByDate) {
    if (tasks.length > 0 && monthOf(date) === month && date > latest) {
      latest = date;
    }
  }
  return latest;
}

function defaultDateForMonth(month: string): string {
  if (monthOf(props.today) === month && props.tasksByDate.has(props.today)) {
    return props.today;
  }
  const latest = latestDateInMonth(month);
  if (latest) return latest;
  return props.alwaysShow ? `${month}-01` : '';
}

function moveMonth(delta: number): void {
  const current = visibleMonth.value || todayMonth.value;
  const next = shiftMonth(current, delta);
  const bounds = monthBounds.value;
  if (bounds.min && bounds.max) {
    if (next < bounds.min || next > bounds.max) return;
  } else if (!props.alwaysShow) {
    return;
  }
  visibleMonth.value = next;
  emit('update:selectedDate', defaultDateForMonth(next));
}

function selectDay(cell: CalendarDay): void {
  if (cell.tasks.length === 0) return;
  const month = monthOf(cell.date);
  if (month !== visibleMonth.value) {
    if (month < monthBounds.value.min || month > monthBounds.value.max) return;
    visibleMonth.value = month;
  }
  emit('update:selectedDate', cell.date);
}

/** 数据或筛选变化后，把日历收敛到仍有记录的月份。 */
watch(
  () => props.tasksByDate,
  () => {
    const bounds = monthBounds.value;
    if (!bounds.max) {
      if (props.alwaysShow) {
        visibleMonth.value = todayMonth.value;
        if (monthOf(props.selectedDate) !== todayMonth.value) {
          emit('update:selectedDate', props.today);
        }
        return;
      }
      visibleMonth.value = '';
      return;
    }
    if (
      !visibleMonth.value ||
      visibleMonth.value < bounds.min ||
      visibleMonth.value > bounds.max
    ) {
      visibleMonth.value = bounds.max;
    }
    if (!props.selectedDate || !props.tasksByDate.has(props.selectedDate)) {
      emit('update:selectedDate', defaultDateForMonth(visibleMonth.value));
    }
  },
  { immediate: true },
);

watch(
  () => props.selectedDate,
  (date) => {
    if (!date) return;
    const month = monthOf(date);
    if (month >= monthBounds.value.min && month <= monthBounds.value.max) {
      visibleMonth.value = month;
    }
  },
);
</script>

<template>
  <view class="history-calendar">
    <view class="cal-month">
      <view
        class="cal-nav"
        :class="{ 'is-disabled': !canPrevMonth }"
        @click="moveMonth(-1)"
      >
        <ThemeIcon name="arrow-left" glyph="‹" :size="18" />
      </view>
      <text class="cal-month-label">{{ monthGrid.label }}</text>
      <view
        class="cal-nav"
        :class="{ 'is-disabled': !canNextMonth }"
        @click="moveMonth(1)"
      >
        <ThemeIcon name="arrow-right" glyph="›" :size="18" />
      </view>
    </view>

    <view class="cal-weekdays">
      <text v-for="weekday in weekdays" :key="weekday" class="cal-weekday">{{
        weekday
      }}</text>
    </view>

    <view v-for="(week, index) in calendarWeeks" :key="index" class="cal-week">
      <view
        v-for="cell in week"
        :key="cell.date"
        class="cal-cell"
        :class="{
          'is-outside': !cell.inMonth,
          'is-today': cell.date === today,
          'is-selected': cell.date === selectedDate,
          'has-tasks': cell.tasks.length > 0,
        }"
        @click="selectDay(cell)"
      >
        <view class="cal-day-head">
          <text class="cal-day-num">{{ cell.day }}</text>
          <text v-if="cell.date === today" class="cal-today-tag">{{
            t('quest.history.todayMark')
          }}</text>
          <text v-else-if="cell.festival" class="cal-festival">{{
            cell.festival
          }}</text>
        </view>
        <template v-if="cell.tasks.length > 0">
          <view v-if="compact" class="cal-compact">
            <view class="cal-dot" />
            <text v-if="cell.tasks.length > 1" class="cal-dot-count">{{
              cell.tasks.length
            }}</text>
          </view>
          <template v-else>
            <view
              v-for="task in cell.tasks.slice(0, 2)"
              :key="task.id"
              class="cal-pill"
              :class="pillClass(task, cell.date)"
              :title="task.title"
            >
              <view
                v-if="showPillTitle(task, cell.date) && quadrantBarClass(task)"
                class="cal-pill-bar"
                :class="quadrantBarClass(task)"
              />
              <text
                v-if="showPillTitle(task, cell.date)"
                class="cal-pill-text"
                >{{ task.title }}</text
              >
            </view>
            <text v-if="cell.tasks.length > 2" class="cal-pill-more"
              >+{{ cell.tasks.length - 2 }}</text
            >
          </template>
        </template>
      </view>
    </view>
  </view>
</template>

<style scoped>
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
  min-height: 68px;
  padding: 4px 3px 3px;
  border-right: 1px solid var(--ld-line);
}

.cal-day-head {
  display: flex;
  align-items: baseline;
  gap: 2px;
  min-width: 0;
}

.cal-festival {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-micro);
  line-height: 1.2;
  color: var(--ld-muted);
  text-align: right;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.cal-today-tag {
  flex: none;
  padding: 0 3px;
  font-size: var(--ld-fs-micro);
  line-height: 1.4;
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-radius: 2px;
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
  width: 100%;
  margin-top: 2px;
  padding: 1px 3px;
  overflow: hidden;
  background-color: var(--ld-accent-soft);
  border-radius: 3px;
}

/* 跨日期色块：中间格不显示标题，只保留连续的底色；左右多伸出一段盖住格线与留白 */
.cal-pill.is-span {
  position: relative;
  z-index: 1;
  width: calc(100% + 12px);
  min-height: 15px;
  margin-right: -6px;
  margin-left: -6px;
  padding-top: 0;
  padding-bottom: 0;
  border-radius: 0;
}

.cal-pill.is-span-start {
  width: calc(100% + 9px);
  margin-right: -6px;
  margin-left: -3px;
  padding-left: 6px;
  border-top-left-radius: 3px;
  border-bottom-left-radius: 3px;
}

.cal-pill.is-span-end {
  width: calc(100% + 9px);
  margin-right: -3px;
  margin-left: -6px;
  padding-right: 6px;
  border-top-right-radius: 3px;
  border-bottom-right-radius: 3px;
}

.cal-pill-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-micro);
  line-height: 1.3;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* 任务条左侧的象限色条 */
.cal-pill-bar {
  flex: none;
  align-self: stretch;
  width: 3px;
  min-height: 10px;
  margin-right: 4px;
  background-color: var(--ld-q4);
  border-radius: 1px;
}

.cal-pill-bar.is-q1 {
  background-color: var(--ld-q1);
}

.cal-pill-bar.is-q2 {
  background-color: var(--ld-q2);
}

.cal-pill-bar.is-q3 {
  background-color: var(--ld-q3);
}

.cal-pill-bar.is-q4 {
  background-color: var(--ld-q4);
}

/* 任务色：创建时随机分配，日历里用于区分任务 */
.cal-pill.task-color-c1 {
  background-color: var(--ld-task-c1);
}

.cal-pill.task-color-c2 {
  background-color: var(--ld-task-c2);
}

.cal-pill.task-color-c3 {
  background-color: var(--ld-task-c3);
}

.cal-pill.task-color-c4 {
  background-color: var(--ld-task-c4);
}

.cal-pill.task-color-c5 {
  background-color: var(--ld-task-c5);
}

.cal-pill.task-color-c6 {
  background-color: var(--ld-task-c6);
}

.cal-pill.task-color-c7 {
  background-color: var(--ld-task-c7);
}

.cal-pill.task-color-c8 {
  background-color: var(--ld-task-c8);
}

.cal-pill-more {
  display: block;
  flex-shrink: 0;
  margin-top: 2px;
  font-size: var(--ld-fs-micro);
  line-height: 1.3;
  color: var(--ld-accent-deep);
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.cal-compact {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  margin-top: 3px;
}

.cal-dot {
  width: 5px;
  height: 5px;
  background-color: var(--ld-accent);
  border-radius: 50%;
}

.cal-dot-count {
  font-size: var(--ld-fs-micro);
  line-height: 1;
  color: var(--ld-accent-deep);
  font-variant-numeric: tabular-nums;
}

.cal-cell.is-outside .cal-dot,
.cal-cell.is-outside .cal-dot-count {
  opacity: 0.45;
}

.cal-cell.is-outside .cal-festival,
.cal-cell.is-outside .cal-pill,
.cal-cell.is-outside .cal-pill-more {
  opacity: 0.45;
}
</style>
