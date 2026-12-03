<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import ChartPlaceholder from '@/components/ChartPlaceholder.vue';
import {
  formatFocusDuration,
  formatHourRange,
  type FocusPeriod,
} from '@/domain/focus';
import { useFocusStatsStore } from '@/stores/focusStats';
import { useUiModeStore } from '@/stores/uiMode';

const focusStats = useFocusStatsStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { data, period, customFrom, customTo, loading, error } =
  storeToRefs(focusStats);

const PERIODS = computed<Array<{ key: FocusPeriod; label: string }>>(() => [
  { key: 'day', label: t('focus.stats.today') },
  { key: 'week', label: t('focus.stats.week') },
  { key: 'month', label: t('focus.stats.month') },
  { key: 'custom', label: t('focus.stats.custom') },
]);

const COLORS = [
  'var(--ld-accent)',
  'var(--ld-accent-2)',
  'var(--ld-warn)',
  'var(--ld-q3)',
  'var(--ld-q4)',
  'var(--ld-danger)',
  'var(--ld-muted)',
];

const HOUR_LABELS = computed(() => [
  t('focus.stats.hour0'),
  t('focus.stats.hour6'),
  t('focus.stats.hour12'),
  t('focus.stats.hour18'),
  t('focus.stats.hour23'),
]);

const totalText = computed(() =>
  formatFocusDuration(data.value?.stats.totalMs ?? 0),
);
const overtimeText = computed(() =>
  formatFocusDuration(data.value?.stats.overtimeMs ?? 0),
);
const breakText = computed(() => formatFocusDuration(data.value?.breakMs ?? 0));
const hasOvertime = computed(() => (data.value?.stats.overtimeMs ?? 0) > 0);
const hasBreak = computed(() => (data.value?.breakMs ?? 0) > 0);
const hasFocusData = computed(() => (data.value?.stats.totalMs ?? 0) > 0);

const slices = computed(() => {
  const stats = data.value?.stats;
  if (!stats || stats.totalMs <= 0) return [];
  return stats.slices.map((slice, index) => ({
    key: slice.key,
    label: slice.label,
    color: COLORS[index % COLORS.length] ?? COLORS[0],
    percent: (slice.ms / stats.totalMs) * 100,
    durationText: formatFocusDuration(slice.ms),
  }));
});

const donutStyle = computed(() => {
  if (slices.value.length === 0) {
    return { background: 'var(--ld-track)' };
  }
  let cursor = 0;
  const stops = slices.value.map((slice) => {
    const start = cursor;
    cursor += slice.percent;
    return `${slice.color} ${start.toFixed(2)}% ${cursor.toFixed(2)}%`;
  });
  return { background: `conic-gradient(from -90deg, ${stops.join(', ')})` };
});

const maxHourMs = computed(() =>
  Math.max(1, ...(data.value?.stats.byHour ?? [])),
);

const hourBars = computed(() => {
  const stats = data.value?.stats;
  if (!stats) return [];
  return stats.byHour.map((ms, hour) => ({
    hour,
    height: ms > 0 ? Math.max(4, (ms / maxHourMs.value) * 100) : 0,
    peak: stats.peakHour === hour && stats.peakMs > 0,
  }));
});

const peakText = computed(() => {
  const stats = data.value?.stats;
  if (!stats || stats.peakHour === null || stats.peakMs <= 0) return '';
  return t('focus.stats.peak', {
    range: formatHourRange(stats.peakHour),
  });
});

function choosePeriod(value: FocusPeriod): void {
  void focusStats.setPeriod(value);
}

function changeFrom(event: { detail: { value: string } }): void {
  void focusStats.setCustomRange(event.detail.value, customTo.value);
}

function changeTo(event: { detail: { value: string } }): void {
  void focusStats.setCustomRange(customFrom.value, event.detail.value);
}
</script>

<template>
  <view class="source-panel">
    <view class="focus-periods">
      <text
        v-for="item in PERIODS"
        :key="item.key"
        class="focus-period"
        :class="{ 'is-active': period === item.key }"
        @click="choosePeriod(item.key)"
        >{{ item.label }}</text
      >
    </view>

    <view v-if="period === 'custom'" class="focus-custom">
      <picker
        mode="date"
        :value="customFrom"
        :end="customTo"
        @change="changeFrom"
      >
        <view class="focus-date">{{ customFrom }}</view>
      </picker>
      <text class="focus-custom-sep">{{ t('focus.stats.to') }}</text>
      <picker
        mode="date"
        :value="customTo"
        :start="customFrom"
        @change="changeTo"
      >
        <view class="focus-date">{{ customTo }}</view>
      </picker>
    </view>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
    </view>

    <template v-else-if="loading && !data">
      <view class="focus-summary focus-skeleton">
        <view v-for="item in 3" :key="item" class="focus-summary-item">
          <view class="sk-line is-value" />
          <view class="sk-line is-label" />
        </view>
      </view>

      <view class="chart-block">
        <view class="chart-head">
          <text class="chart-title">{{ t('focus.stats.distribution') }}</text>
        </view>
        <ChartPlaceholder variant="donut" mode="loading" />
      </view>

      <view class="focus-hours">
        <view class="focus-hours-head">
          <text class="focus-hours-title">{{ t('focus.stats.hours') }}</text>
        </view>
        <ChartPlaceholder variant="hours" mode="loading" />
      </view>
    </template>

    <template v-else-if="hasFocusData">
      <view class="focus-summary">
        <view class="focus-summary-item">
          <text class="focus-summary-value">{{ totalText }}</text>
          <text class="focus-summary-label">{{ t('focus.stats.focus') }}</text>
        </view>
        <view v-if="hasOvertime" class="focus-summary-item">
          <text class="focus-summary-value focus-summary-flow"
            >+{{ overtimeText }}</text
          >
          <text class="focus-summary-label">{{ ui.labels.flowShort }}</text>
        </view>
        <view v-if="hasBreak" class="focus-summary-item">
          <text class="focus-summary-value">{{ breakText }}</text>
          <text class="focus-summary-label">{{ t('focus.stats.rest') }}</text>
        </view>
      </view>

      <view class="chart-block">
        <view class="chart-head">
          <text class="chart-title">{{ t('focus.stats.distribution') }}</text>
        </view>
        <view class="focus-chart">
          <view class="focus-donut" :style="donutStyle">
            <view class="focus-donut-hole">
              <text class="focus-donut-total">{{ totalText }}</text>
              <text class="focus-donut-sub">{{
                t('focus.stats.sessions', { count: data.stats.sessionCount })
              }}</text>
            </view>
          </view>

          <view class="focus-legend">
            <view v-for="slice in slices" :key="slice.key" class="legend-row">
              <view
                class="legend-dot"
                :style="{ backgroundColor: slice.color }"
              />
              <text class="legend-label">{{ slice.label }}</text>
              <text class="legend-value">{{ slice.durationText }}</text>
            </view>
          </view>
        </view>
      </view>

      <view class="focus-hours">
        <view class="focus-hours-head">
          <text class="focus-hours-title">{{ t('focus.stats.hours') }}</text>
          <text v-if="peakText" class="focus-hours-peak">{{ peakText }}</text>
        </view>
        <view class="hour-bars">
          <view v-for="bar in hourBars" :key="bar.hour" class="hour-bar-track">
            <view
              class="hour-bar"
              :class="{ 'is-peak': bar.peak }"
              :style="{ height: `${bar.height}%` }"
            />
          </view>
        </view>
        <view class="hour-axis">
          <text
            v-for="label in HOUR_LABELS"
            :key="label"
            class="hour-axis-label"
            >{{ label }}</text
          >
        </view>
      </view>
    </template>

    <template v-else>
      <view class="chart-block">
        <view class="chart-head">
          <text class="chart-title">{{ t('focus.stats.distribution') }}</text>
        </view>
        <ChartPlaceholder variant="donut" :message="t('focus.stats.empty')" />
      </view>

      <view class="focus-hours">
        <view class="focus-hours-head">
          <text class="focus-hours-title">{{ t('focus.stats.hours') }}</text>
        </view>
        <ChartPlaceholder variant="hours" />
      </view>
    </template>
  </view>
</template>

<style scoped>
.focus-periods {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}

.focus-period {
  flex: 1;
  padding: 5px 0;
  font-size: var(--ld-fs-note);
  text-align: center;
  color: var(--ld-text-soft);
  background-color: var(--ld-bg-alt);
  border: var(--ld-stroke-w) solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.focus-period.is-active {
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-color: var(--ld-accent);
}

.focus-custom {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.focus-custom picker {
  flex: 1;
}

.focus-date {
  padding: 7px 10px;
  font-size: var(--ld-fs-caption);
  text-align: center;
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-line);
  border-radius: var(--ld-radius);
  font-variant-numeric: tabular-nums;
}

.focus-custom-sep {
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.focus-summary {
  display: flex;
  gap: 22px;
  margin-top: 14px;
}

.focus-summary-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.focus-summary-value {
  font-size: var(--ld-fs-section);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--ld-ink);
}

.focus-summary-flow {
  color: var(--ld-accent);
}

.focus-summary-label {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.focus-chart {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 10px;
}

.focus-donut {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 132px;
  height: 132px;
  border-radius: 50%;
}

.focus-donut-hole {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 92px;
  height: 92px;
  padding: 0 6px;
  background-color: var(--ld-panel);
  border-radius: 50%;
}

.focus-donut-total {
  font-size: var(--ld-fs-caption);
  font-weight: 700;
  line-height: 1.3;
  text-align: center;
  color: var(--ld-ink);
}

.focus-donut-sub {
  margin-top: 2px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.focus-legend {
  flex: 1;
  min-width: 0;
}

.legend-row {
  display: flex;
  align-items: center;
  padding: 3px 0;
}

.legend-dot {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  margin-right: 7px;
  border-radius: 50%;
}

.legend-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-note);
  color: var(--ld-text);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.legend-value {
  flex-shrink: 0;
  margin-left: 8px;
  font-size: var(--ld-fs-micro);
  font-variant-numeric: tabular-nums;
  color: var(--ld-muted);
}

.focus-hours {
  margin-top: 18px;
}

.focus-hours-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.focus-hours-title {
  font-size: var(--ld-fs-caption);
  color: var(--ld-ink);
}

.focus-hours-peak {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.hour-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 150px;
  margin-top: 8px;
  padding-bottom: 2px;
  border-bottom: 1px solid var(--ld-line);
}

.hour-bar-track {
  display: flex;
  flex: 1;
  align-items: flex-end;
  height: 100%;
}

.hour-bar {
  width: 100%;
  min-height: 0;
  background-color: var(--ld-accent-strong);
  border-top: 1px solid var(--ld-accent-deep);
  border-radius: 1px 1px 0 0;
  opacity: 0.85;
}

.hour-bar.is-peak {
  background-color: var(--ld-accent);
  border-top-color: var(--ld-accent-deep);
  opacity: 1;
}

.hour-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
}

.hour-axis-label {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.focus-skeleton .sk-line {
  height: 10px;
  background-color: var(--ld-track);
  border-radius: var(--ld-radius);
}

.focus-skeleton .sk-line.is-value {
  width: 54px;
  height: 18px;
}

.focus-skeleton .sk-line.is-label {
  width: 32px;
  height: 10px;
}
</style>
