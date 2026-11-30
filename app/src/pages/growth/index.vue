<script setup lang="ts">
import { computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import { useGrowthStore } from '@/stores/growth';
import type { DailyStat } from '@/domain/types';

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

const masteryMax = computed(() =>
  Math.max(1, ...(data.value?.mastery ?? [0])),
);

const isNewUser = computed(
  () =>
    (data.value?.level.totalValidXP ?? 0) === 0 &&
    (data.value?.activeDays ?? 0) === 0,
);

function trendHeight(day: DailyStat): number {
  return Math.max(0, Math.round((Math.max(0, day.xpGained) / trendMax.value) * 56));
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
  void growth.load();
});
</script>

<template>
  <view class="ld-page growth-page">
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
        <PixelButton
          variant="ghost"
          block
          @click="goQuest"
        >
          去讨伐
        </PixelButton>
      </view>

      <view class="section">
        <view class="section-head">
          <text class="section-title">经验来源</text>
          <text class="section-hint">有效行动</text>
        </view>
        <view
          v-for="row in sourceRows"
          :key="row.key"
          class="source-row"
        >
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
          <view
            v-for="day in last7"
            :key="day.localDate"
            class="trend-item"
          >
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
          <text class="mastery-label">Lv.{{ level }}</text>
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
  </view>
</template>

<style scoped>
.growth-page {
  padding-bottom: 80px;
}

.hud {
  margin-top: 16px;
  padding: 14px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.hud-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 8px;
}

.hud-level {
  font-size: 24px;
  font-weight: 700;
  color: #3b3a36;
}

.hud-xp {
  font-size: 12px;
  color: #6f6a60;
}

.hud-meta {
  display: flex;
  justify-content: space-between;
  margin-top: 8px;
}

.hud-meta-text {
  font-size: 11px;
  color: #6f6a60;
}

.stat-grid {
  display: flex;
  margin-top: 14px;
}

.stat {
  flex: 1;
  margin-right: 8px;
  padding: 10px 0;
  text-align: center;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.stat:last-child {
  margin-right: 0;
}

.stat-num {
  display: block;
  font-size: 22px;
  font-weight: 700;
  color: #3b3a36;
}

.stat-label {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: #6f6a60;
}

.panel {
  margin-top: 16px;
  padding: 16px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.panel-title {
  display: block;
  font-size: 15px;
  font-weight: 700;
  color: #3b3a36;
}

.panel-text {
  display: block;
  margin: 8px 0 14px;
  font-size: 12px;
  line-height: 1.6;
  color: #6f6a60;
}

.section {
  margin-top: 22px;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: 6px;
  border-bottom: 2px solid #3b3a36;
}

.section-title {
  font-size: 15px;
  font-weight: 700;
  color: #3b3a36;
}

.section-hint {
  font-size: 10px;
  color: #8a8175;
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
  font-size: 12px;
  color: #3b3a36;
}

.source-xp {
  font-size: 11px;
  color: #6f6a60;
}

.bar {
  height: 10px;
  background-color: #e3dccd;
  border: 1px solid #d8cfc0;
}

.bar-fill {
  height: 100%;
}

.is-task {
  background-color: #6b7f63;
}

.is-review {
  background-color: #6b8a8a;
}

.is-other {
  background-color: #a65d4e;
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
  background-color: #e3dccd;
  border: 1px solid #d8cfc0;
}

.heat-cell.is-active {
  background-color: #9aae8f;
  border-color: #6b7f63;
}

.heat-cell.is-strong {
  background-color: #5f7355;
  border-color: #4f6149;
}

.heat-caption {
  display: block;
  margin-top: 4px;
  font-size: 10px;
  color: #8a8175;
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
  background-color: #d8cfc0;
}

.trend-bar.is-active {
  background-color: #6b7f63;
}

.trend-label {
  margin-top: 4px;
  font-size: 9px;
  color: #8a8175;
}

.mastery-row {
  display: flex;
  align-items: center;
  margin-top: 8px;
}

.mastery-label {
  width: 38px;
  font-size: 11px;
  color: #6f6a60;
}

.mastery-track {
  flex: 1;
  height: 10px;
  background-color: #e3dccd;
  border: 1px solid #d8cfc0;
}

.mastery-fill {
  height: 100%;
  background-color: #6b8a8a;
}

.mastery-count {
  width: 32px;
  text-align: right;
  font-size: 11px;
  color: #3b3a36;
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: #8a8175;
}

.error-box {
  margin-top: 16px;
  padding: 12px;
  background-color: #f3e3dc;
  border: 2px solid #b96a5b;
}

.error-text {
  display: block;
  margin-bottom: 10px;
  font-size: 12px;
  line-height: 1.5;
  color: #7a3f34;
}
</style>
