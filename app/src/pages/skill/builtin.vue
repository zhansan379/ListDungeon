<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import PixelButton from '@/components/pixel/PixelButton.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { useBuiltinDeckActions } from '@/composables/useBuiltinDeckActions';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  BUILTIN_CATEGORIES,
  type BuiltinCard,
  type BuiltinDeck,
} from '@/data/builtinDecks';
import { loadBuiltinDecks } from '@/data/builtinDecksLoader';
import { messageOf } from '@/utils/error';
import { navigateBackOr } from '@/utils/navigation';
import { useUiModeStore } from '@/stores/uiMode';

const theme = usePageTheme();
const ui = useUiModeStore();
const { t } = useI18n();
const deckId = ref('');

/** 内置题库按需读取，不随启动包一起解析。 */
const deck = ref<BuiltinDeck | null>(null);
const loading = ref(true);
const loadError = ref('');

async function loadDeck(): Promise<void> {
  if (!deckId.value) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const decks = await loadBuiltinDecks();
    deck.value = decks.find((item) => item.id === deckId.value) ?? null;
  } catch (errorValue) {
    loadError.value = messageOf(errorValue);
  } finally {
    loading.value = false;
  }
}

const {
  adding,
  updating,
  existingId,
  existingVersion,
  refreshExisting,
  addDeck,
  addCopy,
  updateDeck,
} = useBuiltinDeckActions(() => deck.value);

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

function openExisting(): void {
  if (!existingId.value) return;
  uni.navigateTo({ url: `/pages/skill/study?deckId=${existingId.value}` });
}

onLoad((options) => {
  deckId.value = typeof options?.deckId === 'string' ? options.deckId : '';
  // 题库是异步读的：onShow 早于读取完成，等 deck 就位后再查一次是否已添加。
  void loadDeck().then(() => refreshExisting());
});

onShow(() => {
  void refreshExisting();
});
</script>

<template>
  <view class="ld-page builtin-page has-fixed-bar" :class="theme.themeClass">
    <view class="ld-appbar">
      <ThemeIcon
        class="ld-appbar-back"
        name="arrow-left"
        glyph="‹"
        :size="20"
        @click="goBack"
      />
      <text class="ld-appbar-title">{{
        deck?.name ?? ui.labels.builtinDeck
      }}</text>
      <view class="ld-appbar-actions">
        <text class="builtin-badge">{{ t('skill.builtin.builtin') }}</text>
      </view>
    </view>

    <view v-if="loading" class="empty">{{ t('common.loading') }}</view>
    <view v-else-if="loadError" class="empty">{{
      t('common.loadFailed')
    }}</view>
    <view v-else-if="!deck" class="empty">{{ ui.labels.deckMissing }}</view>

    <template v-else>
      <view class="builtin-head">
        <text v-if="categoryLabel" class="builtin-tag">{{
          categoryLabel
        }}</text>
        <text class="builtin-desc">{{ deck.description }}</text>

        <view class="builtin-stats">
          <view v-if="deck.stars" class="builtin-stat">
            <text class="builtin-stat-num">{{ deck.stars }}</text>
            <text class="builtin-stat-label">{{
              t('skill.builtin.favorites')
            }}</text>
          </view>
          <view v-if="chapterCount > 0" class="builtin-stat">
            <text class="builtin-stat-num">{{ chapterCount }}</text>
            <text class="builtin-stat-label">{{
              t('skill.builtin.chapters')
            }}</text>
          </view>
          <view class="builtin-stat">
            <text class="builtin-stat-num">{{ deck.cards.length }}</text>
            <text class="builtin-stat-label">{{
              t('skill.builtin.cards')
            }}</text>
          </view>
        </view>
      </view>

      <view
        v-for="section in sections"
        :key="section.key"
        class="builtin-section"
      >
        <view class="builtin-section-head">
          <view class="builtin-check">
            <ThemeIcon name="check" glyph="✓" :size="11" tone="on-accent" />
          </view>
          <text class="builtin-section-name">{{
            section.name || t('skill.builtin.allCards')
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
          <ThemeIcon
            class="builtin-chevron"
            name="chevron-right"
            glyph="›"
            :size="18"
            tone="muted"
          />
        </view>
      </view>
    </template>

    <view v-if="deck" class="bottom-bar builtin-bottom">
      <text class="builtin-status">{{
        added ? t('skill.builtin.added') : t('skill.builtin.notAdded')
      }}</text>
      <view v-if="added" class="builtin-button-row">
        <PixelButton block @click="openExisting">{{
          t('skill.builtin.open')
        }}</PixelButton>
        <PixelButton
          variant="ghost"
          block
          :disabled="adding"
          @click="addCopy"
          >{{ ui.labels.newCopy }}</PixelButton
        >
      </view>
      <PixelButton v-else :disabled="adding" block @click="addDeck">{{
        adding ? t('skill.builtin.adding') : t('skill.builtin.add')
      }}</PixelButton>
      <text
        v-if="added && updateAvailable"
        class="builtin-update"
        @click="updateDeck"
        >{{
          updating
            ? t('skill.builtin.updating')
            : t('skill.builtin.updateBuiltin')
        }}</text
      >
    </view>
  </view>
</template>

<style scoped>
.builtin-page {
  padding-bottom: 140px;
}

.builtin-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  font-size: var(--ld-fs-micro);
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
  font-size: var(--ld-fs-micro);
  font-weight: 600;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.builtin-desc {
  display: block;
  margin-top: 10px;
  font-size: var(--ld-fs-body-sm);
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
  font-size: var(--ld-fs-number);
  line-height: 1.2;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.builtin-stat-label {
  display: block;
  margin-top: 2px;
  font-size: var(--ld-fs-micro);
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
  font-size: var(--ld-fs-micro);
  line-height: 1;
  color: var(--ld-muted);
  border: 1.5px solid var(--ld-muted);
  border-radius: 50%;
}

.builtin-section-name {
  flex: 1;
  min-width: 0;
  font-size: var(--ld-fs-caption);
  color: var(--ld-text-soft);
}

.builtin-section-count {
  flex-shrink: 0;
  font-size: var(--ld-fs-micro);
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
  font-size: var(--ld-fs-body-sm);
  line-height: 1.45;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.builtin-chevron {
  flex-shrink: 0;
  width: 18px;
  text-align: center;
  font-size: var(--ld-fs-icon-xs);
  line-height: 1;
  color: var(--ld-faint);
}

.builtin-status {
  display: block;
  margin-bottom: 6px;
  text-align: center;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.builtin-button-row {
  display: flex;
  gap: 8px;
}

.builtin-update {
  display: block;
  margin-top: 8px;
  text-align: center;
  font-size: var(--ld-fs-note);
  color: var(--ld-accent-deep);
}

.builtin-bottom {
  bottom: 0;
  z-index: 60;
}
</style>
