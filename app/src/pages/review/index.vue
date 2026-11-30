<script setup lang="ts">
import { onLoad } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { useReviewStore } from '@/stores/review';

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
  stats,
  toast,
  levelUp,
  progressLabel,
  previews,
} = storeToRefs(review);

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

function goSkillLibrary(): void {
  uni.reLaunch({ url: '/pages/skill/index' });
}

onLoad((options) => {
  const deckId = typeof options?.deckId === 'string' ? options.deckId : undefined;
  const name =
    typeof options?.deckName === 'string'
      ? decodeURIComponent(options.deckName)
      : '';
  void review.start(deckId, name);
});
</script>

<template>
  <view class="ld-page review-page" :class="{ 'has-rating': revealed && current }">
    <view class="top-line">
      <text class="back" @click="goBack">← 返回</text>
      <text class="ld-eyebrow">{{ deckName || '今日训练' }}</text>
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
          {{ current.isNew ? '新卡' : `技能 Lv.${current.state.skill_level}` }}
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
        <text class="levelup-sub">这次复习带来 +{{ levelUp?.xp }} XP</text>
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

.top-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.back {
  font-size: 12px;
  color: #6b7f63;
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: #8a8175;
}

.panel {
  margin-top: 20px;
  padding: 18px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.panel-title {
  display: block;
  font-size: 16px;
  font-weight: 700;
  color: #3b3a36;
}

.panel-text {
  display: block;
  margin: 8px 0 16px;
  font-size: 12px;
  line-height: 1.6;
  color: #6f6a60;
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
  color: #3b3a36;
}

.progress-tag {
  font-size: 11px;
  color: #6b7f63;
}

.card-panel {
  margin-bottom: 14px;
  padding: 18px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.card-label {
  display: block;
  font-size: 10px;
  letter-spacing: 2px;
  color: #8a8175;
}

.card-front {
  display: block;
  margin-top: 10px;
  font-size: 20px;
  line-height: 1.6;
  color: #3b3a36;
}

.answer {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px dashed #d8cfc0;
}

.card-back {
  display: block;
  margin-top: 10px;
  font-size: 15px;
  line-height: 1.7;
  color: #4a463f;
}

.retry-note {
  display: block;
  margin-top: 10px;
  text-align: center;
  font-size: 11px;
  color: #8a8175;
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
  background-color: #f5f0e6;
  border-top: 2px solid #3b3a36;
}

.rating-item {
  flex: 1;
  margin-right: 6px;
  padding: 8px 0;
  text-align: center;
  border: 2px solid #3b3a36;
}

.rating-item:last-child {
  margin-right: 0;
}

.rating-item.is-busy {
  opacity: 0.55;
}

.rating-again {
  background-color: #b96a5b;
}

.rating-hard {
  background-color: #c98f4e;
}

.rating-good {
  background-color: #6b7f63;
}

.rating-label {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: #fbf7ed;
}

.rating-interval {
  display: block;
  margin-top: 3px;
  font-size: 10px;
  color: #fbf7ed;
}

.rating-xp {
  display: block;
  margin-top: 2px;
  font-size: 9px;
  color: #fbf7ed;
}

.summary {
  margin-top: 14px;
}

.summary-title {
  display: block;
  margin-top: 6px;
  font-size: 28px;
  font-weight: 700;
  color: #3b3a36;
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
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.summary-item:last-child {
  margin-right: 0;
}

.summary-num {
  display: block;
  font-size: 22px;
  font-weight: 700;
  color: #3b3a36;
}

.summary-label {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: #6f6a60;
}

.rating-counts {
  display: flex;
  justify-content: space-between;
  margin: 14px 0 18px;
  font-size: 11px;
}

.count-good {
  color: #5d7355;
}

.count-hard {
  color: #a8703a;
}

.count-again {
  color: #a65446;
}

.summary-actions > * {
  margin-bottom: 10px;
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

.levelup {
  padding: 8px 0 18px;
  text-align: center;
}

.levelup-title {
  display: block;
  font-size: 26px;
  font-weight: 700;
  color: #6b7f63;
}

.levelup-sub {
  display: block;
  margin-top: 8px;
  font-size: 13px;
  color: #3b3a36;
}

.levelup-source {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: #6f6a60;
}

.toast {
  position: fixed;
  top: 72px;
  left: 50%;
  z-index: 200;
  padding: 8px 16px;
  background-color: #3b3a36;
  border: 2px solid #fbf7ed;
  transform: translateX(-50%);
}

.toast-text {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 1px;
  color: #fbf7ed;
}
</style>
