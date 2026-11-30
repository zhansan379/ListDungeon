<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import { useFavoriteStore } from '@/stores/favorite';

const favorite = useFavoriteStore();
const { items, loading, busy, error } = storeToRefs(favorite);

function openCard(cardId: string): void {
  uni.navigateTo({ url: `/pages/skill/card?id=${cardId}` });
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

onShow(() => {
  void favorite.load();
});
</script>

<template>
  <view class="ld-page favorite-page">
    <view class="top-line">
      <text class="back" @click="goBack">← 技能库</text>
      <text class="ld-eyebrow">{{ items.length }} 张收藏</text>
    </view>

    <text class="ld-title">收藏夹</text>
    <text class="ld-sub">从不同技能系里挑出来的重点卡片。</text>

    <view v-if="loading && items.length === 0" class="empty">
      正在加载收藏…
    </view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="favorite.load()">重试</PixelButton>
    </view>

    <view v-else class="favorite-list">
      <view
        v-for="item in items"
        :key="item.card.id"
        class="favorite-row"
        @click="openCard(item.card.id)"
      >
        <view class="favorite-main">
          <text class="favorite-deck">
            {{ item.deckName
            }}<text v-if="item.chapterName"> / {{ item.chapterName }}</text>
          </text>
          <text class="favorite-front">{{ item.card.front }}</text>
          <text class="favorite-back">{{ item.card.back }}</text>
        </view>
        <view class="favorite-side">
          <text
            class="favorite-star"
            :class="{ 'is-busy': busy }"
            @click.stop="favorite.remove(item.card.id)"
          >
            ★
          </text>
          <text class="favorite-level">Lv.{{ item.state.skill_level }}</text>
        </view>
      </view>

      <view v-if="items.length === 0" class="empty">
        还没有收藏卡片。
        <text class="empty-action" @click="goBack">去技能库挑几张</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.favorite-page {
  padding-bottom: 40px;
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

.favorite-list {
  margin-top: 18px;
}

.favorite-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 0;
  border-bottom: 1px dashed #d8cfc0;
}

.favorite-main {
  flex: 1;
  min-width: 0;
}

.favorite-deck {
  display: block;
  font-size: 10px;
  color: #6b8a8a;
}

.favorite-front {
  display: block;
  margin-top: 4px;
  font-size: 15px;
  line-height: 1.5;
  color: #3b3a36;
}

.favorite-back {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.5;
  color: #8a8175;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.favorite-side {
  flex-shrink: 0;
  margin-left: 10px;
  text-align: right;
}

.favorite-star {
  display: block;
  font-size: 18px;
  line-height: 1;
  color: #c98f4e;
}

.favorite-star.is-busy {
  opacity: 0.5;
}

.favorite-level {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: #6b7f63;
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: #8a8175;
}

.empty-action {
  display: block;
  margin-top: 8px;
  color: #6b7f63;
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
