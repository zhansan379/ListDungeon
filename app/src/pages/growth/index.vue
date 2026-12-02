<script setup lang="ts">
import { computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import ActivityCalendar from '@/components/ActivityCalendar.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useGrowthStore } from '@/stores/growth';
import { useTabNavStore } from '@/stores/tabNav';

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
</style>
