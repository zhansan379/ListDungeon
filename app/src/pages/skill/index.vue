<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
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
import { useUiModeStore } from '@/stores/uiMode';
import { confirmModal } from '@/utils/confirm';

const theme = usePageTheme();
const tabNav = useTabNavStore();
const skill = useSkillStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { decks, groups, loading, error, busy } = storeToRefs(skill);

const query = ref('');
const showCreate = ref(false);
const showRename = ref(false);
const showDeckActions = ref(false);
const showMoveSheet = ref(false);
const showGroupCreate = ref(false);
const actionDeck = ref<DeckSummary | null>(null);
const moveDeck = ref<DeckSummary | null>(null);
const pendingGroupDeckId = ref('');
const groupNameInput = ref('');
const activeGroup = ref('all');
const renameId = ref('');
const renameName = ref('');

const searching = computed(() => query.value.trim() !== '');

/** 分组标签：全部 + 各分组；有未分组技能系时追加「未分组」 */
const groupTabs = computed(() => {
  const tabs = [
    { key: 'all', label: t('skill.index.tabAll'), count: decks.value.length },
    ...groups.value.map((group) => ({
      key: group.id,
      label: group.name,
      count: decks.value.filter((item) => item.deck.group_id === group.id)
        .length,
    })),
  ];
  const ungrouped = decks.value.filter(
    (item) =>
      !item.deck.group_id ||
      !groups.value.some((group) => group.id === item.deck.group_id),
  ).length;
  if (groups.value.length > 0 && ungrouped > 0) {
    tabs.push({
      key: '__ungrouped',
      label: t('skill.index.tabUngrouped'),
      count: ungrouped,
    });
  }
  return tabs;
});

const activeTab = computed(() =>
  groupTabs.value.some((tab) => tab.key === activeGroup.value)
    ? activeGroup.value
    : 'all',
);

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
    ? t('skill.index.todayPlan', {
        due: todayPlan.value.due,
        newCards: todayPlan.value.newCards,
      })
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
  ids: () => (searching.value ? [] : visibleDeckIds()),
  commit: (ids) => skill.reorderDeckItems(ids),
  gap: 8,
});

function visibleDeckIds(): string[] {
  return visibleItems.value.map((item) => item.deck.id);
}

/** 分组顺序 + 组内顺序的扁平列表；拖拽后按临时顺序渲染 */
const orderedDecks = computed<DeckSummary[]>(() => {
  const keyword = query.value.trim().toLowerCase();
  const order = dragOrder.value;
  const base: DeckSummary[] = [];
  const seen = new Set<string>();

  if (!keyword && order) {
    for (const id of order) {
      const item = decks.value.find((entry) => entry.deck.id === id);
      if (item && !seen.has(id)) {
        base.push(item);
        seen.add(id);
      }
    }
  }
  for (const item of decks.value) {
    if (!seen.has(item.deck.id)) base.push(item);
  }

  const groupIds = new Set(groups.value.map((group) => group.id));
  const byGroup = new Map<string, DeckSummary[]>();
  const ungrouped: DeckSummary[] = [];

  for (const item of base) {
    if (keyword && !item.deck.name.toLowerCase().includes(keyword)) continue;
    const groupId = item.deck.group_id;
    if (groupId && groupIds.has(groupId)) {
      const list = byGroup.get(groupId);
      if (list) list.push(item);
      else byGroup.set(groupId, [item]);
    } else {
      ungrouped.push(item);
    }
  }

  const result: DeckSummary[] = [];
  for (const group of groups.value) {
    result.push(...(byGroup.get(group.id) ?? []));
  }
  result.push(...ungrouped);
  return result;
});

const visibleItems = computed<DeckSummary[]>(() => {
  if (searching.value) return orderedDecks.value;
  const key = activeTab.value;
  if (key === 'all') return orderedDecks.value;
  if (key === '__ungrouped') {
    return orderedDecks.value.filter(
      (item) =>
        !item.deck.group_id ||
        !groups.value.some((group) => group.id === item.deck.group_id),
    );
  }
  return orderedDecks.value.filter((item) => item.deck.group_id === key);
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

const deckActionItems = computed<ActionSheetItem[]>(() => [
  { key: 'rename', label: t('skill.index.menuRename') },
  { key: 'move', label: t('skill.index.menuMove') },
  { key: 'delete', label: ui.labels.deleteDeck, danger: true },
]);

const moveItems = computed<ActionSheetItem[]>(() => {
  const items: ActionSheetItem[] = groups.value.map((group) => ({
    key: `group:${group.id}`,
    label: group.name,
  }));
  items.push({ key: 'new', label: t('skill.index.menuNewGroup') });
  if (moveDeck.value?.deck.group_id) {
    items.push({ key: 'none', label: t('skill.index.menuRemoveGroup') });
  }
  return items;
});

const createItems = computed<ActionSheetItem[]>(() => [
  { key: 'empty', label: ui.labels.newDeck },
  { key: 'catalog', label: t('skill.index.menuCatalog') },
]);

function onDeckAction(key: string): void {
  if (key === 'rename') renameAction();
  else if (key === 'move') openMoveSheet();
  else if (key === 'delete') deleteAction();
}

function openGroups(): void {
  uni.navigateTo({ url: '/pages/skill/groups' });
}

function openMoveSheet(): void {
  const item = actionDeck.value;
  if (!item) return;
  moveDeck.value = item;
  showDeckActions.value = false;
  showMoveSheet.value = true;
}

async function onMoveSelect(key: string): Promise<void> {
  const item = moveDeck.value;
  showMoveSheet.value = false;
  if (!item) return;

  if (key === 'none') {
    await skill.moveDeckIntoGroup(item.deck.id, null);
    return;
  }
  if (key === 'new') {
    pendingGroupDeckId.value = item.deck.id;
    groupNameInput.value = '';
    showGroupCreate.value = true;
    return;
  }
  if (key.startsWith('group:')) {
    await skill.moveDeckIntoGroup(item.deck.id, key.slice('group:'.length));
  }
}

async function submitGroupCreate(): Promise<void> {
  const name = groupNameInput.value.trim();
  if (!name) return;
  const groupId = await skill.addGroup(name);
  if (!groupId) return;

  const deckId = pendingGroupDeckId.value;
  showGroupCreate.value = false;
  groupNameInput.value = '';
  pendingGroupDeckId.value = '';
  if (deckId) await skill.moveDeckIntoGroup(deckId, groupId);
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
    title: ui.labels.deleteDeck,
    content: ui.labels.deleteDeckMessage(item.deck.name, item.cardCount),
    confirmText: t('common.delete'),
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
          <text class="train-label">{{ t('skill.index.trainLabel') }}</text>
          <text v-if="planText" class="train-meta">{{ planText }}</text>
        </view>
        <view class="train-big">
          {{ pendingTotal
          }}<text>{{
            t('skill.index.pendingCount', { count: pendingTotal })
          }}</text>
        </view>
      </view>
      <PixelButton block @click="startToday">{{
        t('skill.index.startTrain')
      }}</PixelButton>
    </view>

    <view class="search-row">
      <input
        v-model="query"
        class="search-input"
        :placeholder="ui.labels.searchDecks"
        :maxlength="40"
      />
      <view class="new-btn" @click="showCreate = true"
        ><ThemeIcon name="plus" glyph="＋" :size="18"
      /></view>
    </view>

    <view class="list-head">
      <text class="list-label">{{ ui.labels.myDecks }}</text>
      <view class="head-actions">
        <view class="head-btn" @click="openGroups"
          ><ThemeIcon name="menu" glyph="≡" :size="13" />
          {{ t('skill.index.groups') }}</view
        >
        <view class="head-btn" @click="openFavorites"
          ><ThemeIcon name="star" glyph="★" :size="13" />
          {{ t('skill.index.favorites') }}</view
        >
      </view>
    </view>

    <scroll-view
      v-if="groups.length > 0 && !searching"
      scroll-x
      class="group-tabs"
      :show-scrollbar="false"
    >
      <view
        v-for="tab in groupTabs"
        :key="tab.key"
        class="group-tab"
        :class="{ 'is-active': activeTab === tab.key }"
        @click="activeGroup = tab.key"
      >
        <text class="group-tab-label">{{ tab.label }}</text>
        <text class="group-tab-count">{{ tab.count }}</text>
      </view>
    </scroll-view>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="skill.loadDecks()">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-if="loading && decks.length === 0" class="empty">
      {{ ui.labels.loadingDecks }}
    </view>

    <view v-else class="deck-list">
      <view
        v-for="item in visibleItems"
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
          <text v-if="ui.showXp" class="deck-lv"
            >Lv.{{ item.deckLevel.level }}</text
          >
          <text class="deck-name">{{ item.deck.name }}</text>
          <text v-if="pendingCount(item) > 0" class="due"
            >{{ t('skill.index.pending') }}
            <b>{{ pendingCount(item) }}</b></text
          >
          <view v-else class="due is-done">
            <ThemeIcon name="check" glyph="✓" :size="12" tone="current" />
            {{ t('skill.index.cleared') }}
          </view>
          <ThemeIcon
            class="dots"
            name="more"
            glyph="⋯"
            :size="16"
            tone="muted"
            @click.stop="openDeckActions(item)"
            @longpress.stop.prevent="noop"
            @touchstart.stop="noop"
            @mousedown.stop="noop"
          />
        </view>

        <view class="deck-bottom">
          <view class="bar">
            <i :style="{ width: `${masteryPercent(item)}%` }"></i>
          </view>
          <text class="deck-num"
            >{{ t('skill.index.mastered') }} <b>{{ item.masteredCount }}</b
            >/{{ item.cardCount }}</text
          >
        </view>
      </view>

      <view v-if="visibleItems.length === 0" class="empty-small">
        {{
          decks.length === 0
            ? t('skill.index.emptyDecks', { deck: ui.labels.deck })
            : searching
              ? ui.labels.noDeckMatch
              : ui.labels.noDeckInGroup
        }}
      </view>
    </view>

    <PixelModal
      :visible="showRename"
      :title="ui.labels.renameDeck"
      @close="showRename = false"
    >
      <PixelInput
        v-model="renameName"
        :placeholder="ui.labels.deckName"
        :maxlength="30"
        @confirm="submitRename"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showRename = false">{{
          t('common.cancel')
        }}</PixelButton>
        <PixelButton
          :disabled="!renameName.trim() || busy"
          @click="submitRename"
          >{{ t('common.save') }}</PixelButton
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
      :visible="showMoveSheet"
      :items="moveItems"
      @select="onMoveSelect"
      @close="showMoveSheet = false"
    />

    <PixelModal
      :visible="showGroupCreate"
      :title="t('skill.index.newGroupTitle')"
      @close="showGroupCreate = false"
    >
      <PixelInput
        v-model="groupNameInput"
        :placeholder="t('skill.index.groupPlaceholder')"
        :maxlength="20"
        @confirm="submitGroupCreate"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showGroupCreate = false">{{
          t('common.cancel')
        }}</PixelButton>
        <PixelButton
          :disabled="!groupNameInput.trim() || busy"
          @click="submitGroupCreate"
          >{{ t('common.save') }}</PixelButton
        >
      </view>
    </PixelModal>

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

.group-tabs {
  width: 100%;
  height: 34px;
  margin-top: 10px;
  white-space: nowrap;
}

.group-tab {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 4px 10px;
  margin-right: 6px;
  font-size: var(--ld-fs-note);
  color: var(--ld-text);
  background-color: var(--ld-panel);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.group-tab.is-active {
  font-weight: 700;
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-color: var(--ld-stroke);
}

.group-tab-count {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.group-tab.is-active .group-tab-count {
  color: inherit;
  opacity: 0.7;
}

.head-actions {
  display: flex;
  gap: 6px;
}

.head-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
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
