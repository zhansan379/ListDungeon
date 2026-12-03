<script setup lang="ts">
import { computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import DragScrollLock from '@/components/DragScrollLock.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import type { FavoriteCard } from '@/data/services/favoriteService';
import { useFavoriteStore } from '@/stores/favorite';
import { useUiModeStore } from '@/stores/uiMode';
import { plainFlashcardText } from '@/utils/flashcardMarkdown';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const favorite = useFavoriteStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { items, loading, busy, error } = storeToRefs(favorite);

const {
  order: dragOrder,
  draggingId,
  armed,
  rowStyle,
  suppressClick,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onMouseDown,
} = useDragReorder({
  rowSelector: '.favorite-row',
  ids: () => items.value.map((item) => item.card.id),
  commit: (orderedIds) => favorite.reorder(orderedIds),
});

const displayItems = computed(() => {
  const order = dragOrder.value;
  if (!order) return items.value;
  const byId = new Map(items.value.map((item) => [item.card.id, item]));
  return order
    .map((id) => byId.get(id))
    .filter((item): item is FavoriteCard => Boolean(item));
});

function openCard(cardId: string): void {
  uni.navigateTo({ url: `/pages/skill/preview?cardId=${cardId}` });
}

function onRowClick(cardId: string): void {
  if (suppressClick()) return;
  openCard(cardId);
}

function goBack(): void {
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

onShow(() => {
  void favorite.load();
});
</script>

<template>
  <view
    class="ld-page favorite-page"
    :class="[theme.themeClass, { 'drag-active': draggingId }]"
  >
    <DragScrollLock :active="armed" />
    <view class="top-line">
      <view class="back" @click="goBack">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ ui.labels.deckLibrary }}</text>
      </view>
      <text class="ld-eyebrow">{{
        t('skill.favorites.count', { count: items.length })
      }}</text>
    </view>

    <text class="ld-title">{{ t('skill.favorites.title') }}</text>
    <text class="ld-sub">{{ ui.labels.favoritesSub }}</text>

    <view v-if="loading && items.length === 0" class="empty">
      {{ t('skill.favorites.loading') }}
    </view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="favorite.load()">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-else class="favorite-list">
      <view
        v-for="item in displayItems"
        :key="item.card.id"
        class="favorite-row"
        :class="{ 'is-dragging': draggingId === item.card.id }"
        :style="rowStyle(item.card.id)"
        @click="onRowClick(item.card.id)"
        @touchstart="onTouchStart(item.card.id, $event)"
        @touchmove="onTouchMove($event)"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @mousedown="onMouseDown(item.card.id, $event)"
      >
        <view class="favorite-main">
          <text class="favorite-deck">
            {{ item.deckName
            }}<text v-if="item.chapterName"> / {{ item.chapterName }}</text>
          </text>
          <text class="favorite-front">{{
            plainFlashcardText(item.card.front)
          }}</text>
          <text class="favorite-back">{{
            plainFlashcardText(item.card.back)
          }}</text>
        </view>
        <view class="favorite-side">
          <view
            class="favorite-star"
            :class="{ 'is-busy': busy }"
            @click.stop="favorite.remove(item.card.id)"
          >
            <text class="favorite-star-text">★</text>
            <PixelIcon
              class="favorite-star-pixel"
              name="star"
              :size="16"
              tone="warn"
            />
          </view>
          <text class="favorite-level">{{
            item.state.review_count === 0
              ? t('skill.favorites.unlearned')
              : t('common.reviewCount', { count: item.state.review_count })
          }}</text>
        </view>
      </view>

      <view v-if="items.length === 0" class="empty">
        {{ t('skill.favorites.empty') }}
        <text class="empty-action" @click="goBack">{{
          ui.labels.goDeckLibrary
        }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped>
.back {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.favorite-page {
  padding-bottom: 40px;
}

.favorite-list {
  margin-top: 18px;
}

.favorite-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 0;
  border-bottom: 1px dashed var(--ld-line);
}

.favorite-row.is-dragging {
  position: relative;
  z-index: 20;
  padding-right: 6px;
  padding-left: 6px;
  background-color: var(--ld-panel);
  border-bottom-color: transparent;
  border-radius: var(--ld-radius);
  box-shadow: var(--ld-drag-shadow);
}

.favorite-main {
  flex: 1;
  min-width: 0;
}

.favorite-deck {
  display: block;
  font-size: var(--ld-fs-micro);
  color: var(--ld-accent-2);
}

.favorite-front {
  display: block;
  margin-top: 4px;
  font-size: var(--ld-fs-section);
  line-height: 1.5;
  color: var(--ld-ink);
}

.favorite-back {
  display: block;
  margin-top: 3px;
  font-size: var(--ld-fs-caption);
  line-height: 1.5;
  color: var(--ld-muted);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.favorite-side {
  flex-shrink: 0;
  margin-left: 10px;
  text-align: right;
}

.favorite-star {
  display: block;
  line-height: 1;
  color: var(--ld-warn);
}

.favorite-star-text {
  font-size: var(--ld-fs-icon-sm);
  line-height: 1;
}

.favorite-star-pixel {
  display: none;
}

.theme-paper .favorite-star {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
}

.theme-paper .favorite-star-text {
  display: none;
}

.theme-paper .favorite-star-pixel {
  display: block;
}

.favorite-star.is-busy {
  opacity: 0.5;
}

.favorite-level {
  display: block;
  margin-top: 4px;
  font-size: var(--ld-fs-note);
  color: var(--ld-accent);
}

.empty-action {
  display: block;
  margin-top: 8px;
  color: var(--ld-accent);
}
</style>
