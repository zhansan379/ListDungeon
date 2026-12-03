<script setup lang="ts">
import { computed } from 'vue';

type ChartVariant = 'bars' | 'line' | 'donut' | 'hours' | 'calendar';

const props = withDefaults(
  defineProps<{
    variant: ChartVariant;
    mode?: 'empty' | 'loading';
    message?: string;
  }>(),
  { mode: 'empty', message: '' },
);

const BAR_HEIGHTS = [34, 58, 43, 76, 52, 88, 63, 45, 70, 56, 38, 64, 48, 72];

const HOUR_HEIGHTS = [
  10, 8, 6, 5, 4, 7, 12, 20, 32, 46, 58, 72, 64, 50, 40, 31, 24, 19, 15, 12, 10,
  8, 6, 4,
];

const LINE_DOTS = [
  { x: '0%', y: '62%' },
  { x: '14%', y: '48%' },
  { x: '28%', y: '56%' },
  { x: '42%', y: '34%' },
  { x: '56%', y: '42%' },
  { x: '70%', y: '20%' },
  { x: '84%', y: '28%' },
  { x: '100%', y: '12%' },
];

const CALENDAR_WEEKS = 13;
const CALENDAR_DAYS = 7;

const bars = computed(() =>
  props.variant === 'hours' ? HOUR_HEIGHTS : BAR_HEIGHTS,
);
</script>

<template>
  <view class="chart-placeholder" :class="[`is-${variant}`, `is-${mode}`]">
    <view class="ph-canvas">
      <view v-if="variant === 'bars' || variant === 'hours'" class="ph-bars">
        <view v-for="(height, index) in bars" :key="index" class="ph-bar-track">
          <view class="ph-bar" :style="{ height: `${height}%` }" />
        </view>
      </view>

      <view v-else-if="variant === 'line'" class="ph-line">
        <view class="ph-grid">
          <view v-for="line in 4" :key="line" class="ph-grid-line" />
        </view>
        <view class="ph-line-area" />
        <view
          v-for="(dot, index) in LINE_DOTS"
          :key="index"
          class="ph-line-dot"
          :style="{ left: dot.x, top: dot.y }"
        />
      </view>

      <view v-else-if="variant === 'donut'" class="ph-donut-row">
        <view class="ph-donut" />
        <view class="ph-legend">
          <view v-for="row in 3" :key="row" class="ph-legend-row">
            <view class="ph-legend-dot" />
            <view class="ph-legend-line" :class="`is-row-${row}`" />
            <view class="ph-legend-value" />
          </view>
        </view>
      </view>

      <view v-else-if="variant === 'calendar'" class="ph-calendar">
        <view v-for="week in CALENDAR_WEEKS" :key="week" class="ph-cal-week">
          <view v-for="day in CALENDAR_DAYS" :key="day" class="ph-cal-cell" />
        </view>
      </view>
    </view>

    <text v-if="message" class="ph-message">{{ message }}</text>
  </view>
</template>

<style scoped>
.chart-placeholder {
  margin-top: 10px;
  padding: 14px 12px;
  background-color: var(--ld-bg-alt);
  border: 1px dashed var(--ld-line);
  border-radius: var(--ld-radius);
}

.chart-placeholder.is-loading {
  background-color: var(--ld-panel);
  border-style: solid;
}

.ph-canvas {
  position: relative;
}

.is-bars .ph-canvas,
.is-hours .ph-canvas {
  height: 156px;
}

.is-line .ph-canvas {
  height: 170px;
}

.is-donut .ph-canvas {
  display: flex;
  align-items: center;
  min-height: 132px;
}

.is-calendar .ph-canvas {
  display: flex;
  justify-content: center;
  padding: 4px 0;
}

.ph-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 100%;
  border-bottom: 1px solid var(--ld-line);
}

.ph-bar-track {
  display: flex;
  flex: 1;
  align-items: flex-end;
  justify-content: center;
  height: 100%;
}

.ph-bar {
  width: 100%;
  max-width: 22px;
  background-color: var(--ld-track);
  border-radius: 2px 2px 0 0;
}

.is-empty .ph-bar {
  background-color: var(--ld-line);
  opacity: 0.55;
}

.is-loading .ph-bar {
  opacity: 0.9;
}

.ph-line {
  position: relative;
  height: 100%;
}

.ph-grid {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.ph-grid-line {
  height: 1px;
  background-color: var(--ld-line);
  opacity: 0.65;
}

.ph-line-area {
  position: absolute;
  inset: 0;
  background-color: var(--ld-track);
  opacity: 0.52;
  clip-path: polygon(
    0 62%,
    14% 48%,
    28% 56%,
    42% 34%,
    56% 42%,
    70% 20%,
    84% 28%,
    100% 12%,
    100% 100%,
    0 100%
  );
}

.is-empty .ph-line-area {
  background-color: var(--ld-line);
  opacity: 0.4;
}

.ph-line-dot {
  position: absolute;
  width: 5px;
  height: 5px;
  margin: -2.5px 0 0 -2.5px;
  background-color: var(--ld-line);
  border-radius: 50%;
}

.is-loading .ph-line-dot {
  background-color: var(--ld-track);
}

.is-empty .ph-line-dot {
  opacity: 0.6;
}

.ph-donut-row {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
}

.ph-donut {
  flex-shrink: 0;
  width: 132px;
  height: 132px;
  border: 20px solid var(--ld-track);
  border-radius: 50%;
}

.is-empty .ph-donut {
  border-color: var(--ld-line);
  opacity: 0.55;
}

.ph-legend {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.ph-legend-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.ph-legend-dot {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  background-color: var(--ld-track);
  border-radius: 50%;
}

.ph-legend-line {
  height: 8px;
  background-color: var(--ld-track);
  border-radius: 2px;
}

.ph-legend-line.is-row-1 {
  width: 70%;
}

.ph-legend-line.is-row-2 {
  width: 52%;
}

.ph-legend-line.is-row-3 {
  width: 62%;
}

.ph-legend-value {
  flex-shrink: 0;
  width: 28px;
  height: 8px;
  margin-left: auto;
  background-color: var(--ld-track);
  border-radius: 2px;
}

.is-empty .ph-legend-dot,
.is-empty .ph-legend-line,
.is-empty .ph-legend-value {
  background-color: var(--ld-line);
  opacity: 0.55;
}

.ph-calendar {
  display: flex;
  gap: 4px;
}

.ph-cal-week {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ph-cal-cell {
  width: 14px;
  height: 14px;
  background-color: var(--ld-track);
  border-radius: var(--ld-cal-radius);
}

.ph-message {
  display: block;
  margin-top: 10px;
  font-size: var(--ld-fs-caption);
  line-height: 1.6;
  text-align: center;
  color: var(--ld-muted);
}
</style>
