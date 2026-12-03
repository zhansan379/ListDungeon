<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { useCardSelection } from '@/composables/useCardSelection';
import { usePageTheme } from '@/composables/usePageTheme';
import type { NewCardCandidate } from '@/data/services/reviewQueue';
import { useReviewStore } from '@/stores/review';
import { useUiModeStore } from '@/stores/uiMode';
import { plainFlashcardText } from '@/utils/flashcardMarkdown';

const theme = usePageTheme();
const review = useReviewStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { candidates, remainingSlots, queue, deckName, deckId, error } =
  storeToRefs(review);

const {
  selectedIds,
  selectedSet,
  groupOpen,
  toggleGroup,
  toggleId,
  toggleGroupItems,
  fill,
} = useCardSelection<NewCardCandidate>({
  items: () => candidates.value,
  limit: () => remainingSlots.value,
  allowOverLimit: false,
  onOverLimit: () =>
    uni.showToast({ title: t('review.pickFull'), icon: 'none' }),
  onEmpty: () => uni.showToast({ title: t('review.pickNoMore'), icon: 'none' }),
});

const fillMode = ref<'order' | 'random'>('order');
const loading = ref(true);
const submitting = ref(false);

interface PickGroup {
  key: string;
  label: string;
  items: NewCardCandidate[];
}

const groups = computed<PickGroup[]>(() => {
  const map = new Map<string, PickGroup>();
  for (const item of candidates.value) {
    const chapter = item.chapterName ?? t('skill.study.ungrouped');
    const label = deckId.value ? chapter : `${item.deckName} / ${chapter}`;
    const group = map.get(label);
    if (group) group.items.push(item);
    else map.set(label, { key: label, label, items: [item] });
  }
  return [...map.values()];
});

const deckLabel = computed(() => deckName.value || ui.labels.allDecks);

const dueCount = computed(
  () => queue.value.filter((item) => !item.isNew).length,
);

const subtitle = computed(() => {
  if (dueCount.value > 0) {
    return t('review.pickDueSubtitle', {
      deck: deckLabel.value,
      count: dueCount.value,
    });
  }
  return t('review.pickNewSubtitle', { deck: deckLabel.value });
});

const backLabel = computed(() => deckName.value || t('review.pickBack'));

function groupAllSelected(group: PickGroup): boolean {
  return group.items.every((item) => selectedSet.value.has(item.card.id));
}

function togglePick(cardId: string): void {
  toggleId(cardId);
}

function toggleGroupAll(group: PickGroup): void {
  toggleGroupItems(group.items);
}

function fillSlots(mode: 'order' | 'random'): void {
  fillMode.value = mode;
  fill(mode);
}

async function loadCandidates(): Promise<void> {
  loading.value = true;
  await review.loadCandidates();
  loading.value = false;
}

async function joinSelected(): Promise<void> {
  if (submitting.value) return;
  showOverModal.value = false;
  submitting.value = true;
  try {
    const added = await review.appendNewCards(selectedIds.value);
    if (added > 0) {
      uni.navigateBack({
        complete: () => {
          uni.showToast({
            title: t('review.pickAdded', { count: added }),
            icon: 'none',
          });
        },
      });
    }
  } finally {
    submitting.value = false;
  }
}

function confirmPick(): void {
  if (submitting.value || selectedIds.value.length === 0) return;
  void joinSelected();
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
      <view class="back" @click="goBack">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ backLabel }}</text>
      </view>
    </view>

    <text class="ld-title">{{ t('review.pickTitle') }}</text>
    <text class="pick-sub">{{ subtitle }}</text>

    <view class="pick-summary">
      <view class="pick-stat">
        <text class="pick-num">{{ candidates.length }}</text>
        <text class="pick-label">{{ t('review.pickUnlearned') }}</text>
      </view>
      <view class="pick-stat is-picked">
        <text class="pick-num">{{ selectedIds.length }}</text>
        <text class="pick-label">{{ t('review.pickSelected') }}</text>
      </view>
      <view class="pick-stat is-slots">
        <text class="pick-num">{{ remainingSlots }}</text>
        <text class="pick-label">{{ t('review.pickSlots') }}</text>
      </view>
    </view>

    <view v-if="loading" class="empty">{{ t('common.loading') }}</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="loadCandidates">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-else-if="candidates.length === 0" class="empty">
      {{ t('review.pickEmpty') }}
    </view>

    <view v-else class="pick-list">
      <view v-for="group in groups" :key="group.key" class="pick-chapter">
        <view class="pick-chapter-head" @click="toggleGroup(group.key)">
          <ThemeIcon
            class="caret"
            :name="groupOpen(group.key) ? 'chevron-down' : 'chevron-right'"
            :glyph="groupOpen(group.key) ? '⌄' : '›'"
            :size="14"
            tone="muted"
          />
          <text class="pick-chapter-name">{{ group.label }}</text>
          <text class="pick-count">{{ group.items.length }}</text>
          <text class="select-all" @click.stop="toggleGroupAll(group)">
            {{
              groupAllSelected(group)
                ? t('components.cancelAll')
                : t('components.selectAll')
            }}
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
              <ThemeIcon
                v-if="selectedSet.has(item.card.id)"
                name="check"
                glyph="✓"
                :size="12"
                tone="on-accent"
              />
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
        <text class="pick-tool-label">{{ t('review.pickFillSlots') }}</text>
        <view
          class="pick-chip"
          :class="{ 'is-active': fillMode === 'order' }"
          @click="fillSlots('order')"
          >{{ t('review.pickOrder') }}</view
        >
        <view
          class="pick-chip"
          :class="{ 'is-active': fillMode === 'random' }"
          @click="fillSlots('random')"
          >{{ t('review.pickRandom') }}</view
        >
        <text class="pick-tally">{{
          t('review.pickTally', {
            selected: selectedIds.length,
            limit: remainingSlots,
          })
        }}</text>
      </view>
      <PixelButton
        :disabled="selectedIds.length === 0 || submitting"
        block
        @click="confirmPick"
        >{{ t('review.pickJoin', { count: selectedIds.length }) }}</PixelButton
      >
    </view>
  </view>
</template>

<style scoped>
.back {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.pick-page {
  padding-bottom: 132px;
}

.pick-sub {
  display: block;
  margin-top: 4px;
  font-size: var(--ld-fs-caption);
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
  font-size: var(--ld-fs-number);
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
  font-size: var(--ld-fs-micro);
  line-height: 1.4;
  color: var(--ld-muted);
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
  font-size: var(--ld-fs-note);
  line-height: 1;
  color: var(--ld-muted);
}

.pick-chapter-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-body-sm);
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.pick-count {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.select-all {
  padding: 0 2px 0 6px;
  font-size: var(--ld-fs-note);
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
  font-size: var(--ld-fs-note);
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
  font-size: var(--ld-fs-caption);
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
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.pick-chip {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 25px;
  padding: 0 10px;
  font-size: var(--ld-fs-micro);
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
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.pick-tally-num {
  font-weight: 700;
  color: var(--ld-accent-dark);
}
</style>
