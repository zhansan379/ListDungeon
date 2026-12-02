<script setup lang="ts">
import { computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useGrowthStore } from '@/stores/growth';
import { useTabNavStore } from '@/stores/tabNav';
import type { DailyStat } from '@/domain/types';

const theme = usePageTheme();
const tabNav = useTabNavStore();
const growth = useGrowthStore();
const { data, loading, error } = storeToRefs(growth);

function percent(value: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (value / total) * 100));
}

const sourceRows = computed(() => {
  const source = data.value?.source;
  if (!source) return [];
  const total =
    Math.abs(source.task) + Math.abs(source.review) + Math.abs(source.other);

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

const last7 = computed(() => data.value?.days.slice(-7) ?? []);

const trendMax = computed(() =>
  Math.max(1, ...last7.value.map((day) => Math.max(0, day.xpGained))),
);

const masteryMax = computed(() => Math.max(1, ...(data.value?.mastery ?? [0])));

const masteryLabels = ['新卡', '≤3 天', '≤7 天', '≤14 天', '≤30 天', '30 天+'];

const isNewUser = computed(
  () =>
    (data.value?.level.totalValidXP ?? 0) === 0 &&
    (data.value?.activeDays ?? 0) === 0,
);

function trendHeight(day: DailyStat): number {
  return Math.max(
    0,
    Math.round((Math.max(0, day.xpGained) / trendMax.value) * 56),
  );
}

function masteryPercent(count: number): number {
  return Math.round((count / masteryMax.value) * 100);
}

function heatClass(day: DailyStat): Record<string, boolean> {
  return {
    'is-active': day.active,
    'is-strong': day.xpGained >= 40,
  };
}

function goQuest(): void {
  uni.switchTab({ url: '/pages/quest/index' });
}

onShow(() => {
  const switched = tabNav.show('growth');
  void growth.load({ skipIfFresh: switched });
});
</script>

<template>
  <view class="ld-page growth-page has-tabbar" :class="theme.themeClass">
    <text class="ld-eyebrow">GROWTH / 最近 30 天</text>
    <text class="ld-title">成长</text>
    <text class="ld-sub">等级是积累刻度，不提供数值加成。</text>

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

      <view class="stat-grid">
        <view class="stat">
          <text class="stat-num">{{ data.activeDays }}</text>
          <text class="stat-label">活跃天数</text>
        </view>
        <view class="stat">
          <text class="stat-num">{{ data.totalUpgrades }}</text>
          <text class="stat-label">升级次数</text>
        </view>
        <view class="stat">
          <text class="stat-num">{{ data.dueToday }}</text>
          <text class="stat-label">今日到期</text>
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
          <text class="section-title">最近 30 天</text>
          <text class="section-hint">深色 = 40+ XP</text>
        </view>
        <view class="heatmap">
          <view
            v-for="day in data.days"
            :key="day.localDate"
            class="heat-cell"
            :class="heatClass(day)"
          />
        </view>
        <text class="heat-caption">
          今日到期 {{ data.dueToday }} 张 · 未来 7 天 {{ data.dueNext7 }} 张
        </text>
      </view>

      <view class="section">
        <view class="section-head">
          <text class="section-title">最近 7 天 XP</text>
          <text class="section-hint">每日净得</text>
        </view>
        <view class="trend">
          <view v-for="day in last7" :key="day.localDate" class="trend-item">
            <view class="trend-track">
              <view
                class="trend-bar"
                :class="{ 'is-active': day.xpGained > 0 }"
                :style="{ height: `${trendHeight(day)}px` }"
              />
            </view>
            <text class="trend-label">{{ day.localDate.slice(5) }}</text>
          </view>
        </view>
      </view>

      <view class="section">
        <view class="section-head">
          <text class="section-title">技能掌握</text>
          <text class="section-hint">卡片数</text>
        </view>
        <view
          v-for="(count, level) in data.mastery"
          :key="level"
          class="mastery-row"
        >
          <text class="mastery-label">{{ masteryLabels[level] }}</text>
          <view class="mastery-track">
            <view
              class="mastery-fill"
              :style="{ width: `${masteryPercent(count)}%` }"
            />
          </view>
          <text class="mastery-count">{{ count }}</text>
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

.stat-grid {
  display: flex;
  margin-top: 14px;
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

.heatmap {
  display: flex;
  flex-wrap: wrap;
  margin-top: 10px;
}

.heat-cell {
  width: 15%;
  height: 24px;
  margin: 0 0.8% 5px;
  background-color: var(--ld-track);
  border: 1px solid var(--ld-line);
}

.heat-cell.is-active {
  background-color: var(--ld-accent-strong);
  border-color: var(--ld-accent);
}

.heat-cell.is-strong {
  background-color: var(--ld-accent-dark);
  border-color: var(--ld-accent-deep);
}

.heat-caption {
  display: block;
  margin-top: 4px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.trend {
  display: flex;
  align-items: flex-end;
  margin-top: 10px;
}

.trend-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.trend-track {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 100%;
  height: 60px;
}

.trend-bar {
  width: 58%;
  background-color: var(--ld-line);
}

.trend-bar.is-active {
  background-color: var(--ld-accent);
}

.trend-label {
  margin-top: 4px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.mastery-row {
  display: flex;
  align-items: center;
  margin-top: 8px;
}

.mastery-label {
  width: 46px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-text-soft);
}

.mastery-track {
  flex: 1;
  height: 10px;
  background-color: var(--ld-track);
  border: 1px solid var(--ld-line);
}

.mastery-fill {
  height: 100%;
  background-color: var(--ld-accent-2);
}

.mastery-count {
  width: 32px;
  text-align: right;
  font-size: var(--ld-fs-note);
  color: var(--ld-ink);
}
</style>
