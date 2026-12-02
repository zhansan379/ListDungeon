<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import DragScrollLock from '@/components/DragScrollLock.vue';
import TabBar from '@/components/TabBar.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import type { DeckSummary } from '@/data/services/skillService';
import { getTodayPlan, type TodayPlan } from '@/data/services/reviewQueue';
import { localDate } from '@/domain/time';
import { getDatabase } from '@/platform/db';
import { getTimeZone } from '@/platform/device';
import { useSkillStore } from '@/stores/skill';
import { useTabNavStore } from '@/stores/tabNav';
import { confirmModal } from '@/utils/confirm';

const theme = usePageTheme();
const tabNav = useTabNavStore();
const skill = useSkillStore();
const { decks, loading, error, busy } = storeToRefs(skill);

const query = ref('');
const showCreate = ref(false);
const showRename = ref(false);
const showDeckActions = ref(false);
const actionDeck = ref<DeckSummary | null>(null);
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
  decks.value.reduce((sum, item) => sum + item.dueCount + item.newCount, 0),
);
const todayPlan = ref<TodayPlan | null>(null);
let budgetLoadedAt = 0;
const pendingTotal = computed(() =>
  todayPlan.value ? todayPlan.value.total : dueTotal.value,
);
const planText = computed(() =>
  todayPlan.value
    ? `复习 ${todayPlan.value.due} · 新卡 ${todayPlan.value.newCards}`
    : '',
);

async function loadBudget(): Promise<void> {
  try {
    const db = await getDatabase();
    const now = Date.now();
    todayPlan.value = await getTodayPlan(db, {
      now,
      today: localDate(now, getTimeZone()),
    });
    budgetLoadedAt = Date.now();
  } catch {
    todayPlan.value = null;
  }
}

function pendingCount(item: DeckSummary): number {
  return item.dueCount + item.newCount;
}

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
  rowSelector: '.deck-card',
  ids: () =>
    query.value.trim() ? [] : decks.value.map((item) => item.deck.id),
  commit: (ids) => skill.reorderDeckItems(ids),
  gap: 8,
});

const displayDecks = computed(() => {
  if (query.value.trim()) return filteredDecks.value;
  const order = dragOrder.value;
  if (!order) return filteredDecks.value;
  const byId = new Map(filteredDecks.value.map((item) => [item.deck.id, item]));
  return order
    .map((id) => byId.get(id))
    .filter((item): item is DeckSummary => Boolean(item));
});

function noop(): void {}

function masteryPercent(item: DeckSummary): number {
  if (item.cardCount <= 0) return 0;
  return Math.round((item.masteredCount / item.cardCount) * 100);
}

function onDeckClick(deckId: string): void {
  if (suppressClick()) return;
  const item = decks.value.find((entry) => entry.deck.id === deckId);
  if (item && item.cardCount === 0) {
    uni.navigateTo({ url: `/pages/skill/editor?deckId=${deckId}` });
    return;
  }
  uni.navigateTo({ url: `/pages/skill/study?deckId=${deckId}` });
}

async function createEmptyDeck(): Promise<void> {
  showCreate.value = false;
  const id = await skill.createEmptyDeck();
  if (id) uni.navigateTo({ url: `/pages/skill/editor?deckId=${id}` });
}

function openCatalog(): void {
  showCreate.value = false;
  uni.navigateTo({ url: '/pages/skill/catalog' });
}

function startToday(): void {
  uni.navigateTo({ url: '/pages/review/index' });
}

function openFavorites(): void {
  uni.navigateTo({ url: '/pages/skill/favorites' });
}

function openDeckActions(item: DeckSummary): void {
  actionDeck.value = item;
  showDeckActions.value = true;
}

const deckActionItems: ActionSheetItem[] = [
  { key: 'rename', label: '重命名' },
  { key: 'delete', label: '删除技能系', danger: true },
];

const createItems: ActionSheetItem[] = [
  { key: 'empty', label: '新建技能系' },
  { key: 'catalog', label: '从内置库添加' },
];

function onDeckAction(key: string): void {
  if (key === 'rename') renameAction();
  else if (key === 'delete') deleteAction();
}

function onCreateSelect(key: string): void {
  if (key === 'empty') void createEmptyDeck();
  else if (key === 'catalog') openCatalog();
}

function renameAction(): void {
  const item = actionDeck.value;
  if (!item) return;
  showDeckActions.value = false;
  renameId.value = item.deck.id;
  renameName.value = item.deck.name;
  showRename.value = true;
}

function deleteAction(): void {
  const item = actionDeck.value;
  if (!item) return;
  showDeckActions.value = false;
  void askDelete(item);
}

async function askDelete(item: DeckSummary): Promise<void> {
  const ok = await confirmModal({
    title: '删除技能系',
    content: `将删除「${item.deck.name}」和 ${item.cardCount} 张卡片；复习历史与经验保留。`,
    confirmText: '删除',
  });
  if (ok) await skill.removeDeckById(item.deck.id);
}

async function submitRename(): Promise<void> {
  const ok = await skill.renameDeckById(renameId.value, renameName.value);
  if (ok) {
    showRename.value = false;
    renameId.value = '';
  }
}

onShow(() => {
  const switched = tabNav.show('skill');
  void skill.loadDecks({ skipIfFresh: switched });
  if (!switched || Date.now() - budgetLoadedAt > 20_000) {
    void loadBudget();
  }
});
</script>

<template>
  <view
    class="ld-page skill-page has-tabbar"
    :class="[theme.themeClass, { 'drag-active': draggingId }]"
  >
    <DragScrollLock :active="armed" />
    <view class="train-panel">
      <view class="train-top">
        <view class="train-copy">
          <text class="train-label">今日训练</text>
          <text v-if="planText" class="train-meta">{{ planText }}</text>
        </view>
        <view class="train-big"> {{ pendingTotal }}<text>张待训练</text> </view>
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
      <view class="new-btn" @click="showCreate = true"
        ><text class="icon-plus-wide">＋</text></view
      >
    </view>

    <view class="list-head">
      <text class="list-label">我的技能系</text>
      <view class="head-actions">
        <view class="head-btn" @click="openFavorites">★ 收藏夹</view>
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
        v-for="item in displayDecks"
        :key="item.deck.id"
        class="deck-card"
        :class="{ 'is-dragging': draggingId === item.deck.id }"
        :style="rowStyle(item.deck.id)"
        @click="onDeckClick(item.deck.id)"
        @touchstart="onTouchStart(item.deck.id, $event)"
        @touchmove="onTouchMove($event)"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @mousedown="onMouseDown(item.deck.id, $event)"
      >
        <view class="deck-top">
          <text class="deck-lv">Lv.{{ item.deckLevel.level }}</text>
          <text class="deck-name">{{ item.deck.name }}</text>
          <text v-if="pendingCount(item) > 0" class="due"
            >待训练 <b>{{ pendingCount(item) }}</b></text
          >
          <text v-else class="due is-done">✓ 今日已清</text>
          <text
            class="dots"
            @click.stop="openDeckActions(item)"
            @longpress.stop.prevent="noop"
            @touchstart.stop="noop"
            @mousedown.stop="noop"
            >⋯</text
          >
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

    <PixelModal
      :visible="showRename"
      title="重命名技能系"
      @close="showRename = false"
    >
      <PixelInput
        v-model="renameName"
        placeholder="技能系名称"
        :maxlength="30"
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

    <ActionSheet
      :visible="showDeckActions"
      :items="deckActionItems"
      @select="onDeckAction"
      @close="showDeckActions = false"
    />

    <ActionSheet
      :visible="showCreate"
      :items="createItems"
      @select="onCreateSelect"
      @close="showCreate = false"
    />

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
  font-size: var(--ld-fs-body-sm);
  font-weight: 700;
  color: var(--ld-ink);
}

.train-meta {
  margin-top: 3px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-text-soft);
}

.train-big {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-size: var(--ld-fs-display);
  line-height: 1;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.train-big text {
  font-size: var(--ld-fs-micro);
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
  font-size: var(--ld-fs-caption);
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
  font-size: var(--ld-fs-caption);
  color: var(--ld-ink);
  background-color: transparent;
}

.new-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  font-size: var(--ld-fs-icon-sm);
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 14px 0 8px;
}

.list-label {
  font-size: var(--ld-fs-note);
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
  font-size: var(--ld-fs-note);
  font-weight: 600;
  color: var(--ld-text);
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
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
  font-size: var(--ld-fs-section);
  font-weight: 700;
  line-height: 1.4;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.deck-lv {
  flex-shrink: 0;
  padding: 1px 5px;
  font-size: var(--ld-fs-micro);
  font-weight: 700;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.due {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-danger-text);
}

.due b {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 21px;
  padding: 0 4px;
  font-size: var(--ld-fs-caption);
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
  font-size: var(--ld-fs-icon-xs);
  line-height: 1;
  color: var(--ld-muted);
}

.deck-card.is-dragging {
  position: relative;
  z-index: 20;
  box-shadow:
    var(--ld-drag-shadow),
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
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
  font-size: var(--ld-fs-micro);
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
  font-size: var(--ld-fs-caption);
  color: var(--ld-muted);
}

.modal-actions {
  display: flex;
  margin-top: 16px;
}
</style>
