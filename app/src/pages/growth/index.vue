<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import ActivityCalendar from '@/components/ActivityCalendar.vue';
import ChartPlaceholder from '@/components/ChartPlaceholder.vue';
import FocusStatsPanel from '@/components/FocusStatsPanel.vue';
import MemoryCurveChart from '@/components/MemoryCurveChart.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import StudyChart from '@/components/StudyChart.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useGrowthStore } from '@/stores/growth';
import { useFocusStatsStore } from '@/stores/focusStats';
import { useTabNavStore } from '@/stores/tabNav';
import { useUiModeStore } from '@/stores/uiMode';
import { buildMemoryCurve } from '@/domain/memoryCurve';

const theme = usePageTheme();
const tabNav = useTabNavStore();
const growth = useGrowthStore();
const focusStats = useFocusStatsStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { data, loading, error } = storeToRefs(growth);
const { data: focusData } = storeToRefs(focusStats);

const sourceTabs = computed<Array<{ key: 'study' | 'focus'; label: string }>>(
  () => [
    { key: 'study', label: ui.labels.studyTab },
    { key: 'focus', label: t('growth.focusTab') },
  ],
);

type SourceTab = 'study' | 'focus';

const activeSource = ref<SourceTab>('study');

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
      label: t('growth.sourceTask'),
      xp: source.task,
      percent: percent(source.task, total),
      className: 'is-task',
    },
    {
      key: 'review',
      label: t('growth.sourceReview'),
      xp: source.review,
      percent: percent(source.review, total),
      className: 'is-review',
    },
  ];

  if (source.focus !== 0) {
    rows.push({
      key: 'focus',
      label: t('growth.sourceFocus'),
      xp: source.focus,
      percent: percent(source.focus, total),
      className: 'is-focus',
    });
  }

  if (source.other !== 0) {
    rows.push({
      key: 'other',
      label: t('growth.sourceOther'),
      xp: source.other,
      percent: percent(source.other, total),
      className: 'is-other',
    });
  }

  return rows;
});

const focusRangeLabel = computed(() => {
  const range = focusData.value?.range;
  if (!range) return '';
  if (range.period === 'day') return t('growth.today');
  if (range.period === 'week') return t('growth.week');
  if (range.period === 'month') return t('growth.month');
  return `${range.fromDate.slice(5)} – ${range.toDate.slice(5)}`;
});

const memoryCurve = computed(() =>
  buildMemoryCurve(data.value?.memoryStabilities ?? []),
);

const activeSourceHint = computed(() =>
  activeSource.value === 'study' ? t('growth.last30') : focusRangeLabel.value,
);

const hasStudy = computed(() =>
  (data.value?.study ?? []).some(
    (day) => day.newCount + day.reviewCount + day.forecastCount > 0,
  ),
);

const isNewUser = computed(
  () =>
    (data.value?.activeDays ?? 0) === 0 &&
    (data.value?.today.taskCount ?? 0) === 0 &&
    (data.value?.today.reviewCount ?? 0) === 0,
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
    <text class="ld-title">{{ t('growth.title') }}</text>

    <view v-if="loading && !data" class="growth-skeleton">
      <view v-if="ui.showXp" class="hud skeleton-hud">
        <view class="sk-line is-title" />
        <view class="sk-track">
          <view class="sk-fill" />
        </view>
        <view class="sk-row">
          <view class="sk-line is-note" />
          <view class="sk-line is-note" />
        </view>
      </view>

      <view v-else class="hud hud-plain skeleton-hud">
        <view class="sk-row">
          <view class="sk-line is-note" />
          <view class="sk-line is-note" />
        </view>
      </view>

      <view class="section">
        <view class="section-head">
          <text class="section-title">{{ t('growth.activeCalendar') }}</text>
          <text class="section-hint">{{ t('growth.last12Months') }}</text>
        </view>
        <ChartPlaceholder variant="calendar" mode="loading" />
      </view>

      <view class="section">
        <view class="source-tabs">
          <view v-for="tab in sourceTabs" :key="tab.key" class="source-tab">
            <text class="source-tab-text">{{ tab.label }}</text>
          </view>
        </view>

        <view class="chart-block">
          <view class="chart-head">
            <text class="chart-title">{{ t('growth.studyVolume') }}</text>
          </view>
          <ChartPlaceholder variant="bars" mode="loading" />
        </view>

        <view class="chart-block">
          <view class="chart-head">
            <text class="chart-title">{{ t('growth.forgettingCurve') }}</text>
          </view>
          <ChartPlaceholder variant="line" mode="loading" />
        </view>
      </view>
    </view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="growth.load()">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <template v-else-if="data">
      <view v-if="ui.showXp" class="hud">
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
            {{
              t('growth.totalXp', {
                xp: data.level.totalValidXP,
                days: data.streak,
              })
            }}
          </text>
          <text class="hud-meta-text">{{
            t('growth.todayXp', { xp: data.today.xpGained })
          }}</text>
        </view>
      </view>

      <view v-else class="hud hud-plain">
        <view class="hud-meta">
          <text class="hud-meta-text">{{
            t('growth.streak', { days: data.streak })
          }}</text>
          <text class="hud-meta-text">{{
            t('growth.todayDone', { count: data.today.taskCount })
          }}</text>
        </view>
      </view>

      <view v-if="isNewUser" class="panel">
        <text class="panel-title">{{ t('growth.noRecords') }}</text>
        <text class="panel-text">{{ ui.labels.firstRecord }}</text>
        <PixelButton variant="ghost" block @click="goQuest">
          {{ ui.labels.growthCta }}
        </PixelButton>
      </view>

      <view v-if="ui.showXp" class="section">
        <view class="section-head">
          <text class="section-title">{{ t('growth.xpSource') }}</text>
          <text class="section-hint">{{ t('growth.validActions') }}</text>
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
          <text class="section-title">{{ t('growth.activeCalendar') }}</text>
          <text class="section-hint">{{ t('growth.last12Months') }}</text>
        </view>
        <ActivityCalendar
          :days="data.days"
          :today="data.today.localDate"
          :months="12"
        />
      </view>

      <view class="section">
        <view class="source-tabs">
          <view
            v-for="tab in sourceTabs"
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
          <view class="chart-block">
            <view class="chart-head">
              <text class="chart-title">{{ t('growth.studyVolume') }}</text>
            </view>
            <StudyChart
              v-if="hasStudy"
              :days="data.study"
              :today="data.today.localDate"
            />
            <ChartPlaceholder
              v-else
              variant="bars"
              :message="ui.labels.emptyStudyRecords"
            />
          </view>

          <view class="chart-block">
            <view class="chart-head">
              <text class="chart-title">{{ t('growth.forgettingCurve') }}</text>
              <text class="chart-hint">
                {{
                  memoryCurve.sampleCount > 0
                    ? t('growth.basedOn', {
                        count: memoryCurve.sampleCount,
                      })
                    : t('growth.noLearnedCards')
                }}
              </text>
            </view>
            <MemoryCurveChart
              v-if="memoryCurve.points.length > 0"
              :curve="memoryCurve"
            />
            <ChartPlaceholder
              v-else
              variant="line"
              :message="t('growth.curveEmpty')"
            />
          </view>
        </view>

        <FocusStatsPanel v-else />
      </view>

      <text class="ld-footer">{{ ui.labels.growthFooter }}</text>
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

.hud-plain .hud-meta {
  margin-top: 0;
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

.skeleton-hud {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sk-line {
  height: 12px;
  background-color: var(--ld-track);
  border-radius: var(--ld-radius);
}

.sk-line.is-title {
  width: 42%;
  height: 20px;
}

.sk-line.is-note {
  width: 30%;
  height: 10px;
}

.sk-track {
  height: 12px;
  overflow: hidden;
  background-color: var(--ld-track);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.sk-fill {
  width: 42%;
  height: 100%;
  background-color: var(--ld-line);
}

.sk-row {
  display: flex;
  justify-content: space-between;
}
</style>
