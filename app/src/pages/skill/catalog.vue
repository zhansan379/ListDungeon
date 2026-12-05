<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { usePageTheme } from '@/composables/usePageTheme';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { BUILTIN_CATEGORIES, type BuiltinDeck } from '@/data/builtinDecks';
import { loadBuiltinDecks } from '@/data/builtinDecksLoader';
import { useSkillStore } from '@/stores/skill';
import { useUiModeStore } from '@/stores/uiMode';
import { messageOf } from '@/utils/error';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const skill = useSkillStore();
const ui = useUiModeStore();
const { t } = useI18n();
const query = ref('');
const activeCategory = ref('all');
const activeSub = ref('all');
const addingId = ref('');
const addedIds = ref<string[]>([]);
/** 内置题库不再打进启动包，进入本页时才从 static 读取。 */
const decks = ref<BuiltinDeck[]>([]);
const decksLoading = ref(true);
const decksError = ref('');

const categories = BUILTIN_CATEGORIES;
const currentCategory = computed(
  () =>
    categories.find((item) => item.key === activeCategory.value) ??
    categories[0],
);
const subs = computed(() => currentCategory.value?.subs ?? []);

const filteredDecks = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  return decks.value.filter((deck) => {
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
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

async function addDeck(item: BuiltinDeck): Promise<void> {
  if (addingId.value) return;

  if (addedIds.value.includes(item.id)) {
    const summary = skill.decks.find(
      (entry) => entry.deck.builtin_id === item.id,
    );
    if (summary) {
      uni.navigateTo({ url: `/pages/skill/study?deckId=${summary.deck.id}` });
    }
    return;
  }

  addingId.value = item.id;
  try {
    const id = await skill.addBuiltinDeck(item);
    if (!id) {
      uni.showToast({ title: t('skill.catalog.addFailed'), icon: 'none' });
      return;
    }
    addedIds.value = [...addedIds.value, item.id];
    uni.showToast({ title: ui.labels.addedDeck, icon: 'none' });
  } finally {
    addingId.value = '';
  }
}

function openBuiltin(item: BuiltinDeck): void {
  uni.navigateTo({ url: `/pages/skill/builtin?deckId=${item.id}` });
}

async function loadDecks(): Promise<void> {
  decksLoading.value = true;
  decksError.value = '';
  try {
    decks.value = await loadBuiltinDecks();
  } catch (errorValue) {
    decksError.value = messageOf(errorValue);
  } finally {
    decksLoading.value = false;
  }
}

onShow(() => {
  void (async () => {
    await loadDecks();
    await skill.loadDecks();
    const sourceIds = new Set(
      skill.decks
        .map((entry) => entry.deck.builtin_id)
        .filter((id): id is string => Boolean(id)),
    );
    addedIds.value = decks.value
      .filter((item) => sourceIds.has(item.id))
      .map((item) => item.id);
  })();
});
</script>

<template>
  <view class="ld-page catalog-page" :class="theme.themeClass">
    <view class="top-line">
      <view class="back" @click="goBack">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ ui.labels.deckLibrary }}</text>
      </view>
    </view>

    <text class="ld-title">{{ ui.labels.builtinDeck }}</text>

    <input
      v-model="query"
      class="search-input"
      :placeholder="ui.labels.searchBuiltinDecks"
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

    <view v-if="subs.length > 1" class="sub-row">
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
      <view
        v-for="item in filteredDecks"
        :key="item.id"
        class="catalog-row"
        @click="openBuiltin(item)"
      >
        <view class="catalog-icon">
          <ThemeIcon name="list" glyph="▤" :size="18" />
        </view>
        <view class="catalog-main">
          <text class="catalog-title">{{ item.name }}</text>
          <text class="catalog-desc">{{ item.description }}</text>
          <view class="catalog-meta">
            <view v-if="item.stars" class="catalog-stars">
              <ThemeIcon name="star" glyph="★" :size="11" />
              <text>{{ item.stars }}</text>
            </view>
            <text>{{
              t('skill.catalog.cardsCount', { count: item.cards.length })
            }}</text>
          </view>
        </view>
        <view
          class="catalog-add"
          :class="{ 'is-added': addedIds.includes(item.id) }"
          @click.stop="addDeck(item)"
        >
          <ThemeIcon
            v-if="addedIds.includes(item.id)"
            name="check"
            glyph="✓"
            :size="14"
            tone="current"
          />
          <ThemeIcon
            v-else-if="addingId === item.id"
            name="more"
            glyph="…"
            :size="14"
            tone="current"
          />
          <ThemeIcon v-else name="plus" glyph="＋" :size="14" tone="current" />
        </view>
      </view>

      <view v-if="decksLoading" class="empty">
        {{ t('common.loading') }}
      </view>
      <view v-else-if="decksError" class="empty" @click="loadDecks">
        {{ t('common.loadFailed') }}
      </view>
      <view v-else-if="filteredDecks.length === 0" class="empty">
        {{ ui.labels.noBuiltinMatch }}
      </view>
    </view>
  </view>
</template>

<style scoped>
.back {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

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
  font-size: var(--ld-fs-caption);
  color: var(--ld-ink);
  box-sizing: border-box;
}

.search-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: var(--ld-fs-caption);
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
  font-size: var(--ld-fs-body-sm);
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
  font-size: var(--ld-fs-note);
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
  font-size: var(--ld-fs-icon-sm);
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
  font-size: var(--ld-fs-body);
  font-weight: 700;
  line-height: 1.4;
  color: var(--ld-ink);
  word-break: break-word;
}

.catalog-desc {
  display: -webkit-box;
  margin-top: 3px;
  overflow: hidden;
  font-size: var(--ld-fs-note);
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
  font-size: var(--ld-fs-micro);
  color: var(--ld-faint);
}

.catalog-stars {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.catalog-add {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  font-size: var(--ld-fs-icon-xs);
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.catalog-add.is-added {
  color: var(--ld-faint);
  background-color: var(--ld-bg-alt);
  border-color: var(--ld-line);
}
</style>
