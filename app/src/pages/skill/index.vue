<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useSkillStore } from '@/stores/skill';
import { useTabNavStore } from '@/stores/tabNav';

const theme = usePageTheme();
const tabNav = useTabNavStore();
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
  tabNav.show('skill');
  void skill.loadDecks();
});
</script>

<template>
  <view class="ld-page skill-page has-tabbar" :class="theme.themeClass">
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
          <view class="deck-title-line">
            <text class="deck-name">{{ item.deck.name }}</text>
            <text class="deck-level">Lv.{{ item.deckLevel.level }}</text>
          </view>
          <text class="deck-meta">
            {{ item.cardCount }} 张 · 新 {{ item.newCount }} · 到期
            {{ item.dueCount }}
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
        <PixelButton :disabled="!name.trim()" @click="submitDeck"
          >创建</PixelButton
        >
      </view>
    </PixelModal>

    <TabBar />
  </view>
</template>

<style scoped>
.skill-page {
  padding-bottom: 190px;
}

.deck-list {
  margin-top: 18px;
}

.deck-card {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
  padding: 14px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.deck-main {
  flex: 1;
}

.deck-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
}

.deck-level {
  flex-shrink: 0;
  padding: 1px 5px;
  font-size: 9px;
  font-weight: 700;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.deck-name {
  display: block;
  font-size: 16px;
  font-weight: 700;
  color: var(--ld-ink);
}

.deck-meta {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--ld-text-soft);
}

.deck-arrow {
  margin-left: 10px;
  font-size: 22px;
  line-height: 1;
  color: var(--ld-muted);
}

.today-action {
  margin-top: 16px;
  padding: 14px;
  background-color: var(--ld-accent-soft);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.today-text {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-ink);
}

.today-hint {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--ld-text-soft);
}

.favorite-entry {
  display: flex;
  align-items: center;
  margin-top: 10px;
  padding: 14px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.favorite-copy {
  flex: 1;
}

.favorite-title {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-ink);
}

.favorite-hint {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--ld-text-soft);
}

.favorite-arrow {
  margin-left: 10px;
  font-size: 22px;
  line-height: 1;
  color: var(--ld-muted);
}

.empty,
.empty-small {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}

.pixel-input {
  height: 44px;
  padding: 0 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 14px;
  color: var(--ld-ink);
}

.pixel-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 14px;
  color: var(--ld-ink);
  background-color: transparent;
}

.modal-actions {
  display: flex;
  margin-top: 16px;
}
</style>
