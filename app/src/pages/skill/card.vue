<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  deleteCard,
  moveCardToChapter,
  setCardStudyPool,
  toggleCardFavorite,
} from '@/data/commands/skillCommands';
import { getCardDetail, type CardDetail } from '@/data/services/skillService';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { formatDueLabel, formatRating } from '@/utils/cardFormat';
import { messageOf } from '@/utils/error';

const cardId = ref('');
const theme = usePageTheme();
const detail = ref<CardDetail | null>(null);
const cardStatus = computed(() => {
  if (!detail.value) return '卡片';
  if (detail.value.state.in_study_pool === 0) return '未加入学习';
  return detail.value.state.review_count === 0
    ? '未学习'
    : `已复习 ${detail.value.state.review_count} 次`;
});
const loading = ref(false);
const busy = ref(false);
const error = ref('');
const now = ref(Date.now());
const showMove = ref(false);
const moveChapterId = ref<string | null>(null);

async function load(): Promise<void> {
  if (!cardId.value) return;
  loading.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    const result = await getCardDetail(db, cardId.value);
    if (!result) throw new Error('CARD_NOT_FOUND');
    detail.value = result;
    now.value = Date.now();
  } catch (errorValue) {
    error.value = messageOf(errorValue);
    detail.value = null;
  } finally {
    loading.value = false;
  }
}

function openEdit(): void {
  if (!detail.value) return;
  uni.navigateTo({
    url: `/pages/skill/card-edit?id=${detail.value.card.id}`,
  });
}

function openMove(): void {
  if (!detail.value) return;
  moveChapterId.value = detail.value.chapter?.id ?? null;
  showMove.value = true;
}

async function saveMove(): Promise<void> {
  if (!detail.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    await moveCardToChapter(db, makeCommandContext(), {
      cardId: detail.value.card.id,
      chapterId: moveChapterId.value,
    });
    showMove.value = false;
    await load();
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    busy.value = false;
  }
}

async function toggleStudyPool(): Promise<void> {
  if (!detail.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    await setCardStudyPool(
      db,
      makeCommandContext(),
      detail.value.card.id,
      detail.value.state.in_study_pool === 0,
    );
    await load();
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    busy.value = false;
  }
}

async function toggleFavorite(): Promise<void> {
  if (!detail.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    await toggleCardFavorite(db, makeCommandContext(), detail.value.card.id);
    await load();
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    busy.value = false;
  }
}

function askDelete(): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '删除卡片',
      content: '卡片会移出技能库，复习历史保留。该操作不影响已有经验。',
      confirmText: '删除',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

async function removeCard(): Promise<void> {
  if (!detail.value || busy.value) return;
  const confirmed = await askDelete();
  if (!confirmed) return;

  busy.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    await deleteCard(db, makeCommandContext(), detail.value.card.id);
    uni.navigateBack({
      fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
    });
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    busy.value = false;
  }
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

onLoad((options) => {
  cardId.value = typeof options?.id === 'string' ? options.id : '';
});

onShow(() => {
  void load();
});
</script>

<template>
  <view class="ld-page card-page" :class="theme.themeClass">
    <view class="top-line">
      <text class="back" @click="goBack">← 返回</text>
      <text class="ld-eyebrow">{{ cardStatus }}</text>
    </view>

    <view v-if="loading && !detail" class="empty">正在加载卡片…</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="load()">重试</PixelButton>
    </view>

    <template v-else-if="detail">
      <view class="card-panel">
        <FlashcardView
          :front="detail.card.front"
          :back="detail.card.back"
          :revealed="true"
        />
      </view>

      <view class="meta-grid">
        <view class="meta-item">
          <text class="meta-num">{{ detail.state.review_count }}</text>
          <text class="meta-label">复习次数</text>
        </view>
        <view class="meta-item">
          <text class="meta-num">
            {{ formatRating(detail.lastReview?.rating ?? null) }}
          </text>
          <text class="meta-label">最近评分</text>
        </view>
      </view>

      <view class="meta-line">
        <text class="meta-line-text">
          下次复习：{{
            detail.state.in_study_pool === 0
              ? '未加入学习'
              : formatDueLabel(detail.state, now)
          }}
        </text>
        <text class="meta-line-text">
          所属分支：{{ detail.chapter?.name ?? '未分组' }}
        </text>
      </view>

      <view class="actions">
        <PixelButton
          variant="ghost"
          block
          :disabled="busy"
          @click="toggleFavorite"
        >
          {{ detail.card.is_favorite ? '取消收藏' : '收藏卡片' }}
        </PixelButton>
        <PixelButton variant="ghost" block :disabled="busy" @click="openMove">
          移动分支
        </PixelButton>
        <PixelButton
          variant="ghost"
          block
          :disabled="busy"
          @click="toggleStudyPool"
        >
          {{ detail.state.in_study_pool === 0 ? '加入学习' : '移出学习' }}
        </PixelButton>
        <PixelButton block @click="openEdit">编辑卡片</PixelButton>
        <PixelButton
          variant="danger"
          block
          :disabled="busy"
          @click="removeCard"
        >
          删除卡片
        </PixelButton>
      </view>
    </template>

    <PixelModal
      :visible="showMove"
      title="移动到分支"
      @close="showMove = false"
    >
      <view class="chapter-chips">
        <view
          class="chapter-chip"
          :class="{ 'is-active': moveChapterId === null }"
          @click="moveChapterId = null"
        >
          <text class="chapter-chip-label">未分组</text>
        </view>
        <view
          v-for="chapter in detail?.chapters ?? []"
          :key="chapter.id"
          class="chapter-chip"
          :class="{ 'is-active': moveChapterId === chapter.id }"
          @click="moveChapterId = chapter.id"
        >
          <text class="chapter-chip-label">{{ chapter.name }}</text>
        </view>
      </view>
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showMove = false"
          >取消</PixelButton
        >
        <PixelButton :disabled="busy" @click="saveMove">保存</PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.card-page {
  padding-bottom: 40px;
}

.card-panel {
  margin-top: 18px;
  padding: 18px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.meta-grid {
  display: flex;
  margin-top: 14px;
}

.meta-item {
  flex: 1;
  margin-right: 8px;
  padding: 10px 0;
  text-align: center;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.meta-item:last-child {
  margin-right: 0;
}

.meta-num {
  display: block;
  font-size: 18px;
  font-weight: 700;
  color: var(--ld-ink);
}

.meta-label {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: var(--ld-text-soft);
}

.meta-line {
  margin-top: 10px;
}

.meta-line-text {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: var(--ld-text-soft);
}

.actions {
  margin-top: 18px;
}

.actions > * {
  margin-bottom: 10px;
}
</style>
