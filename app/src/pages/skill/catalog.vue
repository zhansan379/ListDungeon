<script setup lang="ts">
import { computed, ref } from 'vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { createCard, createDeck } from '@/data/commands/skillCommands';
import {
  BUILTIN_CATEGORIES,
  BUILTIN_DECKS,
  type BuiltinDeck,
} from '@/data/builtinDecks';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { useSkillStore } from '@/stores/skill';

const theme = usePageTheme();
const skill = useSkillStore();
const query = ref('');
const activeCategory = ref('all');
const activeSub = ref('all');
const addingId = ref('');
const addedIds = ref<string[]>([]);

const categories = BUILTIN_CATEGORIES;
const currentCategory = computed(
  () =>
    categories.find((item) => item.key === activeCategory.value) ??
    categories[0],
);
const subs = computed(() => currentCategory.value?.subs ?? []);

const filteredDecks = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  return BUILTIN_DECKS.filter((deck) => {
    if (
      activeCategory.value !== 'all' &&
      deck.category !== activeCategory.value
    ) {
      return false;
    }
    if (activeSub.value !== 'all' && deck.subcategory !== activeSub.value) {
      return false;
    }
    if (
      keyword &&
      !deck.name.toLowerCase().includes(keyword) &&
      !deck.description.toLowerCase().includes(keyword)
    ) {
      return false;
    }
    return true;
  });
});

function selectCategory(key: string): void {
  activeCategory.value = key;
  activeSub.value = 'all';
}

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

async function addDeck(item: BuiltinDeck): Promise<void> {
  if (addingId.value || addedIds.value.includes(item.id)) return;
  addingId.value = item.id;
  try {
    const db = await getDatabase();
    const deck = await createDeck(db, makeCommandContext(), {
      name: item.name,
    });
    for (const card of item.cards) {
      await createCard(db, makeCommandContext(), {
        deckId: deck.id,
        front: card.front,
        back: card.back,
      });
    }
    addedIds.value = [...addedIds.value, item.id];
    await skill.loadDecks();
    uni.showToast({ title: '已添加技能系', icon: 'none' });
    uni.navigateTo({ url: `/pages/skill/study?deckId=${deck.id}` });
  } catch {
    uni.showToast({ title: '添加失败', icon: 'none' });
  } finally {
    addingId.value = '';
  }
}
</script>

<template>
  <view class="ld-page catalog-page" :class="theme.themeClass">
    <view class="top-line">
      <text class="back" @click="goBack">← 技能库</text>
    </view>

    <text class="ld-title">内置技能系</text>

    <input
      v-model="query"
      class="search-input"
      placeholder="搜索内置技能系"
      :maxlength="40"
    />

    <scroll-view scroll-x class="cat-tabs" :show-scrollbar="false">
      <view
        v-for="category in categories"
        :key="category.key"
        class="cat-tab"
        :class="{ 'is-active': activeCategory === category.key }"
        @click="selectCategory(category.key)"
        >{{ category.label }}</view
      >
    </scroll-view>

    <view class="sub-row">
      <view
        v-for="sub in subs"
        :key="sub.key"
        class="sub-chip"
        :class="{ 'is-active': activeSub === sub.key }"
        @click="activeSub = sub.key"
        >{{ sub.label }}</view
      >
    </view>

    <view class="catalog-list">
      <view v-for="item in filteredDecks" :key="item.id" class="catalog-row">
        <view class="catalog-icon">▤</view>
        <view class="catalog-main">
          <text class="catalog-title">{{ item.name }}</text>
          <text class="catalog-desc">{{ item.description }}</text>
          <view class="catalog-meta">
            <text>★ {{ item.stars }}</text>
            <text>{{ item.cards.length }} 张</text>
          </view>
        </view>
        <view
          class="catalog-add"
          :class="{ 'is-added': addedIds.includes(item.id) }"
          @click="addDeck(item)"
        >
          <text
            :class="{
              'icon-plus-wide':
                !addedIds.includes(item.id) && addingId !== item.id,
            }"
            >{{
              addedIds.includes(item.id)
                ? '✓'
                : addingId === item.id
                  ? '…'
                  : '＋'
            }}</text
          >
        </view>
      </view>

      <view v-if="filteredDecks.length === 0" class="empty">
        没有匹配的内置技能系。
      </view>
    </view>
  </view>
</template>

<style scoped>
.catalog-page {
  padding-bottom: 40px;
}

.search-input {
  height: 40px;
  margin-top: 12px;
  padding: 0 11px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 12px;
  color: var(--ld-ink);
  box-sizing: border-box;
}

.search-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 12px;
  color: var(--ld-ink);
  background-color: transparent;
}

.cat-tabs {
  width: 100%;
  height: 42px;
  margin-top: 10px;
  white-space: nowrap;
  border-bottom: 1px solid var(--ld-line);
}

.cat-tab {
  display: inline-block;
  padding: 9px 13px;
  font-size: 13px;
  color: var(--ld-text-soft);
}

.cat-tab.is-active {
  color: var(--ld-accent-deep);
  font-weight: 700;
  border-bottom: 2px solid var(--ld-accent);
}

.sub-row {
  display: flex;
  flex-wrap: wrap;
  margin-top: 10px;
}

.sub-chip {
  padding: 4px 9px;
  margin: 0 6px 6px 0;
  font-size: 10.5px;
  color: var(--ld-text);
  background-color: var(--ld-panel);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.sub-chip.is-active {
  color: var(--ld-accent-deep);
  font-weight: 600;
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
}

.catalog-list {
  margin-top: 4px;
}

.catalog-row {
  display: flex;
  gap: 10px;
  padding: 12px 0;
  border-bottom: 1px dashed var(--ld-line);
}

.catalog-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  font-size: 18px;
  color: var(--ld-accent-deep);
  background-color: var(--ld-panel);
  border: 1px solid var(--ld-line);
}

.catalog-main {
  flex: 1;
  min-width: 0;
}

.catalog-title {
  display: block;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.4;
  color: var(--ld-ink);
  word-break: break-word;
}

.catalog-desc {
  display: -webkit-box;
  margin-top: 3px;
  overflow: hidden;
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--ld-muted);
  word-break: break-word;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.catalog-meta {
  display: flex;
  gap: 10px;
  margin-top: 4px;
  font-size: 9.5px;
  color: var(--ld-faint);
}

.catalog-add {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  font-size: 16px;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.catalog-add.is-added {
  color: var(--ld-faint);
  background-color: var(--ld-bg-alt);
  border-color: var(--ld-line);
}

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}
</style>
