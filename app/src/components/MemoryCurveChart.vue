<script setup lang="ts">
import { getCurrentInstance, nextTick, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { MemoryCurve } from '@/domain/memoryCurve';
import { useThemeStore } from '@/stores/theme';
import type { ThemeId } from '@/stores/theme';

const props = defineProps<{
  curve: MemoryCurve;
}>();

const themeStore = useThemeStore();
const instance = getCurrentInstance();
const { t } = useI18n();

const CANVAS_ID = 'memoryCurve';

interface CurveColors {
  personal: string;
  ebbinghaus: string;
  grid: string;
  axis: string;
  accent: string;
}

const COLORS: Record<ThemeId, CurveColors> = {
  paper: {
    personal: '#c97a3d',
    ebbinghaus: '#4f8a76',
    grid: '#e3dccd',
    axis: '#8a8175',
    accent: '#5f7355',
  },
  adaptly: {
    personal: '#e08a2e',
    ebbinghaus: '#21a98c',
    grid: '#e9e7f5',
    axis: '#7e82ab',
    accent: '#4357f8',
  },
};

const info = uni.getWindowInfo ? uni.getWindowInfo() : { windowWidth: 375 };
const width = Math.max(260, Math.min(info.windowWidth || 375, 560) - 32);
const height = 250;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function dayLabel(day: number): string {
  if (day === 0) return t('domain.studyToday');
  if (day === 1) return t('domain.studyTomorrow');
  if (day === 2) return t('domain.studyDayAfter');
  return t('domain.studyInDays', { count: day });
}

function draw(): void {
  const points = props.curve.points;
  if (points.length === 0) return;

  const colors = COLORS[themeStore.theme] ?? COLORS.paper;
  const ctx = uni.createCanvasContext(CANVAS_ID, instance?.proxy);

  const left = 34;
  const right = 18;
  const top = 10;
  const bottom = 30;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const step = plotWidth / Math.max(1, points.length - 1);

  const xAt = (index: number): number => left + step * index;
  const yAt = (value: number): number =>
    top + (1 - clamp01(value)) * plotHeight;

  // 交替的浅色日期竖带
  ctx.setFillStyle('rgba(0, 0, 0, 0.025)');
  for (let index = 0; index < points.length - 1; index += 2) {
    ctx.fillRect(xAt(index), top, step, plotHeight);
  }

  // 横向网格与纵轴百分比
  ctx.setTextAlign('right');
  ctx.setFontSize(9);
  for (let value = 0; value <= 100; value += 10) {
    const y = yAt(value / 100);
    ctx.setStrokeStyle(colors.grid);
    ctx.setLineWidth(0.5);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + plotWidth, y);
    ctx.stroke();

    ctx.setFillStyle(colors.axis);
    ctx.fillText(`${value}%`, left - 6, y + 3);
  }

  // 横轴日期，今天用主色强调
  ctx.setTextAlign('center');
  ctx.setFontSize(10);
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (!point) continue;
    ctx.setFillStyle(index === 0 ? colors.accent : colors.axis);
    ctx.fillText(dayLabel(point.day), xAt(index), height - 8);
  }

  const drawLine = (values: number[], color: string): void => {
    ctx.setStrokeStyle(color);
    ctx.setLineWidth(2.2);
    ctx.setLineJoin('round');
    ctx.setLineCap('round');
    ctx.beginPath();
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index] ?? 0;
      if (index === 0) ctx.moveTo(xAt(index), yAt(value));
      else ctx.lineTo(xAt(index), yAt(value));
    }
    ctx.stroke();

    ctx.setFillStyle(color);
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index] ?? 0;
      ctx.beginPath();
      ctx.arc(xAt(index), yAt(value), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  drawLine(
    points.map((point) => point.ebbinghaus),
    colors.ebbinghaus,
  );
  drawLine(
    points.map((point) => point.personal),
    colors.personal,
  );

  ctx.draw();
}

onMounted(() => {
  void nextTick(() => draw());
});

watch(
  () => [props.curve, themeStore.theme],
  () => {
    void nextTick(() => draw());
  },
  { deep: true },
);

const colors = (): CurveColors => COLORS[themeStore.theme] ?? COLORS.paper;
</script>

<template>
  <view class="memory-curve">
    <canvas
      :id="CANVAS_ID"
      :canvas-id="CANVAS_ID"
      class="curve-canvas"
      :style="{ width: `${width}px`, height: `${height}px` }"
    />

    <view class="curve-legend">
      <view class="curve-legend-row">
        <view
          class="curve-legend-mark"
          :style="{ backgroundColor: colors().personal }"
        >
          <view
            class="curve-legend-dot"
            :style="{ backgroundColor: colors().personal }"
          />
        </view>
        <text class="curve-legend-text">{{ t('components.memoryMine') }}</text>
      </view>
      <view class="curve-legend-row">
        <view
          class="curve-legend-mark"
          :style="{ backgroundColor: colors().ebbinghaus }"
        >
          <view
            class="curve-legend-dot"
            :style="{ backgroundColor: colors().ebbinghaus }"
          />
        </view>
        <text class="curve-legend-text">{{
          t('components.memoryEbbinghaus')
        }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.memory-curve {
  margin-top: 10px;
}

.curve-canvas {
  display: block;
}

.curve-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 6px;
}

.curve-legend-row {
  display: flex;
  align-items: center;
}

.curve-legend-mark {
  position: relative;
  width: 18px;
  height: 2px;
  margin-right: 7px;
  border-radius: 1px;
}

.curve-legend-dot {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

.curve-legend-text {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}
</style>
