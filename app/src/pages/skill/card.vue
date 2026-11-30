<script setup lang="ts">
import { ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import {
  deleteCard,
  moveCardToChapter,
  toggleCardFavorite,
  updateCard,
} from '@/data/commands/skillCommands';
import { getCardDetail, type CardDetail } from '@/data/services/skillService';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { formatDueLabel, formatRating } from '@/utils/cardFormat';
import { messageOf } from '@/utils/error';

const cardId = ref('');
const detail = ref<CardDetail | null>(null);
const loading = ref(false);
const busy = ref(false);
const error = ref('');
const now = ref(Date.now());

const showEdit = ref(false);
const front = ref('');
const back = ref('');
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
  front.value = detail.value.card.front;
  back.value = detail.value.card.back;
  showEdit.value = true;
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

async function toggleFavorite(): Promise<void> {  if (!detail.value || busy.value) return;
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

async function saveEdit(): Promise<void> {  if (!detail.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    await updateCard(db, makeCommandContext(), {
      cardId: detail.value.card.id,
      front: front.value,
      back: back.value,
    });
    showEdit.value = false;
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
  <view class="ld-page card-page">
    <view class="top-line">
      <text class="back" @click="goBack">← 返回</text>
      <text class="ld-eyebrow">
        {{ detail ? `Lv.${detail.state.skill_level}` : '卡片' }}
      </text>
    </view>

    <text class="ld-title">卡片</text>
    <text class="ld-sub">先回忆，再看答案。编辑内容不会改变已有经验。</text>

    <view v-if="loading && !detail" class="empty">正在加载卡片…</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="load()">重试</PixelButton>
    </view>

    <template v-else-if="detail">
      <view class="card-panel">
        <text class="card-label">题面</text>
        <text class="card-front">{{ detail.card.front }}</text>

        <view class="answer">
          <text class="card-label">答案</text>
          <text class="card-back">{{ detail.card.back }}</text>
        </view>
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
          下次复习：{{ formatDueLabel(detail.state, now) }}
        </text>
        <text class="meta-line-text">
          所属分支：{{ detail.chapter?.name ?? '未分组' }}
        </text>
      </view>

      <view class="actions">
        <PixelButton variant="ghost" block :disabled="busy" @click="toggleFavorite">
          {{ detail.card.is_favorite ? '取消收藏' : '收藏卡片' }}
        </PixelButton>
        <PixelButton variant="ghost" block :disabled="busy" @click="openMove">
          移动分支
        </PixelButton>
        <PixelButton block @click="openEdit">编辑卡片</PixelButton>
        <PixelButton variant="danger" block :disabled="busy" @click="removeCard">
          删除卡片
        </PixelButton>
      </view>
    </template>

    <PixelModal :visible="showMove" title="移动到分支" @close="showMove = false">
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
        <PixelButton variant="ghost" @click="showMove = false">取消</PixelButton>
        <PixelButton :disabled="busy" @click="saveMove">保存</PixelButton>
      </view>
    </PixelModal>

    <PixelModal :visible="showEdit" title="编辑卡片" @close="showEdit = false">
      <textarea
        v-model="front"
        class="edit-textarea"
        placeholder="题面"
        :maxlength="200"
      />
      <textarea
        v-model="back"
        class="edit-textarea"
        placeholder="答案"
        :maxlength="500"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showEdit = false">取消</PixelButton>
        <PixelButton
          :disabled="!front.trim() || !back.trim() || busy"
          @click="saveEdit"
        >
          保存修改
        </PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.card-page {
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

.card-panel {
  margin-top: 18px;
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

.meta-grid {
  display: flex;
  margin-top: 14px;
}

.meta-item {
  flex: 1;
  margin-right: 8px;
  padding: 10px 0;
  text-align: center;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.meta-item:last-child {
  margin-right: 0;
}

.meta-num {
  display: block;
  font-size: 18px;
  font-weight: 700;
  color: #3b3a36;
}

.meta-label {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: #6f6a60;
}

.meta-line {
  margin-top: 10px;
}

.meta-line-text {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: #6f6a60;
}

.chapter-chips {
  display: flex;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.chapter-chip {
  padding: 5px 9px;
  margin: 0 6px 6px 0;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.chapter-chip.is-active {
  background-color: #e6eadf;
  box-shadow: inset 0 0 0 2px #6b7f63;
}

.chapter-chip-label {
  font-size: 11px;
  color: #3b3a36;
}

.actions {
  margin-top: 18px;
}

.actions > * {
  margin-bottom: 10px;
}

.edit-textarea {
  width: 100%;
  height: 84px;
  margin-bottom: 10px;
  padding: 10px 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 13px;
  line-height: 1.5;
  color: #3b3a36;
}

.edit-textarea :deep(textarea) {
  width: 100%;
  height: 100%;
  font-size: 13px;
  line-height: 1.5;
  color: #3b3a36;
  background-color: transparent;
}

.modal-actions {
  display: flex;
}

.modal-actions > * {
  flex: 1;
}

.modal-actions > *:first-child {
  margin-right: 8px;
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
