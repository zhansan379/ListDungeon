<script setup lang="ts">
import { watch } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { fireLevelUpConfetti } from '@/platform/confetti';
import { useReviewStore } from '@/stores/review';

const theme = usePageTheme();
const review = useReviewStore();
const {
  current,
  revealed,
  loading,
  busy,
  started,
  finished,
  empty,
  error,
  deckName,
  deckLevel,
  stats,
  toast,
  levelUp,
  progressLabel,
  previews,
} = storeToRefs(review);

watch(levelUp, (value) => {
  if (value) fireLevelUpConfetti(theme.theme);
});

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

function goSkillLibrary(): void {
  uni.reLaunch({ url: '/pages/skill/index' });
}

onLoad((options) => {
  const deckId =
    typeof options?.deckId === 'string' ? options.deckId : undefined;
  const name =
    typeof options?.deckName === 'string'
      ? decodeURIComponent(options.deckName)
      : '';
  void review.start(deckId, name);
});
</script>

<template>
  <view
    class="ld-page review-page"
    :class="[theme.themeClass, { 'has-rating': revealed && current }]"
  >
    <view class="top-line">
      <text class="back" @click="goBack">← 返回</text>
      <text class="ld-eyebrow"
        >{{ deckName || '今日训练'
        }}{{ deckLevel ? ` · Lv.${deckLevel.level}` : '' }}</text
      >
    </view>

    <view v-if="loading" class="empty">正在准备复习队列…</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="review.restart()">重试</PixelButton>
    </view>

    <view v-else-if="empty" class="panel">
      <text class="panel-title">今天没有到期卡片</text>
      <text class="panel-text">
        新卡会按每日上限补充；也可以先去技能库添加几张。
      </text>
      <PixelButton block @click="goSkillLibrary">返回技能库</PixelButton>
    </view>

    <view v-else-if="finished" class="summary">
      <text class="ld-eyebrow">本轮完成</text>
      <text class="summary-title">{{ stats.total }} 张</text>

      <view class="summary-grid">
        <view class="summary-item">
          <text class="summary-num">{{ stats.newCount }}</text>
          <text class="summary-label">新学</text>
        </view>
        <view class="summary-item">
          <text class="summary-num">{{ stats.reviewCount }}</text>
          <text class="summary-label">复习</text>
        </view>
        <view class="summary-item">
          <text class="summary-num">{{ stats.xp }}</text>
          <text class="summary-label">XP</text>
        </view>
      </view>

      <view class="rating-counts">
        <text class="count-good">认识 {{ stats.good }}</text>
        <text class="count-hard">模糊 {{ stats.hard }}</text>
        <text class="count-again">忘记 {{ stats.again }}</text>
      </view>

      <view class="summary-actions">
        <PixelButton :disabled="busy" block @click="review.restart()">
          再训练一轮
        </PixelButton>
        <PixelButton variant="ghost" block @click="goSkillLibrary">
          返回技能库
        </PixelButton>
      </view>
    </view>

    <view v-else-if="started && current" class="session">
      <view class="progress-line">
        <text class="progress-text">{{ progressLabel }}</text>
        <text class="progress-tag">
          {{
            current.isNew
              ? '新卡'
              : `第 ${current.state.review_count + 1} 次复习`
          }}
        </text>
      </view>

      <view class="card-panel">
        <text class="card-label">题面</text>
        <text class="card-front">{{ current.card.front }}</text>

        <view v-if="revealed" class="answer">
          <text class="card-label">答案</text>
          <text class="card-back">{{ current.card.back }}</text>
        </view>
      </view>

      <PixelButton v-if="!revealed" block @click="review.reveal()">
        查看答案
      </PixelButton>

      <text v-if="revealed && current.rewarded" class="retry-note">
        本周期已结算，本次只更新记忆状态。
      </text>
    </view>

    <view v-if="revealed && current && !finished" class="rating-bar">
      <view
        v-for="preview in previews"
        :key="preview.rating"
        class="rating-item"
        :class="[`rating-${preview.rating}`, { 'is-busy': busy }]"
        @click="review.rate(preview.rating)"
      >
        <text class="rating-label">{{ preview.label }}</text>
        <text class="rating-interval">{{ preview.intervalText }}</text>
        <text class="rating-xp">{{ preview.xpText }}</text>
      </view>
    </view>

    <PixelModal
      :visible="levelUp !== null"
      title="等级提升"
      @close="review.dismissLevelUp()"
    >
      <view class="levelup">
        <text class="levelup-title">
          Lv.{{ levelUp?.from }} → Lv.{{ levelUp?.to }}
        </text>
        <text v-if="levelUp?.source" class="levelup-source">
          {{ levelUp?.source }}
        </text>
      </view>
      <PixelButton block @click="review.dismissLevelUp()">继续训练</PixelButton>
    </PixelModal>

    <view v-if="toast" class="toast">
      <text class="toast-text">{{ toast.text }}</text>
    </view>
  </view>
</template>

<style scoped>
.review-page {
  padding-bottom: 40px;
}

.review-page.has-rating {
  padding-bottom: 150px;
}

.panel {
  margin-top: 20px;
  padding: 18px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.panel-title {
  display: block;
  font-size: 16px;
  font-weight: 700;
  color: var(--ld-ink);
}

.panel-text {
  display: block;
  margin: 8px 0 16px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ld-text-soft);
}

.progress-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
  margin-bottom: 10px;
}

.progress-text {
  font-size: 13px;
  font-weight: 700;
  color: var(--ld-ink);
}

.progress-tag {
  font-size: 11px;
  color: var(--ld-accent);
}

.card-panel {
  margin-bottom: 14px;
  padding: 18px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.retry-note {
  display: block;
  margin-top: 10px;
  text-align: center;
  font-size: 11px;
  color: var(--ld-muted);
}

.rating-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 0px);
  z-index: 20;
  display: flex;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
  background-color: var(--ld-bg);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
}

.rating-item {
  flex: 1;
  margin-right: 6px;
  padding: 8px 0;
  text-align: center;
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.rating-item:last-child {
  margin-right: 0;
}

.rating-item.is-busy {
  opacity: 0.55;
}

.rating-again {
  background-color: var(--ld-danger);
}

.rating-hard {
  background-color: var(--ld-warn);
}

.rating-good {
  background-color: var(--ld-accent);
}

.rating-label {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-on-accent);
}

.rating-interval {
  display: block;
  margin-top: 3px;
  font-size: 10px;
  color: var(--ld-on-accent);
}

.rating-xp {
  display: block;
  margin-top: 2px;
  font-size: 9px;
  color: var(--ld-on-accent);
}

/* 评分按钮底色各不同，文字色跟随各自底色 */
.rating-again .rating-label,
.rating-again .rating-interval,
.rating-again .rating-xp {
  color: var(--ld-on-danger);
}

.rating-hard .rating-label,
.rating-hard .rating-interval,
.rating-hard .rating-xp {
  color: var(--ld-on-warn);
}

.summary {
  margin-top: 14px;
}

.summary-title {
  display: block;
  margin-top: 6px;
  font-size: 28px;
  font-weight: 700;
  color: var(--ld-ink);
}

.summary-grid {
  display: flex;
  margin-top: 16px;
}

.summary-item {
  flex: 1;
  margin-right: 8px;
  padding: 12px 0;
  text-align: center;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.summary-item:last-child {
  margin-right: 0;
}

.summary-num {
  display: block;
  font-size: 22px;
  font-weight: 700;
  color: var(--ld-ink);
}

.summary-label {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: var(--ld-text-soft);
}

.rating-counts {
  display: flex;
  justify-content: space-between;
  margin: 14px 0 18px;
  font-size: 11px;
}

.count-good {
  color: var(--ld-success);
}

.count-hard {
  color: var(--ld-warn-deep);
}

.count-again {
  color: var(--ld-danger-strong);
}

.summary-actions > * {
  margin-bottom: 10px;
}
</style>
