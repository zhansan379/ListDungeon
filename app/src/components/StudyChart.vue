<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  buildStudyChart,
  formatStudyDate,
  type StudyDayPoint,
} from '@/domain/studyChart';

const props = defineProps<{
  days: StudyDayPoint[];
  today: string;
}>();

const chart = computed(() =>
  buildStudyChart(props.days, { today: props.today }),
);
const { t } = useI18n();
const picked = ref<string | null>(null);

const pickedBar = computed(
  () => chart.value.bars.find((bar) => bar.localDate === picked.value) ?? null,
);

const detailText = computed(() => {
  const bar = pickedBar.value;
  if (!bar) return '';
  const parts = [
    formatStudyDate(bar.localDate),
    t('components.studyChartTipNew', { count: bar.newCount }),
    t('components.studyChartTipReview', { count: bar.reviewCount }),
  ];
  if (bar.forecastCount > 0) {
    parts.push(
      t('components.studyChartTipForecast', { count: bar.forecastCount }),
    );
  }
  return parts.join(' · ');
});

function pick(localDate: string): void {
  picked.value = picked.value === localDate ? null : localDate;
}
</script>

<template>
  <view class="study-chart">
    <view class="study-legend">
      <view class="study-legend-item">
        <view class="study-dot is-new" />
        <text class="study-legend-text">{{
          t('components.studyChartNew')
        }}</text>
      </view>
      <view class="study-legend-item">
        <view class="study-dot is-review" />
        <text class="study-legend-text">{{
          t('components.studyChartReview')
        }}</text>
      </view>
      <view class="study-legend-item">
        <view class="study-dot is-forecast" />
        <text class="study-legend-text">{{
          t('components.studyChartForecast')
        }}</text>
      </view>
    </view>

    <view class="study-plot">
      <view class="study-axis-y">
        <text class="study-axis-y-label">{{ chart.maxTotal }}</text>
        <text
          v-if="chart.midTotal !== chart.maxTotal"
          class="study-axis-y-label"
          >{{ chart.midTotal }}</text
        >
        <text class="study-axis-y-label">0</text>
      </view>

      <view class="study-area">
        <view class="study-grid">
          <view class="study-grid-line" />
          <view
            v-if="chart.midTotal !== chart.maxTotal"
            class="study-grid-line"
          />
          <view class="study-grid-line is-base" />
        </view>

        <view class="study-bars">
          <view
            v-for="bar in chart.bars"
            :key="bar.localDate"
            class="study-bar-cell"
            :class="{ 'is-picked': picked === bar.localDate }"
            @click="pick(bar.localDate)"
          >
            <view class="study-bar" :style="{ height: `${bar.height}%` }">
              <view
                v-if="bar.forecastCount > 0"
                class="study-seg is-forecast"
                :style="{ height: `${bar.forecastShare}%` }"
              />
              <view
                v-if="bar.newCount > 0"
                class="study-seg is-new"
                :style="{ height: `${bar.newShare}%` }"
              />
              <view
                v-if="bar.reviewCount > 0"
                class="study-seg is-review"
                :style="{ height: `${bar.reviewShare}%` }"
              />
            </view>
          </view>
        </view>
      </view>
    </view>

    <view class="study-axis-x">
      <text
        v-for="(tick, index) in chart.ticks"
        :key="`${tick.label}-${index}`"
        class="study-axis-x-label"
        :class="{ 'is-today': tick.today }"
        >{{ tick.label }}</text
      >
    </view>

    <text v-if="detailText" class="study-detail">{{ detailText }}</text>
  </view>
</template>

<style scoped>
.study-chart {
  margin-top: 12px;
}

.study-legend {
  display: flex;
  gap: 14px;
  margin-bottom: 8px;
}

.study-legend-item {
  display: flex;
  align-items: center;
}

.study-dot {
  width: 8px;
  height: 8px;
  margin-right: 5px;
  border-radius: 2px;
}

.study-dot.is-new {
  background-color: var(--ld-accent);
}

.study-dot.is-review {
  background-color: var(--ld-accent-2);
}

.study-dot.is-forecast {
  background-color: var(--ld-muted);
  opacity: 0.4;
}

.study-legend-text {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.study-plot {
  display: flex;
}

.study-axis-y {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  flex: 0 0 auto;
  width: 20px;
  height: 156px;
  padding-right: 6px;
}

.study-axis-y-label {
  font-size: var(--ld-fs-micro);
  line-height: 1;
  text-align: right;
  color: var(--ld-muted);
  font-variant-numeric: tabular-nums;
}

.study-area {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 156px;
}

.study-grid {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  pointer-events: none;
}

.study-grid-line {
  height: 1px;
  background-color: var(--ld-line);
  opacity: 0.7;
}

.study-grid-line.is-base {
  opacity: 1;
}

.study-bars {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 100%;
}

.study-bar-cell {
  display: flex;
  flex: 1;
  align-items: flex-end;
  justify-content: center;
  height: 100%;
  border-radius: 2px 2px 0 0;
}

.study-bar-cell.is-picked {
  background-color: var(--ld-accent-soft);
}

.study-bar {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 22px;
  overflow: hidden;
  border-radius: 2px 2px 0 0;
}

.study-seg {
  width: 100%;
}

.study-seg.is-new {
  background-color: var(--ld-accent);
}

.study-seg.is-review {
  background-color: var(--ld-accent-2);
}

.study-seg.is-forecast {
  background-color: var(--ld-muted);
  opacity: 0.4;
}

.study-axis-x {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  padding-left: 26px;
}

.study-axis-x-label {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
  font-variant-numeric: tabular-nums;
}

.study-axis-x-label.is-today {
  font-weight: 700;
  color: var(--ld-accent);
}

.study-detail {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-micro);
  text-align: right;
  color: var(--ld-text-soft);
  font-variant-numeric: tabular-nums;
}
</style>
