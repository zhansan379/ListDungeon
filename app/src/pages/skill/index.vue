<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { useSkillStore } from '@/stores/skill';

const skill = useSkillStore();
const { decks, loading, error } = storeToRefs(skill);

const showAdd = ref(false);
const name = ref('');

function openAdd(): void {
  name.value = '';
  showAdd.value = true;
}

async function submitDeck(): Promise<void> {
  const ok = await skill.addDeck(name.value);
  if (ok) {
    showAdd.value = false;
    name.value = '';
  }
}

function openDeck(deckId: string): void {
  uni.navigateTo({ url: `/pages/skill/deck?id=${deckId}` });
}

function startToday(): void {
  uni.navigateTo({ url: '/pages/review/index' });
}

function openFavorites(): void {
  uni.navigateTo({ url: '/pages/skill/favorites' });
}

onShow(() => {
  void skill.loadDecks();
});
</script>

<template>
  <view class="ld-page skill-page">
    <text class="ld-eyebrow">SKILLS / {{ decks.length }} 个技能系</text>
    <text class="ld-title">技能</text>
    <text class="ld-sub">把知识拆成卡片，按到期时间训练。</text>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="skill.loadDecks()">重试</PixelButton>
    </view>

    <view v-if="loading && decks.length === 0" class="empty">
      正在加载技能库…
    </view>

    <view v-else class="deck-list">
      <view
        v-for="item in decks"
        :key="item.deck.id"
        class="deck-card"
        @click="openDeck(item.deck.id)"
      >
        <view class="deck-main">
          <text class="deck-name">{{ item.deck.name }}</text>
          <text class="deck-meta">
            {{ item.cardCount }} 张 · 新 {{ item.newCount }} · 到期 {{ item.dueCount }}
          </text>
        </view>
        <text class="deck-arrow">›</text>
      </view>

      <view v-if="decks.length === 0" class="empty-small">
        还没有技能系，先建一个。
      </view>
    </view>

    <view v-if="decks.length > 0" class="today-action" @click="startToday">
      <text class="today-text">开始今日训练</text>
      <text class="today-hint">到期优先 · 新卡按每日上限补充</text>
    </view>

    <view class="favorite-entry" @click="openFavorites">
      <view class="favorite-copy">
        <text class="favorite-title">收藏夹</text>
        <text class="favorite-hint">跨技能系查看重点卡片</text>
      </view>
      <text class="favorite-arrow">›</text>
    </view>

    <text class="ld-footer">闪卡即技能</text>

    <view class="bottom-bar">
      <PixelButton block @click="openAdd">＋ 新增技能系</PixelButton>
    </view>

    <PixelModal :visible="showAdd" title="新增技能系" @close="showAdd = false">
      <input
        v-model="name"
        class="pixel-input"
        placeholder="例如：英语词汇"
        :maxlength="30"
        confirm-type="done"
        @confirm="submitDeck"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showAdd = false">取消</PixelButton>
        <PixelButton :disabled="!name.trim()" @click="submitDeck">创建</PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.skill-page {
  padding-bottom: 120px;
}

.deck-list {
  margin-top: 18px;
}

.deck-card {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
  padding: 14px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.deck-main {
  flex: 1;
}

.deck-name {
  display: block;
  font-size: 16px;
  font-weight: 700;
  color: #3b3a36;
}

.deck-meta {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: #6f6a60;
}

.deck-arrow {
  margin-left: 10px;
  font-size: 22px;
  line-height: 1;
  color: #8a8175;
}

.today-action {
  margin-top: 16px;
  padding: 14px;
  background-color: #e6eadf;
  border: 2px solid #3b3a36;
}

.today-text {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: #3b3a36;
}

.today-hint {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: #6f6a60;
}

.favorite-entry {
  display: flex;
  align-items: center;
  margin-top: 10px;
  padding: 14px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.favorite-copy {
  flex: 1;
}

.favorite-title {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: #3b3a36;
}

.favorite-hint {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: #6f6a60;
}

.favorite-arrow {
  margin-left: 10px;
  font-size: 22px;
  line-height: 1;
  color: #8a8175;
}

.empty,
.empty-small {
  padding: 18px 0;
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

.bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 0px);
  z-index: 20;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  background-color: #f5f0e6;
  border-top: 2px solid #3b3a36;
}

.pixel-input {
  height: 44px;
  padding: 0 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 14px;
  color: #3b3a36;
}

.pixel-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 14px;
  color: #3b3a36;
  background-color: transparent;
}

.modal-actions {
  display: flex;
  margin-top: 16px;
}

.modal-actions > * {
  flex: 1;
}

.modal-actions > *:first-child {
  margin-right: 8px;
}
</style>
