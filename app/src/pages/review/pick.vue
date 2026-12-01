<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import type { NewCardCandidate } from '@/data/services/reviewQueue';
import { useReviewStore } from '@/stores/review';
import { plainFlashcardText } from '@/utils/flashcardMarkdown';

const theme = usePageTheme();
const review = useReviewStore();
const {
  candidates,
  remainingSlots,
  roundLimit,
  queue,
  deckName,
  deckId,
  error,
} = storeToRefs(review);

const selectedIds = ref<string[]>([]);
const openGroups = ref<Record<string, boolean>>({});
const fillMode = ref<'order' | 'random'>('order');
const loading = ref(true);
const submitting = ref(false);

const selectedSet = computed(() => new Set(selectedIds.value));

interface PickGroup {
  key: string;
  label: string;
  items: NewCardCandidate[];
}

const groups = computed<PickGroup[]>(() => {
  const map = new Map<string, PickGroup>();
  for (const item of candidates.value) {
    const chapter = item.chapterName ?? '未分组';
    const label = deckId.value ? chapter : `${item.deckName} / ${chapter}`;
    const group = map.get(label);
    if (group) group.items.push(item);
    else map.set(label, { key: label, label, items: [item] });
  }
  return [...map.values()];
});

const deckLabel = computed(() => deckName.value || '全部技能系');

const dueCount = computed(
  () => queue.value.filter((item) => !item.isNew).length,
);

const subtitle = computed(() => {
  if (dueCount.value > 0) {
    return `${deckLabel.value} · 到期 ${dueCount.value} 张已优先加入本轮`;
  }
  return `${deckLabel.value} · 从今天开始学几张新卡`;
});

const hint = computed(
  () =>
    `本轮上限 ${roundLimit.value} 张，已排入 ${queue.value.length} 张，最多还能选 ${remainingSlots.value} 张。`,
);

const backLabel = computed(() =>
  deckName.value ? `← ${deckName.value}` : '← 复习',
);

function groupOpen(key: string): boolean {
  return openGroups.value[key] ?? true;
}

function toggleGroup(key: string): void {
  openGroups.value = {
    ...openGroups.value,
    [key]: !groupOpen(key),
  };
}

function groupAllSelected(group: PickGroup): boolean {
  return group.items.every((item) => selectedSet.value.has(item.card.id));
}

function showLimitToast(): void {
  uni.showToast({
    title: `本轮最多还能选 ${remainingSlots.value} 张`,
    icon: 'none',
  });
}

function togglePick(cardId: string): void {
  const index = selectedIds.value.indexOf(cardId);
  if (index >= 0) {
    selectedIds.value.splice(index, 1);
    return;
  }
  if (selectedIds.value.length >= remainingSlots.value) {
    showLimitToast();
    return;
  }
  selectedIds.value.push(cardId);
}

function toggleGroupAll(group: PickGroup): void {
  const ids = group.items.map((item) => item.card.id);
  if (groupAllSelected(group)) {
    selectedIds.value = selectedIds.value.filter((id) => !ids.includes(id));
    return;
  }

  const missing = ids.filter((id) => !selectedSet.value.has(id));
  const room = remainingSlots.value - selectedIds.value.length;
  if (room <= 0) {
    showLimitToast();
    return;
  }
  if (missing.length > room) showLimitToast();
  selectedIds.value = [...selectedIds.value, ...missing.slice(0, room)];
}

function fillSlots(mode: 'order' | 'random'): void {
  fillMode.value = mode;
  const room = remainingSlots.value - selectedIds.value.length;
  if (room <= 0) {
    showLimitToast();
    return;
  }

  const pool = candidates.value
    .filter((item) => !selectedSet.value.has(item.card.id))
    .map((item) => item.card.id);
  if (pool.length === 0) {
    uni.showToast({ title: '没有更多未学卡片', icon: 'none' });
    return;
  }

  if (mode === 'random') {
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  selectedIds.value = [...selectedIds.value, ...pool.slice(0, room)];
}

async function loadCandidates(): Promise<void> {
  loading.value = true;
  await review.loadCandidates();
  loading.value = false;
}

async function confirmPick(): Promise<void> {
  if (submitting.value || selectedIds.value.length === 0) return;
  submitting.value = true;
  try {
    const added = await review.appendNewCards(selectedIds.value);
    if (added > 0) {
      uni.navigateBack({
        complete: () => {
          uni.showToast({ title: `加入 ${added} 张新卡`, icon: 'none' });
        },
      });
    }
  } finally {
    submitting.value = false;
  }
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/review/index' }),
  });
}

onLoad(() => {
  void loadCandidates();
});
</script>

<template>
  <view class="ld-page pick-page has-fixed-bar" :class="theme.themeClass">
    <view class="top-line">
      <text class="back" @click="goBack">{{ backLabel }}</text>
      <text class="skip" @click="goBack">跳过，只复习</text>
    </view>

    <text class="ld-title">选择新卡</text>
    <text class="pick-sub">{{ subtitle }}</text>

    <view class="pick-summary">
      <view class="pick-stat">
        <text class="pick-num">{{ candidates.length }}</text>
        <text class="pick-label">未学</text>
      </view>
      <view class="pick-stat is-picked">
        <text class="pick-num">{{ selectedIds.length }}</text>
        <text class="pick-label">已选</text>
      </view>
      <view class="pick-stat is-slots">
        <text class="pick-num">{{ remainingSlots }}</text>
        <text class="pick-label">最多可选</text>
      </view>
    </view>

    <view class="pick-hint">{{ hint }}</view>

    <view v-if="loading" class="empty">正在加载未学卡片…</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="loadCandidates">重试</PixelButton>
    </view>

    <view v-else-if="remainingSlots === 0" class="empty">
      本轮已满，先复习到期卡。
    </view>

    <view v-else-if="candidates.length === 0" class="empty">
      这个范围里没有未学卡片。
    </view>

    <view v-else class="pick-list">
      <view v-for="group in groups" :key="group.key" class="pick-chapter">
        <view class="pick-chapter-head" @click="toggleGroup(group.key)">
          <text class="caret">{{ groupOpen(group.key) ? '⌄' : '›' }}</text>
          <text class="pick-chapter-name">{{ group.label }}</text>
          <text class="pick-count">{{ group.items.length }}</text>
          <text class="select-all" @click.stop="toggleGroupAll(group)">
            {{ groupAllSelected(group) ? '取消' : '全选' }}
          </text>
        </view>

        <template v-if="groupOpen(group.key)">
          <view
            v-for="item in group.items"
            :key="item.card.id"
            class="pick-row"
            :class="{ 'is-picked': selectedSet.has(item.card.id) }"
            @click="togglePick(item.card.id)"
          >
            <view
              class="pick-check"
              :class="{ 'is-on': selectedSet.has(item.card.id) }"
            >
              <text v-if="selectedSet.has(item.card.id)">✓</text>
            </view>
            <text class="pick-text">{{
              plainFlashcardText(item.card.front)
            }}</text>
          </view>
        </template>
      </view>
    </view>

    <view class="bottom-bar pick-bottom">
      <view class="pick-tools">
        <text class="pick-tool-label">补满空位</text>
        <view
          class="pick-chip"
          :class="{ 'is-active': fillMode === 'order' }"
          @click="fillSlots('order')"
          >顺选</view
        >
        <view
          class="pick-chip"
          :class="{ 'is-active': fillMode === 'random' }"
          @click="fillSlots('random')"
          >随机</view
        >
        <text class="pick-tally"
          >已选 <text class="pick-tally-num">{{ selectedIds.length }}</text> /
          最多 {{ remainingSlots }}</text
        >
      </view>
      <PixelButton
        :disabled="selectedIds.length === 0 || submitting"
        block
        @click="confirmPick"
        >加入本轮 · {{ selectedIds.length }} 张</PixelButton
      >
    </view>
  </view>
</template>

<style scoped>
.pick-page {
  padding-bottom: 132px;
}

.skip {
  font-size: 11px;
  color: var(--ld-muted);
}

.pick-sub {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ld-text-soft);
}

.pick-summary {
  display: flex;
  margin-top: 14px;
  padding: 9px 0 8px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.pick-stat {
  flex: 1;
  text-align: center;
  border-left: 1px dashed var(--ld-line);
}

.pick-stat:first-child {
  border-left: 0;
}

.pick-num {
  display: block;
  font-size: 18px;
  line-height: 1.1;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.pick-stat.is-picked .pick-num {
  color: var(--ld-accent);
}

.pick-stat.is-slots .pick-num {
  color: var(--ld-warn-deep);
}

.pick-label {
  display: block;
  margin-top: 2px;
  font-size: 9px;
  line-height: 1.4;
  color: var(--ld-muted);
}

.pick-hint {
  margin-top: 10px;
  padding: 7px 10px;
  font-size: 10.5px;
  line-height: 1.6;
  color: var(--ld-text);
  background-color: var(--ld-bg-alt);
  border-left: 4px solid var(--ld-accent);
}

.pick-list {
  margin-top: 2px;
}

.pick-chapter {
  margin-top: 12px;
}

.pick-chapter-head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.caret {
  width: 12px;
  font-size: 11px;
  line-height: 1;
  color: var(--ld-muted);
}

.pick-chapter-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.pick-count {
  font-size: 10px;
  color: var(--ld-muted);
}

.select-all {
  padding: 0 2px 0 6px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ld-accent-deep);
}

.pick-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 2px;
  border-bottom: 1px dashed var(--ld-line);
}

.pick-row.is-picked {
  background-color: var(--ld-bg-alt);
}

.pick-check {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  font-size: 11px;
  line-height: 1;
  color: transparent;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow: inset -1px -1px 0 var(--ld-bevel-dark);
}

.pick-check.is-on {
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
}

.pick-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.pick-row.is-picked .pick-text {
  font-weight: 600;
}

.pick-bottom {
  bottom: 0;
  z-index: 60;
}

.pick-tools {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}

.pick-tool-label {
  margin-right: 2px;
  font-size: 9px;
  color: var(--ld-muted);
}

.pick-chip {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 25px;
  padding: 0 10px;
  font-size: 10px;
  color: var(--ld-text);
  background-color: var(--ld-panel);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.pick-chip.is-active {
  font-weight: 600;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
  box-shadow: inset 0 0 0 1px var(--ld-accent);
}

.pick-tally {
  margin-left: auto;
  font-size: 9.5px;
  color: var(--ld-muted);
}

.pick-tally-num {
  font-weight: 700;
  color: var(--ld-accent-dark);
}
</style>
