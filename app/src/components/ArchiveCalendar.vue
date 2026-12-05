<script setup lang="ts">
import { computed, ref, watch } from 'vue';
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
  }>(),
  { compact: false },
);

const weekdays = computed(() => monthWeekdays());

const emit = defineEmits<{
  'update:selectedDate': [value: string];
}>();

const visibleMonth = ref(props.selectedDate ? monthOf(props.selectedDate) : '');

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
  buildMonthGrid(visibleMonth.value || monthBounds.value.max || ''),
);

const calendarWeeks = computed<CalendarDay[][]>(() =>
  monthGrid.value.weeks.map((week) =>
    week.map((cell) => ({
      ...cell,
      tasks: props.tasksByDate.get(cell.date) ?? [],
      festival: festivalOf(cell.date),
    })),
  ),
);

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
  return latestDateInMonth(month);
}

function moveMonth(delta: number): void {
  const next = shiftMonth(visibleMonth.value, delta);
  if (next < monthBounds.value.min || next > monthBounds.value.max) return;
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
          <text v-if="cell.festival" class="cal-festival">{{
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
            >
              <text class="cal-pill-text">{{ task.title }}</text>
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
