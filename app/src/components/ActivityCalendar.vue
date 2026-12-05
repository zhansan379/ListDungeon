<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  buildActivityCalendar,
  calendarWeekdays,
  type CalendarCell,
} from '@/domain/activityCalendar';
import type { DailyStat } from '@/domain/types';
import { useUiModeStore } from '@/stores/uiMode';

const props = withDefaults(
  defineProps<{
    days: DailyStat[];
    today: string;
    months?: number;
  }>(),
  { months: 3 },
);

const GAP = 4;
const LABEL_W = 14;
const LABEL_GAP = 6;
const PANEL_PAD = 14;

const ui = useUiModeStore();
const { t } = useI18n();
const weekdays = computed(() => calendarWeekdays());

const calendar = computed(() =>
  buildActivityCalendar(props.days, {
    today: props.today,
    months: props.months,
  }),
);

/** 格子按一屏宽度均分，最多 20px，避免周数少时过胖。 */
const cellSize = computed(() => {
  const info = uni.getWindowInfo ? uni.getWindowInfo() : { windowWidth: 375 };
  const pageWidth = Math.min(info.windowWidth || 375, 560) - 32;
  const available = pageWidth - PANEL_PAD * 2 - LABEL_W - LABEL_GAP;
  const count = Math.max(1, calendar.value.weeks.length);
  const raw = Math.floor((available - (count - 1) * GAP) / count);
  return Math.max(10, Math.min(raw, 24));
});

const gridWidth = computed(() => {
  const count = Math.max(1, calendar.value.weeks.length);
  return LABEL_W + LABEL_GAP + count * cellSize.value + (count - 1) * GAP;
});

const selected = ref<CalendarCell | null>(null);

const info = computed(() => {
  const cell = selected.value;
  if (cell) {
    return ui.labels.calendarInfo(
      cell.localDate.slice(5),
      cell.taskCount,
      cell.reviewCount,
      cell.xpGained,
    );
  }
  return t('components.calendarActive', {
    count: calendar.value.activeDays,
  });
});

function pick(cell: CalendarCell | null): void {
  if (!cell) return;
  selected.value = selected.value?.localDate === cell.localDate ? null : cell;
}
</script>

<template>
  <view class="ld-panel cal-panel">
    <view class="cal" :style="{ width: `${gridWidth}px` }">
      <view
        class="cal-months"
        :style="{
          paddingLeft: `${LABEL_W + LABEL_GAP}px`,
          gap: `${GAP}px`,
        }"
      >
        <view
          v-for="week in calendar.weeks"
          :key="`month-${week.key}`"
          class="cal-month"
          :style="{ width: `${cellSize}px` }"
        >
          <text v-if="week.monthLabel" class="cal-month-text">
            {{ week.monthLabel }}
          </text>
        </view>
      </view>

      <view class="cal-body">
        <view
          class="cal-weekdays"
          :style="{ width: `${LABEL_W}px`, gap: `${GAP}px` }"
        >
          <view
            v-for="(label, index) in weekdays"
            :key="label"
            class="cal-weekday"
            :style="{ height: `${cellSize}px` }"
          >
            <text v-if="index % 2 === 0" class="cal-weekday-text">
              {{ label }}
            </text>
          </view>
        </view>

        <view
          class="cal-weeks"
          :style="{ marginLeft: `${LABEL_GAP}px`, gap: `${GAP}px` }"
        >
          <view
            v-for="week in calendar.weeks"
            :key="week.key"
            class="cal-week"
            :style="{ gap: `${GAP}px` }"
          >
            <view
              v-for="(cell, index) in week.cells"
              :key="`${week.key}-${index}`"
              class="cal-cell"
              :class="[
                cell ? `is-level-${cell.level}` : 'is-blank',
                {
                  'is-picked': !!cell && selected?.localDate === cell.localDate,
                },
              ]"
              :style="{ width: `${cellSize}px`, height: `${cellSize}px` }"
              @click="pick(cell)"
            />
          </view>
        </view>
      </view>
    </view>

    <view class="cal-foot">
      <text class="cal-info">{{ info }}</text>
      <view class="cal-legend">
        <text class="cal-legend-text">{{ t('components.calendarLess') }}</text>
        <view
          v-for="level in 5"
          :key="level"
          class="cal-swatch"
          :class="`is-level-${level - 1}`"
        />
        <text class="cal-legend-text">{{ t('components.calendarMore') }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.cal-panel {
  margin-top: 10px;
  padding: 12px 14px 10px;
}

.cal {
  margin: 0 auto;
}

.cal-months {
  display: flex;
  height: 14px;
}

.cal-month {
  flex: 0 0 auto;
}

.cal-month-text {
  display: block;
  font-size: var(--ld-fs-micro);
  line-height: 14px;
  white-space: nowrap;
  color: var(--ld-muted);
}

.cal-body {
  display: flex;
  align-items: flex-start;
}

.cal-weekdays {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
}

.cal-weekday {
  display: flex;
  align-items: center;
}

.cal-weekday-text {
  font-size: var(--ld-fs-micro);
  line-height: 1;
  color: var(--ld-muted);
}

.cal-weeks {
  display: flex;
  align-items: flex-start;
}

.cal-week {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
}

.cal-cell {
  flex: 0 0 auto;
  border-radius: var(--ld-cal-radius);
  background-color: var(--ld-cal-0);
}

.cal-cell.is-blank {
  background-color: transparent;
}

.cal-cell.is-picked {
  box-shadow: 0 0 0 2px var(--ld-ink);
}

.cal-swatch {
  width: 8px;
  height: 8px;
  border-radius: var(--ld-cal-radius);
  background-color: var(--ld-cal-0);
}

.is-level-1 {
  background-color: var(--ld-cal-1);
}

.is-level-2 {
  background-color: var(--ld-cal-2);
}

.is-level-3 {
  background-color: var(--ld-cal-3);
}

.is-level-4 {
  background-color: var(--ld-cal-4);
}

.cal-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}

.cal-info {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.cal-legend {
  display: flex;
  align-items: center;
}

.cal-legend-text {
  margin: 0 4px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.cal-swatch + .cal-swatch {
  margin-left: 3px;
}
</style>
