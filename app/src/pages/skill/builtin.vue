<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  BUILTIN_CATEGORIES,
  BUILTIN_DECKS,
  type BuiltinCard,
  type BuiltinDeck,
} from '@/data/builtinDecks';
import { useSkillStore } from '@/stores/skill';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const skill = useSkillStore();
const { decks } = storeToRefs(skill);
const deckId = ref('');
const adding = ref(false);
const updating = ref(false);
const existingId = ref('');
const existingVersion = ref(0);

const deck = computed<BuiltinDeck | null>(
  () => BUILTIN_DECKS.find((item) => item.id === deckId.value) ?? null,
);

interface BuiltinSection {
  key: string;
  name: string;
  items: Array<{ card: BuiltinCard; index: number }>;
}

/** 按 card.chapter 分组；没有章节的牌组退化成单个「全部卡片」分区。 */
const sections = computed<BuiltinSection[]>(() => {
  const item = deck.value;
  if (!item) return [];
  const groups: BuiltinSection[] = [];
  const byName = new Map<string, BuiltinSection>();
  item.cards.forEach((card, index) => {
    const name = card.chapter?.trim() ?? '';
    const key = name || '__all';
    let group = byName.get(key);
    if (!group) {
      group = { key, name, items: [] };
      byName.set(key, group);
      groups.push(group);
    }
    group.items.push({ card, index });
  });
  return groups;
});

const chapterCount = computed(
  () => sections.value.filter((section) => section.name).length,
);

const added = computed(() => existingId.value !== '');

const updateAvailable = computed(() => {
  const item = deck.value;
  return Boolean(
    item && added.value && existingVersion.value < (item.version ?? 1),
  );
});

const categoryLabel = computed(() => {
  const item = deck.value;
  if (!item) return '';
  const category = BUILTIN_CATEGORIES.find(
    (entry) => entry.key === item.category,
  );
  const sub = category?.subs.find((entry) => entry.key === item.subcategory);
  return sub && sub.key !== 'all' ? sub.label : (category?.label ?? '');
});

function goBack(): void {
  navigateBackOr({ url: '/pages/skill/catalog' });
}

function openCard(index: number): void {
  if (!deck.value) return;
  uni.navigateTo({
    url: `/pages/skill/preview?builtinDeckId=${deck.value.id}&cardIndex=${index}`,
  });
}

async function refreshExisting(): Promise<void> {
  const item = deck.value;
  if (!item) {
    existingId.value = '';
    existingVersion.value = 0;
    return;
  }
  const id = await skill.findBuiltinDeckId(item);
  existingId.value = id ?? '';
  if (!id) {
    existingVersion.value = 0;
    return;
  }
  await skill.loadDecks();
  const summary = decks.value.find((entry) => entry.deck.id === id);
  existingVersion.value = summary?.deck.builtin_version ?? 0;
}

async function addDeck(): Promise<void> {
  if (!deck.value || adding.value || added.value) return;
  adding.value = true;
  try {
    const id = await skill.addBuiltinDeck(deck.value);
    if (id) {
      existingId.value = id;
      await refreshExisting();
      uni.showToast({ title: '已添加技能系', icon: 'none' });
    } else {
      uni.showToast({ title: '添加失败', icon: 'none' });
    }
  } finally {
    adding.value = false;
  }
}

function openExisting(): void {
  if (!existingId.value) return;
  uni.navigateTo({ url: `/pages/skill/study?deckId=${existingId.value}` });
}

async function addCopy(): Promise<void> {
  if (!deck.value || adding.value) return;
  adding.value = true;
  try {
    const id = await skill.addBuiltinDeck(deck.value, { allowDuplicate: true });
    if (id) {
      await skill.loadDecks();
      uni.showToast({ title: '已添加副本', icon: 'none' });
    } else {
      uni.showToast({ title: '添加失败', icon: 'none' });
    }
  } finally {
    adding.value = false;
  }
}

async function updateDeck(): Promise<void> {
  if (!deck.value || !existingId.value || updating.value) return;
  updating.value = true;
  try {
    const ok = await skill.syncBuiltinDeck(existingId.value, deck.value);
    if (ok) {
      await refreshExisting();
      uni.showToast({ title: '已更新内置内容', icon: 'none' });
    } else {
      uni.showToast({ title: '更新失败', icon: 'none' });
    }
  } finally {
    updating.value = false;
  }
}

onLoad((options) => {
  deckId.value = typeof options?.deckId === 'string' ? options.deckId : '';
});

onShow(() => {
  void refreshExisting();
});
</script>

<template>
  <view class="ld-page builtin-page has-fixed-bar" :class="theme.themeClass">
    <view class="builtin-top">
      <text class="back" @click="goBack">‹</text>
      <text class="builtin-title">{{ deck?.name ?? '内置技能系' }}</text>
      <text class="builtin-badge">内置</text>
    </view>

    <view v-if="!deck" class="empty">没有找到这个内置技能系。</view>

    <template v-else>
      <view class="builtin-head">
        <text v-if="categoryLabel" class="builtin-tag">{{
          categoryLabel
        }}</text>
        <text class="builtin-desc">{{ deck.description }}</text>

        <view class="builtin-stats">
          <view v-if="deck.stars" class="builtin-stat">
            <text class="builtin-stat-num">{{ deck.stars }}</text>
            <text class="builtin-stat-label">收藏数</text>
          </view>
          <view v-if="chapterCount > 0" class="builtin-stat">
            <text class="builtin-stat-num">{{ chapterCount }}</text>
            <text class="builtin-stat-label">章节</text>
          </view>
          <view class="builtin-stat">
            <text class="builtin-stat-num">{{ deck.cards.length }}</text>
            <text class="builtin-stat-label">卡片数</text>
          </view>
        </view>
      </view>

      <view
        v-for="section in sections"
        :key="section.key"
        class="builtin-section"
      >
        <view class="builtin-section-head">
          <view class="builtin-check">✓</view>
          <text class="builtin-section-name">{{
            section.name || '全部卡片'
          }}</text>
          <text class="builtin-section-count">{{ section.items.length }}</text>
        </view>

        <view
          v-for="entry in section.items"
          :key="entry.index"
          class="builtin-card"
          @click="openCard(entry.index)"
        >
          <text class="builtin-card-text">{{ entry.card.front }}</text>
          <text class="builtin-chevron">›</text>
        </view>
      </view>
    </template>

    <view v-if="deck" class="bottom-bar builtin-bottom">
      <text class="builtin-status">{{ added ? '已添加' : '未添加' }}</text>
      <view v-if="added" class="builtin-button-row">
        <PixelButton block @click="openExisting">打开</PixelButton>
        <PixelButton variant="ghost" block :disabled="adding" @click="addCopy"
          >新建副本</PixelButton
        >
      </view>
      <PixelButton v-else :disabled="adding" block @click="addDeck">{{
        adding ? '添加中…' : '添加'
      }}</PixelButton>
      <text
        v-if="added && updateAvailable"
        class="builtin-update"
        @click="updateDeck"
        >{{ updating ? '更新中…' : '更新内置内容' }}</text
      >
    </view>
  </view>
</template>

<style scoped>
.builtin-page {
  padding-bottom: 140px;
}

.builtin-top {
  position: relative;
  display: flex;
  align-items: center;
  height: 44px;
}

.builtin-top .back {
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

.builtin-title {
  position: absolute;
  left: 50%;
  max-width: 58%;
  overflow: hidden;
  transform: translateX(-50%);
  font-size: 16px;
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.builtin-badge {
  flex-shrink: 0;
  margin-left: auto;
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 700;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.builtin-head {
  margin-top: 8px;
  padding: 14px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.builtin-tag {
  display: inline-block;
  padding: 1px 7px;
  font-size: 10px;
  font-weight: 600;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.builtin-desc {
  display: block;
  margin-top: 10px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ld-text);
}

.builtin-stats {
  display: flex;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--ld-line);
}

.builtin-stat {
  flex: 1;
  text-align: center;
  border-left: 1px dashed var(--ld-line);
}

.builtin-stat:first-child {
  border-left: 0;
}

.builtin-stat-num {
  display: block;
  font-size: 18px;
  line-height: 1.2;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.builtin-stat-label {
  display: block;
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--ld-muted);
}

.builtin-section {
  margin-top: 14px;
}

.builtin-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 10px;
  background-color: var(--ld-bg-alt);
  border-bottom: 1px solid var(--ld-line);
}

.builtin-check {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  font-size: 10px;
  line-height: 1;
  color: var(--ld-muted);
  border: 1.5px solid var(--ld-muted);
  border-radius: 50%;
}

.builtin-section-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--ld-text-soft);
}

.builtin-section-count {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--ld-muted);
}

.builtin-card {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  padding: 9px 12px;
  background-color: var(--ld-panel);
  border-bottom: 1px solid var(--ld-line);
}

.builtin-card-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.builtin-chevron {
  flex-shrink: 0;
  width: 18px;
  text-align: center;
  font-size: 17px;
  line-height: 1;
  color: var(--ld-faint);
}

.builtin-status {
  display: block;
  margin-bottom: 6px;
  text-align: center;
  font-size: 10px;
  color: var(--ld-muted);
}

.builtin-button-row {
  display: flex;
  gap: 8px;
}

.builtin-button-row > * {
  flex: 1;
}

.builtin-update {
  display: block;
  margin-top: 8px;
  text-align: center;
  font-size: 11px;
  color: var(--ld-accent-deep);
}

.builtin-bottom {
  bottom: 0;
  z-index: 60;
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}
</style>
