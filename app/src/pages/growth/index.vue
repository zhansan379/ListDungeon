<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import ActivityCalendar from '@/components/ActivityCalendar.vue';
import MemoryCurveChart from '@/components/MemoryCurveChart.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import StudyChart from '@/components/StudyChart.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useGrowthStore } from '@/stores/growth';
import { useFocusStatsStore } from '@/stores/focusStats';
import { useTabNavStore } from '@/stores/tabNav';
import {
  formatFocusDuration,
  formatHourRange,
  type FocusPeriod,
} from '@/domain/focus';
import { buildMemoryCurve } from '@/domain/memoryCurve';

const theme = usePageTheme();
const tabNav = useTabNavStore();
const growth = useGrowthStore();
const focusStats = useFocusStatsStore();
const { data, loading, error } = storeToRefs(growth);
const {
  data: focusData,
  period: focusPeriod,
  customFrom,
  customTo,
  loading: focusLoading,
  error: focusError,
} = storeToRefs(focusStats);

const SOURCE_TABS = [
  { key: 'study', label: '闪卡学习' },
  { key: 'focus', label: '专注时长' },
] as const;

type SourceTab = (typeof SOURCE_TABS)[number]['key'];

const activeSource = ref<SourceTab>('study');

const FOCUS_PERIODS: Array<{ key: FocusPeriod; label: string }> = [
  { key: 'day', label: '今天' },
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
  { key: 'custom', label: '自定义' },
];

const FOCUS_COLORS = [
  'var(--ld-accent)',
  'var(--ld-accent-2)',
  'var(--ld-warn)',
  'var(--ld-q3)',
  'var(--ld-q4)',
  'var(--ld-danger)',
  'var(--ld-muted)',
];

const HOUR_LABELS = ['0 时', '6 时', '12 时', '18 时', '23 时'];

function percent(value: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (value / total) * 100));
}

const sourceRows = computed(() => {
  const source = data.value?.source;
  if (!source) return [];
  const total =
    Math.abs(source.task) +
    Math.abs(source.review) +
    Math.abs(source.focus) +
    Math.abs(source.other);

  const rows = [
    {
      key: 'task',
      label: '任务经验',
      xp: source.task,
      percent: percent(source.task, total),
      className: 'is-task',
    },
    {
      key: 'review',
      label: '复习经验',
      xp: source.review,
      percent: percent(source.review, total),
      className: 'is-review',
    },
  ];

  if (source.focus !== 0) {
    rows.push({
      key: 'focus',
      label: '专注经验',
      xp: source.focus,
      percent: percent(source.focus, total),
      className: 'is-focus',
    });
  }

  if (source.other !== 0) {
    rows.push({
      key: 'other',
      label: '其他调整',
      xp: source.other,
      percent: percent(source.other, total),
      className: 'is-other',
    });
  }

  return rows;
});

const focusTotalText = computed(() =>
  formatFocusDuration(focusData.value?.stats.totalMs ?? 0),
);

const focusOvertimeText = computed(() =>
  formatFocusDuration(focusData.value?.stats.overtimeMs ?? 0),
);

const focusBreakText = computed(() =>
  formatFocusDuration(focusData.value?.breakMs ?? 0),
);

const hasFocusOvertime = computed(
  () => (focusData.value?.stats.overtimeMs ?? 0) > 0,
);

const hasFocusBreak = computed(() => (focusData.value?.breakMs ?? 0) > 0);

const focusRangeLabel = computed(() => {
  const range = focusData.value?.range;
  if (!range) return '';
  if (range.period === 'day') return '今天';
  if (range.period === 'week') return '本周';
  if (range.period === 'month') return '本月';
  return `${range.fromDate.slice(5)} – ${range.toDate.slice(5)}`;
});

const memoryCurve = computed(() =>
  buildMemoryCurve(data.value?.memoryStabilities ?? []),
);

const activeSourceHint = computed(() =>
  activeSource.value === 'study'
    ? '近 30 天 · 预测 7 天'
    : focusRangeLabel.value,
);

const focusSlices = computed(() => {
  const stats = focusData.value?.stats;
  if (!stats || stats.totalMs <= 0) return [];
  return stats.slices.map((slice, index) => ({
    key: slice.key,
    label: slice.label,
    ms: slice.ms,
    overtimeMs: slice.overtimeMs,
    count: slice.count,
    color: FOCUS_COLORS[index % FOCUS_COLORS.length] ?? FOCUS_COLORS[0],
    percent: (slice.ms / stats.totalMs) * 100,
    durationText: formatFocusDuration(slice.ms),
  }));
});

const donutStyle = computed(() => {
  if (focusSlices.value.length === 0) {
    return { background: 'var(--ld-track)' };
  }
  let cursor = 0;
  const stops = focusSlices.value.map((slice) => {
    const start = cursor;
    cursor += slice.percent;
    return `${slice.color} ${start.toFixed(2)}% ${cursor.toFixed(2)}%`;
  });
  return { background: `conic-gradient(from -90deg, ${stops.join(', ')})` };
});

const maxHourMs = computed(() => {
  const byHour = focusData.value?.stats.byHour ?? [];
  return Math.max(1, ...byHour);
});

const hourBars = computed(() => {
  const stats = focusData.value?.stats;
  if (!stats) return [];
  return stats.byHour.map((ms, hour) => ({
    hour,
    ms,
    height: ms > 0 ? Math.max(4, (ms / maxHourMs.value) * 100) : 0,
    peak: stats.peakHour === hour && stats.peakMs > 0,
  }));
});

const focusPeakText = computed(() => {
  const stats = focusData.value?.stats;
  if (!stats || stats.peakHour === null || stats.peakMs <= 0) return '';
  return `最常专注 ${formatHourRange(stats.peakHour)}`;
});

function chooseFocusPeriod(period: FocusPeriod): void {
  void focusStats.setPeriod(period);
}

function changeCustomFrom(event: { detail: { value: string } }): void {
  void focusStats.setCustomRange(event.detail.value, customTo.value);
}

function changeCustomTo(event: { detail: { value: string } }): void {
  void focusStats.setCustomRange(customFrom.value, event.detail.value);
}

const hasStudy = computed(() =>
  (data.value?.study ?? []).some(
    (day) => day.newCount + day.reviewCount + day.forecastCount > 0,
  ),
);

const isNewUser = computed(
  () =>
    (data.value?.level.totalValidXP ?? 0) === 0 &&
    (data.value?.activeDays ?? 0) === 0,
);

function goQuest(): void {
  uni.switchTab({ url: '/pages/quest/index' });
}

onShow(() => {
  const switched = tabNav.show('growth');
  void growth.load({ skipIfFresh: switched });
  void focusStats.load();
});
</script>

<template>
  <view class="ld-page growth-page has-tabbar" :class="theme.themeClass">
    <text class="ld-eyebrow">GROWTH</text>
    <text class="ld-title">成长</text>

    <view v-if="loading && !data" class="empty">正在读取成长记录…</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="growth.load()">重试</PixelButton>
    </view>

    <template v-else-if="data">
      <view class="hud">
        <view class="hud-line">
          <text class="hud-level">Lv.{{ data.level.level }}</text>
          <text class="hud-xp">
            {{
              data.level.isMax
                ? 'MAX'
                : `${data.level.currentLevelXP} / ${data.level.needXP} XP`
            }}
          </text>
        </view>
        <PixelProgress
          :value="data.level.currentLevelXP"
          :max="data.level.needXP"
        />
        <view class="hud-meta">
          <text class="hud-meta-text">
            累计 {{ data.level.totalValidXP }} XP · 连续 {{ data.streak }} 天
          </text>
          <text class="hud-meta-text">今日 {{ data.today.xpGained }} XP</text>
        </view>
      </view>

      <view v-if="isNewUser" class="panel">
        <text class="panel-title">还没有成长记录</text>
        <text class="panel-text">
          完成第一个任务，或复习第一张技能卡，这里就会开始记录。
        </text>
        <PixelButton variant="ghost" block @click="goQuest">
          去冒险
        </PixelButton>
      </view>

      <view class="section">
        <view class="section-head">
          <text class="section-title">经验来源</text>
          <text class="section-hint">有效行动</text>
        </view>
        <view v-for="row in sourceRows" :key="row.key" class="source-row">
          <view class="source-line">
            <text class="source-label">{{ row.label }}</text>
            <text class="source-xp">{{ row.xp }} XP</text>
          </view>
          <view class="bar">
            <view
              class="bar-fill"
              :class="row.className"
              :style="{ width: `${row.percent}%` }"
            />
          </view>
        </view>
      </view>

      <view class="section">
        <view class="section-head">
          <text class="section-title">活跃日历</text>
          <text class="section-hint">最近 3 个月</text>
        </view>
        <ActivityCalendar :days="data.days" :today="data.today.localDate" />
      </view>

      <view class="section">
        <view class="source-tabs">
          <view
            v-for="tab in SOURCE_TABS"
            :key="tab.key"
            class="source-tab"
            :class="{ 'is-active': activeSource === tab.key }"
            @click="activeSource = tab.key"
          >
            <text class="source-tab-text">{{ tab.label }}</text>
          </view>
          <text class="source-tabs-hint">{{ activeSourceHint }}</text>
        </view>

        <view v-if="activeSource === 'study'" class="source-panel">
          <template v-if="hasStudy || memoryCurve.points.length > 0">
            <view class="chart-block">
              <view class="chart-head">
                <text class="chart-title">学习量</text>
              </view>
              <StudyChart
                v-if="hasStudy"
                :days="data.study"
                :today="data.today.localDate"
              />
              <view v-else class="empty-small">
                还没有闪卡学习记录，去技能页开始第一轮复习。
              </view>
            </view>

            <view class="chart-block">
              <view class="chart-head">
                <text class="chart-title">遗忘曲线</text>
                <text class="chart-hint">
                  {{
                    memoryCurve.sampleCount > 0
                      ? `基于 ${memoryCurve.sampleCount} 张已学卡片`
                      : '暂无已学卡片'
                  }}
                </text>
              </view>
              <MemoryCurveChart
                v-if="memoryCurve.points.length > 0"
                :curve="memoryCurve"
              />
              <view v-else class="empty-small">
                还没有足够的复习记录，学几张卡后就能生成个人遗忘曲线。
              </view>
            </view>
          </template>
          <view v-else class="empty-small">
            还没有闪卡学习记录，去技能页开始第一轮复习。
          </view>
        </view>

        <view v-else class="source-panel">
          <view class="focus-periods">
            <text
              v-for="item in FOCUS_PERIODS"
              :key="item.key"
              class="focus-period"
              :class="{ 'is-active': focusPeriod === item.key }"
              @click="chooseFocusPeriod(item.key)"
              >{{ item.label }}</text
            >
          </view>

          <view v-if="focusPeriod === 'custom'" class="focus-custom">
            <picker
              mode="date"
              :value="customFrom"
              :end="customTo"
              @change="changeCustomFrom"
            >
              <view class="focus-date">{{ customFrom }}</view>
            </picker>
            <text class="focus-custom-sep">至</text>
            <picker
              mode="date"
              :value="customTo"
              :start="customFrom"
              @change="changeCustomTo"
            >
              <view class="focus-date">{{ customTo }}</view>
            </picker>
          </view>

          <view v-if="focusError" class="error-box">
            <text class="error-text">{{ focusError }}</text>
          </view>

          <view v-else-if="focusLoading && !focusData" class="empty-small">
            正在统计专注记录…
          </view>

          <view
            v-else-if="!focusData || focusData.stats.totalMs <= 0"
            class="empty-small"
          >
            这个范围还没有专注记录，去任务行尾的 ⋯ 开启一轮。
          </view>

          <template v-else>
            <view class="focus-summary">
              <view class="focus-summary-item">
                <text class="focus-summary-value">{{ focusTotalText }}</text>
                <text class="focus-summary-label">专注</text>
              </view>
              <view v-if="hasFocusOvertime" class="focus-summary-item">
                <text class="focus-summary-value focus-summary-flow"
                  >+{{ focusOvertimeText }}</text
                >
                <text class="focus-summary-label">心流</text>
              </view>
              <view v-if="hasFocusBreak" class="focus-summary-item">
                <text class="focus-summary-value">{{ focusBreakText }}</text>
                <text class="focus-summary-label">休息</text>
              </view>
            </view>

            <view class="chart-block">
              <view class="chart-head">
                <text class="chart-title">专注分布</text>
              </view>
              <view class="focus-chart">
                <view class="focus-donut" :style="donutStyle">
                  <view class="focus-donut-hole">
                    <text class="focus-donut-total">{{ focusTotalText }}</text>
                    <text class="focus-donut-sub"
                      >{{ focusData.stats.sessionCount }} 轮</text
                    >
                  </view>
                </view>

                <view class="focus-legend">
                  <view
                    v-for="slice in focusSlices"
                    :key="slice.key"
                    class="legend-row"
                  >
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
                <text class="focus-hours-title">专注时段</text>
                <text v-if="focusPeakText" class="focus-hours-peak">{{
                  focusPeakText
                }}</text>
              </view>
              <view class="hour-bars">
                <view
                  v-for="bar in hourBars"
                  :key="bar.hour"
                  class="hour-bar-track"
                >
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
        </view>
      </view>

      <text class="ld-footer">做完有经验，记住有成长</text>
    </template>

    <TabBar />
  </view>
</template>

<style scoped>
.growth-page {
  padding-bottom: 80px;
}

.hud-level {
  font-size: var(--ld-fs-number);
  font-weight: 700;
  color: var(--ld-ink);
}

.hud-meta {
  display: flex;
  justify-content: space-between;
  margin-top: 8px;
}

.hud-meta-text {
  font-size: var(--ld-fs-note);
  color: var(--ld-text-soft);
}

.panel {
  margin-top: 16px;
  padding: 16px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.panel-title {
  display: block;
  font-size: var(--ld-fs-section);
  font-weight: 700;
  color: var(--ld-ink);
}

.panel-text {
  display: block;
  margin: 8px 0 14px;
  font-size: var(--ld-fs-caption);
  line-height: 1.6;
  color: var(--ld-text-soft);
}

.section {
  margin-top: 22px;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: 6px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.section-hint {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.source-tabs {
  display: flex;
  align-items: baseline;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.source-tab {
  flex: 0 0 auto;
  padding: 6px 0;
  margin-right: 20px;
  border-bottom: 2px solid transparent;
}

.source-tab-text {
  font-size: var(--ld-fs-section);
  color: var(--ld-muted);
}

.source-tab.is-active {
  border-bottom-color: var(--ld-accent);
}

.source-tab.is-active .source-tab-text {
  font-weight: 700;
  color: var(--ld-ink);
}

.source-tabs-hint {
  flex: 1;
  min-width: 0;
  padding-bottom: 6px;
  overflow: hidden;
  font-size: var(--ld-fs-micro);
  text-align: right;
  color: var(--ld-muted);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.source-panel {
  padding-top: 2px;
}

.chart-block {
  margin-top: 18px;
}

.chart-block:first-child {
  margin-top: 16px;
}

.chart-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.chart-title {
  font-size: var(--ld-fs-body-sm);
  font-weight: 700;
  color: var(--ld-ink);
}

.chart-hint {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.source-row {
  margin-top: 10px;
}

.source-line {
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
}

.source-label {
  font-size: var(--ld-fs-caption);
  color: var(--ld-ink);
}

.source-xp {
  font-size: var(--ld-fs-note);
  color: var(--ld-text-soft);
}

.bar {
  height: 10px;
  background-color: var(--ld-track);
  border: 1px solid var(--ld-line);
}

.bar-fill {
  height: 100%;
}

.is-task {
  background-color: var(--ld-accent);
}

.is-review {
  background-color: var(--ld-accent-2);
}

.is-other {
  background-color: var(--ld-danger-text);
}

.is-focus {
  background-color: var(--ld-warn);
}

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
</style>
