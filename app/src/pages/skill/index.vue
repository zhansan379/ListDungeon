<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import TabBar from '@/components/TabBar.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import type { DeckSummary } from '@/data/services/skillService';
import { useSettingsStore } from '@/stores/settings';
import { useSkillStore } from '@/stores/skill';
import { useTabNavStore } from '@/stores/tabNav';

const theme = usePageTheme();
const tabNav = useTabNavStore();
const skill = useSkillStore();
const settings = useSettingsStore();
const { decks, loading, error, busy } = storeToRefs(skill);
const { settings: appSettings } = storeToRefs(settings);

const query = ref('');
const sortMode = ref(false);
const showAdd = ref(false);
const name = ref('');
const showRename = ref(false);
const renameId = ref('');
const renameName = ref('');

const filteredDecks = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  if (!keyword) return decks.value;
  return decks.value.filter((item) =>
    item.deck.name.toLowerCase().includes(keyword),
  );
});

const dueTotal = computed(() =>
  decks.value.reduce((sum, item) => sum + item.dueCount, 0),
);
const roundLimit = computed(() => appSettings.value.reviewRoundLimit);

function masteryPercent(item: DeckSummary): number {
  if (item.cardCount <= 0) return 0;
  return Math.round((item.masteredCount / item.cardCount) * 100);
}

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

function openDeckActions(item: DeckSummary): void {
  uni.showActionSheet({
    itemList: ['重命名', '删除技能系'],
    success: (result) => {
      if (result.tapIndex === 0) {
        renameId.value = item.deck.id;
        renameName.value = item.deck.name;
        showRename.value = true;
      } else if (result.tapIndex === 1) {
        askDelete(item);
      }
    },
  });
}

function askDelete(item: DeckSummary): void {
  uni.showModal({
    title: '删除技能系',
    content: `将删除「${item.deck.name}」和 ${item.cardCount} 张卡片；复习历史与经验保留。`,
    confirmText: '删除',
    success: async (result) => {
      if (result.confirm) await skill.removeDeckById(item.deck.id);
    },
  });
}

async function submitRename(): Promise<void> {
  const ok = await skill.renameDeckById(renameId.value, renameName.value);
  if (ok) {
    showRename.value = false;
    renameId.value = '';
  }
}

onShow(() => {
  tabNav.show('skill');
  void skill.loadDecks();
  void settings.load();
});
</script>

<template>
  <view class="ld-page skill-page has-tabbar" :class="theme.themeClass">
    <view class="train-panel">
      <view class="train-top">
        <view class="train-copy">
          <text class="train-label">今日训练</text>
          <text class="train-meta">本轮上限 {{ roundLimit }}</text>
        </view>
        <view class="train-big"> {{ dueTotal }}<text>张到期</text> </view>
      </view>
      <PixelButton block @click="startToday">开始训练</PixelButton>
    </view>

    <view class="search-row">
      <input
        v-model="query"
        class="search-input"
        placeholder="搜索技能系"
        :maxlength="40"
      />
      <view
        class="sort-toggle"
        :class="{ 'is-active': sortMode }"
        @click="sortMode = !sortMode"
      >
        ⇅
      </view>
    </view>

    <view class="list-head">
      <text class="list-label">我的技能系</text>
      <view class="head-actions">
        <view class="head-btn" @click="openFavorites">★ 收藏夹</view>
        <view class="head-btn is-strong" @click="openAdd">＋ 新建</view>
      </view>
    </view>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="skill.loadDecks()">重试</PixelButton>
    </view>

    <view v-if="loading && decks.length === 0" class="empty">
      正在加载技能库…
    </view>

    <view v-else class="deck-list">
      <view
        v-for="item in filteredDecks"
        :key="item.deck.id"
        class="deck-card"
        @click="openDeck(item.deck.id)"
      >
        <view class="deck-top">
          <text class="deck-name">{{ item.deck.name }}</text>
          <text class="deck-lv">Lv.{{ item.deckLevel.level }}</text>
          <text v-if="item.dueCount > 0" class="due"
            >到期 <b>{{ item.dueCount }}</b></text
          >
          <text v-else class="due is-done">✓ 今日已清</text>

          <view v-if="sortMode" class="sort-controls">
            <text
              class="sort-arrow"
              @click.stop="skill.moveDeckItem(item.deck.id, 'up')"
              >↑</text
            >
            <text
              class="sort-arrow"
              @click.stop="skill.moveDeckItem(item.deck.id, 'down')"
              >↓</text
            >
          </view>
          <text v-else class="dots" @click.stop="openDeckActions(item)">⋯</text>
        </view>

        <view class="deck-bottom">
          <view class="bar">
            <i :style="{ width: `${masteryPercent(item)}%` }"></i>
          </view>
          <text class="deck-num"
            >掌握 <b>{{ item.masteredCount }}</b
            >/{{ item.cardCount }}</text
          >
        </view>
      </view>

      <view v-if="filteredDecks.length === 0" class="empty-small">
        {{
          decks.length === 0 ? '还没有技能系，先建一个。' : '没有匹配的技能系。'
        }}
      </view>
    </view>

    <PixelModal :visible="showAdd" title="新建技能系" @close="showAdd = false">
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
        <PixelButton :disabled="!name.trim() || busy" @click="submitDeck"
          >创建</PixelButton
        >
      </view>
    </PixelModal>

    <PixelModal
      :visible="showRename"
      title="重命名技能系"
      @close="showRename = false"
    >
      <input
        v-model="renameName"
        class="pixel-input"
        placeholder="技能系名称"
        :maxlength="30"
        confirm-type="done"
        @confirm="submitRename"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showRename = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!renameName.trim() || busy"
          @click="submitRename"
          >保存</PixelButton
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

.train-panel {
  margin-top: 4px;
  padding: 13px 14px 14px;
  background-color: var(--ld-accent-soft);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 rgba(59, 58, 54, 0.12),
    inset 2px 2px 0 rgba(255, 253, 247, 0.55);
}

.train-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.train-copy {
  display: flex;
  flex-direction: column;
}

.train-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--ld-ink);
}

.train-meta {
  margin-top: 3px;
  font-size: 10px;
  color: var(--ld-text-soft);
}

.train-big {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-size: 30px;
  line-height: 1;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.train-big text {
  font-size: 9.5px;
  font-weight: 600;
  color: var(--ld-text-soft);
}

.search-row {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.search-input {
  flex: 1;
  height: 40px;
  padding: 0 11px;
  font-size: 12px;
  color: var(--ld-ink);
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
  box-sizing: border-box;
}

.search-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 12px;
  color: var(--ld-ink);
  background-color: transparent;
}

.sort-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  font-size: 15px;
  color: var(--ld-text-soft);
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.sort-toggle.is-active {
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
}

.list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 14px 0 8px;
}

.list-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 1px;
  color: var(--ld-text-soft);
}

.head-actions {
  display: flex;
  gap: 6px;
}

.head-btn {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 8px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ld-text);
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.head-btn.is-strong {
  color: var(--ld-accent-deep);
  background-color: var(--ld-panel);
  border-color: var(--ld-stroke);
}

.deck-card {
  margin-bottom: 8px;
  padding: 11px 13px 10px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.deck-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.deck-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.4;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.deck-lv {
  flex-shrink: 0;
  padding: 1px 5px;
  font-size: 9px;
  font-weight: 700;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.due {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 9px;
  color: var(--ld-danger-text);
}

.due b {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 21px;
  padding: 0 4px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--ld-on-danger);
  background-color: var(--ld-danger);
  border-radius: 1px;
  box-shadow: inset -1px -1px 0 rgba(59, 58, 54, 0.28);
}

.due.is-done {
  font-weight: 600;
  color: var(--ld-accent-dark);
}

.dots {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 24px;
  font-size: 16px;
  line-height: 1;
  color: var(--ld-muted);
}

.sort-controls {
  display: flex;
  flex-shrink: 0;
}

.sort-arrow {
  padding: 0 4px;
  font-size: 13px;
  color: var(--ld-danger-text);
}

.deck-bottom {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 8px;
}

.bar {
  position: relative;
  flex: 1;
  height: 9px;
  overflow: hidden;
  background-color: var(--ld-track);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
}

.bar i {
  display: block;
  height: 100%;
  background-color: var(--ld-accent);
}

.bar::after {
  content: '';
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    90deg,
    transparent 0 calc(10% - 2px),
    var(--ld-track) calc(10% - 2px) 10%
  );
}

.deck-num {
  flex-shrink: 0;
  font-size: 9.5px;
  color: var(--ld-muted);
}

.deck-num b {
  font-weight: 700;
  color: var(--ld-accent-dark);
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
