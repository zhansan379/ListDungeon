<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  getStudyQuota,
  type CardWithState,
  type StudyQuota,
} from '@/data/services/skillService';
import { DAY_MS, localDate } from '@/domain/time';
import { getTimeZone } from '@/platform/device';
import { getDatabase } from '@/platform/db';
import { useSkillStore } from '@/stores/skill';
import { filterCards } from '@/utils/cardFilter';
import { formatDueLabel } from '@/utils/cardFormat';
import { messageOf } from '@/utils/error';
import { plainFlashcardText } from '@/utils/flashcardMarkdown';

type StudyTab = 'unselected' | 'selected' | 'all';
type PieKind = 'is-far' | 'is-soon' | 'is-due';

interface StudyGroup {
  key: string;
  name: string;
  all: CardWithState[];
  items: CardWithState[];
}

const theme = usePageTheme();
const skill = useSkillStore();
const { deck, chapters, cards, loading, busy, error } = storeToRefs(skill);

const deckId = ref('');
const activeTab = ref<StudyTab>('unselected');
const openGroups = ref<Record<string, boolean>>({});
const pendingIds = ref<string[]>([]);
const quota = ref<StudyQuota>({ limit: 10, used: 0 });
const showQuotaModal = ref(false);
const showPieHelp = ref(false);
const showDeckSheet = ref(false);
const showRename = ref(false);
const deckNameInput = ref('');
const search = ref('');
const searching = ref(false);
const now = ref(Date.now());

const pendingSet = computed(() => new Set(pendingIds.value));
const pendingCount = computed(() => pendingIds.value.length);

const selectedCards = computed(() =>
  cards.value.filter((item) => item.state.in_study_pool === 1),
);
const unselectedCards = computed(() =>
  cards.value.filter((item) => item.state.in_study_pool === 0),
);

const selectedPercent = computed(() => {
  if (cards.value.length === 0) return '0%';
  const value = (selectedCards.value.length / cards.value.length) * 100;
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
});

const tabs = computed<Array<{ key: StudyTab; label: string; value: string }>>(
  () => [
    {
      key: 'unselected',
      label: '未选',
      value: String(unselectedCards.value.length),
    },
    { key: 'selected', label: '已选', value: selectedPercent.value },
    { key: 'all', label: '全部', value: String(cards.value.length) },
  ],
);

const remaining = computed(() =>
  Math.max(0, quota.value.limit - quota.value.used),
);

const filtering = computed(() => search.value.trim() !== '');

const filteredCards = computed(() =>
  filterCards(cards.value, {
    query: search.value,
    filter: 'all',
    now: now.value,
  }),
);

function isSelected(item: CardWithState): boolean {
  return item.state.in_study_pool === 1;
}

function isPending(item: CardWithState): boolean {
  return pendingSet.value.has(item.card.id);
}

function matchesTab(item: CardWithState): boolean {
  if (searching.value) return true;
  if (activeTab.value === 'unselected') return item.state.in_study_pool === 0;
  if (activeTab.value === 'selected') return item.state.in_study_pool === 1;
  return true;
}

const visibleGroups = computed<StudyGroup[]>(() => {
  const groups: StudyGroup[] = [];
  const list = filteredCards.value;
  const add = (key: string, name: string, all: CardWithState[]): void => {
    const items = all.filter(matchesTab);
    if (items.length > 0) groups.push({ key, name, all, items });
  };

  for (const chapter of chapters.value) {
    add(
      chapter.id,
      chapter.name,
      list.filter((item) => item.card.chapter_id === chapter.id),
    );
  }
  add(
    '__unassigned',
    '未分组',
    list.filter((item) => !item.card.chapter_id),
  );

  return groups;
});

function groupOpen(key: string): boolean {
  return openGroups.value[key] ?? true;
}

function toggleGroupOpen(key: string): void {
  openGroups.value = {
    ...openGroups.value,
    [key]: !groupOpen(key),
  };
}

function groupSelectedCount(group: StudyGroup): number {
  return group.all.filter((item) => isSelected(item)).length;
}

function groupUnselectedCards(group: StudyGroup): CardWithState[] {
  return group.all.filter((item) => !isSelected(item));
}

function groupPendingCount(group: StudyGroup): number {
  return groupUnselectedCards(group).filter((item) => isPending(item)).length;
}

function groupAllPending(group: StudyGroup): boolean {
  const unselected = groupUnselectedCards(group);
  return (
    unselected.length > 0 && groupPendingCount(group) === unselected.length
  );
}

function groupSomePending(group: StudyGroup): boolean {
  const count = groupPendingCount(group);
  return count > 0 && count < groupUnselectedCards(group).length;
}

function groupMarker(group: StudyGroup): 'pie' | 'check' {
  if (searching.value) {
    return groupSelectedCount(group) > 0 ? 'pie' : 'check';
  }
  if (activeTab.value === 'unselected') return 'check';
  if (activeTab.value === 'selected') return 'pie';
  return groupSelectedCount(group) > 0 ? 'pie' : 'check';
}

function groupPieCard(group: StudyGroup): CardWithState | null {
  const selected = group.all.filter((item) => isSelected(item));
  if (selected.length === 0) return null;
  return selected.reduce((a, b) => (piePercent(a) <= piePercent(b) ? a : b));
}

function groupPieClass(group: StudyGroup): string {
  const card = groupPieCard(group);
  return card ? pieClass(card) : '';
}

function groupPieStyle(group: StudyGroup): Record<string, string> {
  const card = groupPieCard(group);
  return card ? pieStyle(card) : {};
}

function piePercent(item: CardWithState): number {
  if (!isSelected(item)) return 0;
  if (item.state.review_count === 0) return 100;
  const dueAt = item.state.due_at;
  if (dueAt === null) return 100;
  if (dueAt <= now.value + DAY_MS) return 0;
  const interval = Math.max(1, item.state.last_interval_days) * DAY_MS;
  const remain = dueAt - now.value;
  return Math.max(0, Math.min(100, Math.round((remain / interval) * 100)));
}

function pieClass(item: CardWithState): PieKind {
  if (item.state.review_count === 0) return 'is-far';
  const dueAt = item.state.due_at;
  if (dueAt === null) return 'is-far';
  if (dueAt <= now.value + DAY_MS) return 'is-due';
  return piePercent(item) >= 50 ? 'is-far' : 'is-soon';
}

function pieStyle(item: CardWithState): Record<string, string> {
  const kind = pieClass(item);
  if (kind === 'is-due') return {};
  const percent = piePercent(item);
  const color = kind === 'is-far' ? 'var(--ld-success)' : 'var(--ld-warn)';
  return {
    background: `conic-gradient(${color} 0 ${percent}%, var(--ld-panel) ${percent}% 100%)`,
  };
}

function dueClass(item: CardWithState): Record<string, boolean> {
  return {
    'is-out': item.state.in_study_pool === 0,
    'is-today':
      item.state.in_study_pool === 1 &&
      item.state.review_count > 0 &&
      item.state.due_at !== null &&
      item.state.due_at <= now.value,
  };
}

async function loadQuota(): Promise<void> {
  try {
    const db = await getDatabase();
    quota.value = await getStudyQuota(db, localDate(Date.now(), getTimeZone()));
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  }
}

function showQuotaNotice(): void {
  showQuotaModal.value = true;
}

function togglePending(item: CardWithState): void {
  if (isSelected(item) || busy.value) return;
  const index = pendingIds.value.indexOf(item.card.id);
  if (index >= 0) {
    pendingIds.value.splice(index, 1);
    return;
  }
  if (pendingCount.value >= remaining.value) {
    showQuotaNotice();
    return;
  }
  pendingIds.value.push(item.card.id);
}

function toggleGroupPending(group: StudyGroup): void {
  if (busy.value) return;
  const unselected = groupUnselectedCards(group);
  if (unselected.length === 0) return;

  if (groupAllPending(group)) {
    const ids = new Set(unselected.map((item) => item.card.id));
    pendingIds.value = pendingIds.value.filter((id) => !ids.has(id));
    return;
  }

  const missing = unselected.filter((item) => !isPending(item));
  const room = remaining.value - pendingCount.value;
  if (missing.length > room) {
    showQuotaNotice();
    return;
  }
  pendingIds.value = [
    ...pendingIds.value,
    ...missing.map((item) => item.card.id),
  ];
}

function fillPending(mode: 'order' | 'random'): void {
  if (busy.value) return;
  const room = remaining.value - pendingCount.value;
  if (room <= 0) {
    showQuotaNotice();
    return;
  }

  const pool = filteredCards.value.filter(
    (item) => !isSelected(item) && !isPending(item),
  );
  if (pool.length === 0) {
    uni.showToast({ title: '没有未选卡片', icon: 'none' });
    return;
  }

  if (mode === 'random') {
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  pendingIds.value = [
    ...pendingIds.value,
    ...pool.slice(0, room).map((item) => item.card.id),
  ];
  if (activeTab.value === 'selected') activeTab.value = 'unselected';
}

async function submitPending(): Promise<void> {
  if (pendingIds.value.length === 0 || busy.value) return;
  if (remaining.value < pendingIds.value.length) {
    showQuotaNotice();
    return;
  }

  const ids = pendingIds.value.slice();
  const ok = await skill.setCardsStudyPool(ids, true);
  if (ok) {
    pendingIds.value = [];
    await loadQuota();
    activeTab.value = 'selected';
    uni.showToast({ title: `已加入 ${ids.length} 张`, icon: 'none' });
  }
}

function onRowClick(item: CardWithState): void {
  openPreview(item);
}

function openPreview(item: CardWithState): void {
  uni.navigateTo({ url: `/pages/skill/preview?cardId=${item.card.id}` });
}

function resetFilters(): void {
  search.value = '';
}

function enterSearch(): void {
  search.value = '';
  searching.value = true;
}

function exitSearch(): void {
  searching.value = false;
  search.value = '';
}

function closeSearch(): void {
  if (search.value.trim()) {
    search.value = '';
    return;
  }
  exitSearch();
}

function openDeckActions(): void {
  showDeckSheet.value = true;
}

function openCreateCard(): void {
  showDeckSheet.value = false;
  uni.navigateTo({ url: `/pages/skill/card-edit?deckId=${deckId.value}` });
}

function openEditor(): void {
  showDeckSheet.value = false;
  uni.navigateTo({ url: `/pages/skill/editor?deckId=${deckId.value}` });
}

function openRename(): void {
  if (!deck.value) return;
  showDeckSheet.value = false;
  deckNameInput.value = deck.value.name;
  showRename.value = true;
}

async function submitRename(): Promise<void> {
  const renamed = await skill.renameDeck(deckNameInput.value);
  if (renamed) showRename.value = false;
}

function openChapters(): void {
  showDeckSheet.value = false;
  uni.navigateTo({ url: `/pages/skill/chapters?deckId=${deckId.value}` });
}

function askDeleteDeck(): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '删除牌组',
      content: `将删除「${deck.value?.name ?? ''}」和 ${cards.value.length} 张卡片；复习历史与经验保留。`,
      confirmText: '删除',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

async function removeDeckAction(): Promise<void> {
  showDeckSheet.value = false;
  const confirmed = await askDeleteDeck();
  if (!confirmed) return;
  const removed = await skill.removeDeck();
  if (removed) {
    uni.navigateBack({
      fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
    });
  }
}

function adjustQuota(): void {
  showQuotaModal.value = false;
  uni.setStorageSync('listdungeon.focusStudyPlan', '1');
  uni.switchTab({ url: '/pages/profile/index' });
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

watch(cards, (list) => {
  if (pendingIds.value.length === 0) return;
  const available = new Set(
    list
      .filter((item) => item.state.in_study_pool === 0)
      .map((item) => item.card.id),
  );
  pendingIds.value = pendingIds.value.filter((id) => available.has(id));
});

onLoad((options) => {
  deckId.value = typeof options?.deckId === 'string' ? options.deckId : '';
  openGroups.value = {};
  pendingIds.value = [];
});

onShow(() => {
  if (!deckId.value) return;
  now.value = Date.now();
  void skill.loadDeck(deckId.value);
  void loadQuota();
});
</script>

<template>
  <view class="ld-page study-page has-fixed-bar" :class="theme.themeClass">
    <view v-if="!searching" class="nav-bar">
      <text class="nav-back" @click="goBack">‹</text>
      <text class="nav-title">{{ deck?.name ?? '技能系' }}</text>
      <view class="nav-actions">
        <view class="nav-icon" @click="enterSearch">
          <view class="search-glass" />
        </view>
        <text class="nav-icon nav-dots" @click="openDeckActions">⋯</text>
      </view>
    </view>

    <view v-else class="search-bar">
      <text class="nav-back" @click="exitSearch">‹</text>
      <input
        v-model="search"
        class="search-field"
        placeholder="搜索题面或答案"
        :focus="searching"
        :maxlength="60"
        confirm-type="search"
      />
      <text class="search-close" @click="closeSearch">×</text>
    </view>

    <view v-if="loading && cards.length === 0" class="empty">
      正在加载卡片…
    </view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="skill.loadDeck(deckId)"
        >重试</PixelButton
      >
    </view>

    <template v-else>
      <view v-if="!searching" class="study-tabs">
        <view
          v-for="tab in tabs"
          :key="tab.key"
          class="study-tab"
          :class="{ 'is-active': activeTab === tab.key }"
          @click="activeTab = tab.key"
        >
          <text class="study-tab-text">{{ tab.label }} {{ tab.value }}</text>
        </view>
      </view>

      <template v-if="!searching || search.trim()">
        <view v-if="visibleGroups.length === 0" class="empty">
          <text v-if="cards.length === 0">这个技能系还没有卡片。</text>
          <text v-else-if="filtering">没有匹配的卡片。</text>
          <text v-else-if="activeTab === 'selected'">还没有已选卡片。</text>
          <text v-else-if="activeTab === 'unselected'"
            >这个技能系的卡片都已加入学习。</text
          >
          <text v-else>这个技能系还没有卡片。</text>
          <text v-if="filtering" class="clear-filter" @click="resetFilters"
            >清除筛选</text
          >
        </view>

        <view v-else class="study-list">
          <view
            v-for="group in visibleGroups"
            :key="group.key"
            class="study-group"
          >
            <view class="study-group-head" @click="toggleGroupOpen(group.key)">
              <template v-if="groupMarker(group) === 'pie'">
                <view
                  class="study-mark is-pie"
                  :class="groupPieClass(group)"
                  :style="groupPieStyle(group)"
                  @click.stop="showPieHelp = true"
                ></view>
              </template>
              <template v-else>
                <view
                  class="study-mark is-check"
                  :class="{
                    'is-pending': groupAllPending(group),
                    'is-partial': groupSomePending(group),
                  }"
                  @click.stop="toggleGroupPending(group)"
                >
                  <text v-if="groupAllPending(group)" class="study-mark-check"
                    >✓</text
                  >
                  <text
                    v-else-if="groupSomePending(group)"
                    class="study-mark-dash"
                    >–</text
                  >
                </view>
              </template>
              <text class="study-group-name">{{ group.name }}</text>
              <text class="study-group-count">{{ group.all.length }}</text>
              <text class="study-group-caret">{{
                groupOpen(group.key) ? '⌃' : '⌄'
              }}</text>
            </view>

            <template v-if="groupOpen(group.key)">
              <view
                v-for="item in group.items"
                :key="item.card.id"
                class="study-row"
                @click="onRowClick(item)"
              >
                <template v-if="isSelected(item)">
                  <view
                    class="study-mark is-pie"
                    :class="pieClass(item)"
                    :style="pieStyle(item)"
                    @click.stop="showPieHelp = true"
                  ></view>
                </template>
                <template v-else>
                  <view
                    class="study-mark is-check"
                    :class="{ 'is-pending': isPending(item) }"
                    @click.stop="togglePending(item)"
                  >
                    <text v-if="isPending(item)" class="study-mark-check"
                      >✓</text
                    >
                  </view>
                </template>
                <view class="card-main">
                  <text class="card-front">{{
                    plainFlashcardText(item.card.front)
                  }}</text>
                  <text class="card-back">{{
                    plainFlashcardText(item.card.back)
                  }}</text>
                  <text class="card-meta" :class="dueClass(item)">
                    {{
                      item.state.in_study_pool === 0
                        ? '未加入学习'
                        : formatDueLabel(item.state, now)
                    }}
                  </text>
                </view>
                <text class="study-chevron" @click.stop="openPreview(item)"
                  >›</text
                >
              </view>
            </template>
          </view>
        </view>
      </template>
    </template>

    <view class="bottom-bar study-bottom">
      <view class="study-tools">
        <text class="study-tool" @click="fillPending('order')">顺选</text>
        <text class="study-tool" @click="fillPending('random')">随机</text>
        <text class="study-quota-text"
          >已选 {{ quota.used }} | 建议选 {{ quota.limit }}</text
        >
      </view>
      <PixelButton
        :disabled="pendingCount === 0 || busy"
        block
        @click="submitPending"
        >加入学习</PixelButton
      >
    </view>

    <PixelModal
      :visible="showQuotaModal"
      title="无法选取章节"
      @close="showQuotaModal = false"
    >
      <text class="quota-modal-text">
        你已经达到每日学习量上限，选取章节需调高每日学习量，或你可以手动选卡。
      </text>
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showQuotaModal = false"
          >我知道了</PixelButton
        >
        <PixelButton @click="adjustQuota">调整学习量</PixelButton>
      </view>
    </PixelModal>

    <view
      v-if="showDeckSheet"
      class="sheet-mask"
      @click="showDeckSheet = false"
    />
    <view v-if="showDeckSheet" class="sheet">
      <view class="sheet-item" @click="openEditor">
        <view class="sheet-icon">✎</view>
        <view class="sheet-copy">
          <text class="sheet-title">编辑内容</text>
        </view>
      </view>
      <view class="sheet-item" @click="openCreateCard">
        <view class="sheet-icon"><text class="icon-plus-wide">＋</text></view>
        <view class="sheet-copy">
          <text class="sheet-title">新建卡片</text>
        </view>
      </view>
      <view class="sheet-item" @click="openRename">
        <view class="sheet-icon">✎</view>
        <view class="sheet-copy">
          <text class="sheet-title">重命名</text>
        </view>
      </view>
      <view class="sheet-item" @click="openChapters">
        <view class="sheet-icon">≡</view>
        <view class="sheet-copy">
          <text class="sheet-title">管理章节</text>
        </view>
      </view>
      <view class="sheet-item" @click="removeDeckAction">
        <view class="sheet-icon is-danger">⌫</view>
        <view class="sheet-copy">
          <text class="sheet-title is-danger">删除牌组</text>
        </view>
      </view>
    </view>

    <PixelModal
      :visible="showRename"
      title="编辑牌组名称"
      @close="showRename = false"
    >
      <input
        v-model="deckNameInput"
        class="pixel-input"
        placeholder="牌组名称"
        :maxlength="30"
        confirm-type="done"
        @confirm="submitRename"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showRename = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!deckNameInput.trim() || busy"
          @click="submitRename"
          >保存</PixelButton
        >
      </view>
    </PixelModal>

    <view v-if="showPieHelp" class="sheet-mask" @click="showPieHelp = false" />
    <view v-if="showPieHelp" class="pie-sheet">
      <view class="pie-handle" />
      <text class="pie-title">复习倒计时饼状图</text>
      <text class="pie-desc">
        复习倒计时饼状图的面积代表这张卡片距离下次复习的剩余时间。
      </text>
      <view class="pie-legend">
        <view class="pie-legend-row">
          <view class="pie-sample is-far" />
          <text>面积大，表示离下次复习还早；</text>
        </view>
        <view class="pie-legend-row">
          <view class="pie-sample is-soon" />
          <text>面积小，表示马上就要复习了；</text>
        </view>
        <view class="pie-legend-row">
          <view class="pie-sample is-due" />
          <text>红色空心，表示需要你今天复习。</text>
        </view>
      </view>
      <PixelButton block @click="showPieHelp = false">好</PixelButton>
    </view>
  </view>
</template>

<style scoped>
.study-page {
  padding-bottom: 150px;
}

.study-page .bottom-bar {
  bottom: 0;
  z-index: 60;
}

.nav-bar {
  position: relative;
  display: flex;
  align-items: center;
  height: 44px;
}

.nav-back {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  font-size: 22px;
  line-height: 1;
  color: var(--ld-ink);
}

.nav-title {
  position: absolute;
  left: 50%;
  max-width: 58%;
  overflow: hidden;
  transform: translateX(-50%);
  font-size: 15px;
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.nav-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}

.nav-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  color: var(--ld-text-soft);
}

.nav-dots {
  font-size: 18px;
  line-height: 1;
}

.search-glass {
  position: relative;
  width: 13px;
  height: 13px;
  border: 2px solid var(--ld-text-soft);
  border-radius: 50%;
}

.search-glass::after {
  content: '';
  position: absolute;
  right: -5px;
  bottom: -2px;
  width: 7px;
  height: 2px;
  background-color: var(--ld-text-soft);
  transform: rotate(45deg);
}

.search-bar {
  display: flex;
  align-items: center;
  height: 44px;
  border-bottom: 1px solid var(--ld-line);
}

.search-field {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding: 0 4px;
  font-size: 15px;
  color: var(--ld-ink);
  background-color: transparent;
}

.search-field :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 15px;
  color: var(--ld-ink);
  background-color: transparent;
}

.search-close {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  font-size: 20px;
  line-height: 1;
  color: var(--ld-muted);
}

.study-tabs {
  display: flex;
  margin-top: 6px;
  border-bottom: 1px solid var(--ld-line);
}

.study-tab {
  flex: 1;
  padding: 9px 0;
  text-align: center;
  border-bottom: 2px solid transparent;
}

.study-tab-text {
  font-size: 12.5px;
  color: var(--ld-muted);
}

.study-tab.is-active {
  border-bottom-color: var(--ld-accent);
}

.study-tab.is-active .study-tab-text {
  font-weight: 700;
  color: var(--ld-ink);
}

.study-list {
  margin-top: 2px;
}

.study-group {
  margin-top: 12px;
}

.study-group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 10px;
  background-color: var(--ld-bg-alt);
  border-bottom: 1px solid var(--ld-line);
}

.study-group-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--ld-text-soft);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.study-group-count {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--ld-muted);
}

.study-group-caret {
  flex-shrink: 0;
  width: 12px;
  text-align: center;
  font-size: 11px;
  line-height: 1;
  color: var(--ld-muted);
}

.study-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px;
  background-color: var(--ld-panel);
  border-bottom: 1px solid var(--ld-line);
}

.study-mark {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin-top: 2px;
  background-color: transparent;
  border: 2px solid var(--ld-accent-2);
  border-radius: 50%;
}

.study-mark.is-check {
  border-color: var(--ld-accent-2);
}

.study-mark.is-check.is-pending {
  background-color: var(--ld-accent);
  border-color: var(--ld-accent);
}

.study-mark.is-check.is-partial {
  border-color: var(--ld-accent);
}

.study-mark.is-pie {
  border-color: var(--ld-success);
}

.study-mark.is-pie.is-soon {
  border-color: var(--ld-warn);
}

.study-mark.is-pie.is-due {
  background: transparent;
  border-color: var(--ld-danger);
}

.study-mark-check {
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  color: var(--ld-on-accent);
}

.study-mark-dash {
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  color: var(--ld-accent);
}

.card-main {
  flex: 1;
  min-width: 0;
}

.card-front {
  display: block;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.45;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.card-back {
  display: -webkit-box;
  margin-top: 3px;
  overflow: hidden;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--ld-muted);
  word-break: break-word;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.card-meta {
  display: block;
  margin-top: 4px;
  font-size: 9.5px;
  line-height: 1.4;
  color: var(--ld-muted);
}

.card-meta.is-today {
  font-weight: 600;
  color: var(--ld-danger-text);
}

.card-meta.is-out {
  color: var(--ld-faint);
}

.study-chevron {
  flex-shrink: 0;
  width: 18px;
  margin-top: 2px;
  text-align: center;
  font-size: 17px;
  line-height: 1;
  color: var(--ld-faint);
}

.clear-filter {
  display: block;
  margin-top: 6px;
  font-size: 11px;
  color: var(--ld-accent);
}

.study-tools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.study-tool {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 38px;
  font-size: 12px;
  color: var(--ld-text);
  background-color: var(--ld-panel);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.study-quota-text {
  flex: 1;
  min-width: 0;
  text-align: right;
  font-size: 11px;
  color: var(--ld-accent-deep);
}

.study-bottom :deep(.pixel-btn) {
  margin-top: 8px;
}

.quota-modal-text {
  display: block;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--ld-text);
}

.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 70;
  background-color: var(--ld-mask);
}

.sheet {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 80;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 12px 16px calc(16px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
}

.sheet-item {
  display: flex;
  align-items: center;
  padding: 12px 4px;
  border-bottom: 1px dashed var(--ld-line);
}

.sheet-item:last-child {
  border-bottom: 0;
}

.sheet-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  margin-right: 12px;
  font-size: 20px;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.sheet-icon.is-danger {
  color: var(--ld-danger-text);
  background-color: var(--ld-danger-soft);
  border-color: var(--ld-danger);
}

.sheet-copy {
  display: flex;
  flex-direction: column;
}

.sheet-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-ink);
}

.sheet-title.is-danger {
  color: var(--ld-danger-text);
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

.pie-sheet {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 80;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 12px 18px calc(18px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
}

.pie-handle {
  width: 36px;
  height: 4px;
  margin: 0 auto 14px;
  background-color: var(--ld-line);
  border-radius: 999px;
}

.pie-title {
  display: block;
  text-align: center;
  font-size: 17px;
  font-weight: 700;
  color: var(--ld-ink);
}

.pie-desc {
  display: block;
  margin-top: 8px;
  text-align: center;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ld-text-soft);
}

.pie-legend {
  margin: 14px 0 16px;
}

.pie-legend-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ld-text);
}

.pie-sample {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  border-radius: 50%;
}

.pie-sample.is-far {
  background: conic-gradient(var(--ld-success) 0 75%, var(--ld-panel) 75% 100%);
  border: 2px solid var(--ld-success);
}

.pie-sample.is-soon {
  background: conic-gradient(var(--ld-warn) 0 25%, var(--ld-panel) 25% 100%);
  border: 2px solid var(--ld-warn);
}

.pie-sample.is-due {
  border: 2px solid var(--ld-danger);
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}
</style>
