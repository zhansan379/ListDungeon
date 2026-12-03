<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onHide, onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import ReviewCardStack from '@/components/review/ReviewCardStack.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import LevelUpDialog from '@/components/LevelUpDialog.vue';
import LdToast from '@/components/LdToast.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { getCardDetail } from '@/data/services/skillService';
import { getDatabase } from '@/platform/db';
import { useReviewPrefsStore } from '@/stores/reviewPrefs';
import { useReviewStore } from '@/stores/review';
import { useSkillStore } from '@/stores/skill';
import { useUiModeStore } from '@/stores/uiMode';
import { confirmModal } from '@/utils/confirm';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const review = useReviewStore();
const reviewPrefs = useReviewPrefsStore();
const skill = useSkillStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { decks } = storeToRefs(skill);
const { mode: reviewMode } = storeToRefs(reviewPrefs);

const showDeckSwitch = ref(false);
const showCardMenu = ref(false);
const showRatingMenu = ref(false);
const gestureLocked = ref(false);
const cardStack = ref<{ cancelGesture: () => void } | null>(null);

const {
  current,
  revealed,
  loading,
  busy,
  started,
  finished,
  empty,
  error,
  deckId,
  deckName,
  deckLevel,
  remainingSlots,
  limitReached,
  newQuotaReached,
  stats,
  toast,
  levelUp,
  progressLabel,
  previews,
  queue,
  index,
} = storeToRefs(review);

const nextCard = computed(() => queue.value[index.value + 1] ?? null);

function goBack(): void {
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

function goSkillLibrary(): void {
  uni.switchTab({ url: '/pages/skill/index' });
}

function openDeckSwitch(): void {
  if (decks.value.length === 0) {
    uni.showToast({ title: ui.labels.noDecks, icon: 'none' });
    return;
  }
  showDeckSwitch.value = true;
}

function selectDeck(deckId: string | undefined, name: string): void {
  void review.switchDeck(deckId, name);
}

const deckSwitchItems = computed<ActionSheetItem[]>(() => [
  { key: 'all', label: ui.labels.allDecks },
  ...decks.value.map((item) => ({
    key: item.deck.id,
    label: item.deck.name,
    meta: ui.showXp ? `Lv.${item.deckLevel.level}` : undefined,
  })),
]);

const deckSwitchSelected = computed(() => deckId.value || 'all');

function onDeckSwitchSelect(key: string): void {
  if (key === 'all') {
    selectDeck(undefined, '');
    return;
  }
  const item = decks.value.find((entry) => entry.deck.id === key);
  selectDeck(key, item?.deck.name ?? '');
}

const cardMenuItems = computed<ActionSheetItem[]>(() => {
  const items: ActionSheetItem[] = [
    {
      key: 'mode',
      label:
        reviewMode.value === 'gesture'
          ? t('review.toggleToButtons')
          : t('review.toggleToGesture'),
    },
  ];
  if (reviewMode.value === 'gesture') {
    items.push(
      revealed.value
        ? { key: 'rating', label: t('review.manualRating') }
        : { key: 'reveal', label: t('review.viewAnswer') },
    );
  }
  items.push(
    { key: 'edit', label: t('review.editCard') },
    { key: 'known', label: t('review.markKnown') },
    { key: 'skip', label: ui.labels.skipCard },
    { key: 'remove', label: t('review.removeStudy'), danger: true },
  );
  return items;
});

const ratingMenuItems = computed<ActionSheetItem[]>(() =>
  previews.value.map((preview) => ({
    key: preview.rating,
    label: `${preview.label} · ${preview.intervalText}`,
    meta: preview.xpText,
  })),
);

function onCardMenuSelect(key: string): void {
  if (key === 'mode') {
    showCardMenu.value = false;
    toggleReviewMode();
  } else if (key === 'rating') {
    showCardMenu.value = false;
    showRatingMenu.value = true;
  } else if (key === 'reveal') {
    showCardMenu.value = false;
    review.reveal();
  } else if (key === 'edit') menuEditCard();
  else if (key === 'known') menuMarkKnown();
  else if (key === 'skip') menuSkipCard();
  else if (key === 'remove') menuRemoveCard();
}

function onRatingMenuSelect(key: string): void {
  showRatingMenu.value = false;
  const preview = previews.value.find((item) => item.rating === key);
  if (preview) void review.rate(preview.rating);
}

function openEdit(): void {
  const item = current.value;
  if (!item) return;
  uni.navigateTo({
    url: `/pages/skill/card-edit?id=${item.card.id}`,
  });
}

async function refreshCurrentCard(): Promise<void> {
  const item = current.value;
  if (!item) return;
  try {
    const db = await getDatabase();
    const detail = await getCardDetail(db, item.card.id);
    if (!detail) return;
    item.card.front = detail.card.front;
    item.card.back = detail.card.back;
  } catch {
    // 返回复习页时刷新失败就保留旧内容
  }
}

function openPicker(): void {
  uni.navigateTo({ url: '/pages/review/pick' });
}

async function confirmMarkKnown(): Promise<void> {
  const ok = await confirmModal({
    title: t('review.knownTitle'),
    content: ui.labels.knownConfirm,
    confirmText: t('review.mark'),
  });
  if (ok) void review.markKnown();
}

async function confirmRemove(): Promise<void> {
  const ok = await confirmModal({
    title: t('review.removeTitle'),
    content: ui.labels.removeStudyMessage,
    confirmText: t('review.remove'),
  });
  if (ok) void review.removeFromStudy();
}

function openCardMenu(): void {
  if (!current.value || gestureLocked.value) return;
  showCardMenu.value = true;
}

function menuEditCard(): void {
  showCardMenu.value = false;
  openEdit();
}

function menuMarkKnown(): void {
  showCardMenu.value = false;
  void confirmMarkKnown();
}

function menuSkipCard(): void {
  showCardMenu.value = false;
  review.skip();
}

function menuRemoveCard(): void {
  showCardMenu.value = false;
  void confirmRemove();
}

function toggleReviewMode(): void {
  if (gestureLocked.value) return;
  reviewPrefs.toggleMode();
  uni.showToast({
    title:
      reviewMode.value === 'gesture'
        ? t('review.gestureMode')
        : t('review.buttonMode'),
    icon: 'none',
  });
}

function onKeydown(event: KeyboardEvent): void {
  // #ifdef H5
  if (reviewMode.value !== 'gesture' || !current.value || finished.value) {
    return;
  }
  if (
    showCardMenu.value ||
    showRatingMenu.value ||
    showDeckSwitch.value ||
    levelUp.value
  ) {
    return;
  }
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    if (revealed.value) void review.rate('good');
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    if (revealed.value) void review.rate('again');
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (revealed.value) void review.rate('hard');
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    review.skip();
  } else if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault();
    review.toggleReveal();
  }
  // #endif
}

let keydownBound = false;

/** H5 键盘快捷键只在本页可见时监听，避免进入卡片编辑页后仍抢空格/回车。 */
function bindKeydown(): void {
  // #ifdef H5
  if (keydownBound || typeof window === 'undefined') return;
  window.addEventListener('keydown', onKeydown);
  keydownBound = true;
  // #endif
}

function unbindKeydown(): void {
  // #ifdef H5
  if (!keydownBound || typeof window === 'undefined') return;
  window.removeEventListener('keydown', onKeydown);
  keydownBound = false;
  // #endif
}

onMounted(bindKeydown);

onUnmounted(unbindKeydown);

onLoad((options) => {
  const deckId =
    typeof options?.deckId === 'string' ? options.deckId : undefined;
  const name =
    typeof options?.deckName === 'string'
      ? decodeURIComponent(options.deckName)
      : '';
  void skill.loadDecks();
  void review.start(deckId, name);
});

onShow(() => {
  bindKeydown();
  // 本轮开始后可能在技能页删掉卡片/技能系，先清掉失效的卡再刷新内容
  void review.dropDeletedCards().then(() => refreshCurrentCard());
});

onHide(() => {
  unbindKeydown();
  // 页面被盖住/切后台时取消悬而未决的长按拖拽
  cardStack.value?.cancelGesture();
});
</script>

<template>
  <view
    class="ld-page review-page has-fixed-bar"
    :class="[
      theme.themeClass,
      {
        'has-rating': revealed && current && reviewMode === 'buttons',
        'is-gesture': reviewMode === 'gesture',
        'is-gesture-session':
          reviewMode === 'gesture' && started && current && !finished,
      },
    ]"
  >
    <view class="ld-appbar">
      <ThemeIcon
        class="ld-appbar-back"
        name="arrow-left"
        glyph="‹"
        :size="20"
        @click="goBack"
      />
      <view class="ld-appbar-title is-interactive">
        <view class="deck-switch" @click="openDeckSwitch">
          <text class="deck-name"
            >{{ ui.showXp && deckLevel ? 'Lv.' + deckLevel.level + ' ' : ''
            }}{{ deckName || t('review.todayTraining') }}</text
          >
          <view class="deck-caret" />
          <PixelIcon
            class="deck-caret-pixel"
            name="chevron-down"
            :size="12"
            tone="accent"
          />
        </view>
      </view>
      <ThemeIcon
        class="ld-appbar-icon"
        name="more"
        glyph="⋯"
        :size="18"
        tone="soft"
        @click="openCardMenu"
      />
    </view>

    <view v-if="loading" class="empty">{{ t('review.preparing') }}</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="review.restart()">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-else-if="empty" class="panel">
      <text class="panel-title">{{
        limitReached
          ? t('review.reviewDone')
          : newQuotaReached
            ? t('review.newDone')
            : t('review.noDue')
      }}</text>
      <text class="panel-text">
        {{
          limitReached
            ? t('review.dueHint')
            : newQuotaReached
              ? t('review.newHint')
              : ui.labels.reviewEmptyHint
        }}
      </text>
      <view class="empty-actions">
        <PixelButton v-if="remainingSlots > 0" block @click="openPicker">
          {{ t('review.pickNew') }}
        </PixelButton>
        <PixelButton variant="ghost" block @click="goSkillLibrary">
          {{ ui.labels.backToDeckLibrary }}
        </PixelButton>
      </view>
    </view>

    <view v-else-if="finished" class="summary">
      <text class="ld-eyebrow">{{ t('review.roundDone') }}</text>
      <text class="summary-title">{{
        t('review.cardsCount', { count: stats.total })
      }}</text>

      <view class="summary-grid">
        <view class="summary-item">
          <text class="summary-num">{{ stats.newCount }}</text>
          <text class="summary-label">{{ t('review.newLearned') }}</text>
        </view>
        <view class="summary-item">
          <text class="summary-num">{{ stats.reviewCount }}</text>
          <text class="summary-label">{{ t('review.reviewed') }}</text>
        </view>
        <view v-if="ui.showXp" class="summary-item">
          <text class="summary-num">{{ stats.xp }}</text>
          <text class="summary-label">XP</text>
        </view>
      </view>

      <view class="rating-counts">
        <text class="count-good">{{ t('review.good') }} {{ stats.good }}</text>
        <text class="count-hard">{{ t('review.hard') }} {{ stats.hard }}</text>
        <text class="count-again"
          >{{ t('review.again') }} {{ stats.again }}</text
        >
      </view>

      <view
        v-if="stats.skipped || stats.markedKnown || stats.removed"
        class="summary-extra"
      >
        <text v-if="stats.skipped"
          >{{ ui.labels.skippedLabel }} {{ stats.skipped }}</text
        >
        <text v-if="stats.markedKnown">{{
          t('review.markedKnown', { count: stats.markedKnown })
        }}</text>
        <text v-if="stats.removed">{{
          t('review.removed', { count: stats.removed })
        }}</text>
      </view>

      <view v-if="remainingSlots > 0" class="pick-cta">
        <text class="pick-cta-text">
          {{ t('review.remainingSlots', { count: remainingSlots }) }}
        </text>
        <PixelButton variant="ghost" block @click="openPicker">
          {{ t('review.continuePick') }}
        </PixelButton>
      </view>

      <view class="summary-actions">
        <PixelButton :disabled="busy" block @click="review.restart()">
          {{ t('review.trainAgain') }}
        </PixelButton>
        <PixelButton variant="ghost" block @click="goSkillLibrary">
          {{ ui.labels.backToDeckLibrary }}
        </PixelButton>
      </view>
    </view>

    <view
      v-else-if="started && current"
      class="session"
      :class="{ 'is-gesture': reviewMode === 'gesture' }"
    >
      <view class="progress-line">
        <text class="progress-text">{{ progressLabel }}</text>
        <text class="progress-tag">
          {{
            current.isNew
              ? t('review.newCardLabel')
              : t('review.reviewOrdinal', {
                  count: current.state.review_count + 1,
                })
          }}
        </text>
      </view>

      <template v-if="reviewMode === 'gesture'">
        <ReviewCardStack
          ref="cardStack"
          :current="current"
          :next="nextCard"
          :revealed="revealed"
          :busy="busy"
          @reveal="review.toggleReveal()"
          @rate="review.rate"
          @skip="review.skip"
          @lock="gestureLocked = $event"
        />
        <text class="gesture-hint">
          {{ revealed ? t('review.gestureHint') : t('review.gestureHintIdle') }}
        </text>
      </template>

      <template v-else>
        <view class="card-panel">
          <FlashcardView
            :front="current.card.front"
            :back="current.card.back"
            :revealed="revealed"
            hide-choice-footer
            @reveal="review.reveal()"
          />
        </view>

        <text v-if="revealed && current.rewarded" class="retry-note">
          {{ t('review.settled') }}
        </text>
      </template>
    </view>

    <view
      v-if="
        started && current && !revealed && !finished && reviewMode === 'buttons'
      "
      class="bottom-action"
    >
      <PixelButton block @click="review.reveal()">{{
        t('review.viewAnswer')
      }}</PixelButton>
    </view>

    <view
      v-if="revealed && current && !finished && reviewMode === 'buttons'"
      class="rating-bar"
    >
      <view
        v-for="preview in previews"
        :key="preview.rating"
        class="rating-item"
        :class="[`rating-${preview.rating}`, { 'is-busy': busy }]"
        @click="review.rate(preview.rating)"
      >
        <text class="rating-label">{{ preview.label }}</text>
        <text class="rating-interval">{{ preview.intervalText }}</text>
        <text class="rating-xp">{{ preview.xpText }}</text>
      </view>
    </view>

    <ActionSheet
      :visible="showDeckSwitch"
      :items="deckSwitchItems"
      :selected-key="deckSwitchSelected"
      scroll
      :max-list-height="260"
      @select="onDeckSwitchSelect"
      @close="showDeckSwitch = false"
    />

    <ActionSheet
      :visible="showCardMenu"
      :items="cardMenuItems"
      @select="onCardMenuSelect"
      @close="showCardMenu = false"
    />

    <ActionSheet
      :visible="showRatingMenu"
      :items="ratingMenuItems"
      @select="onRatingMenuSelect"
      @close="showRatingMenu = false"
    />

    <LevelUpDialog
      v-if="ui.showXp"
      :visible="levelUp !== null"
      :from="levelUp?.from ?? 0"
      :to="levelUp?.to ?? 0"
      :source="levelUp?.source"
      :action-text="t('review.continueTraining')"
      :theme="theme.theme"
      @close="review.dismissLevelUp()"
    />

    <LdToast v-if="toast" :text="toast.text" />
  </view>
</template>

<style scoped>
.review-page {
  padding-bottom: 118px;
}

.review-page.has-rating {
  padding-bottom: 150px;
}

.review-page.is-gesture {
  padding-bottom: 20px;
  overflow-x: clip;
}

.review-page.is-gesture-session {
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-height: 0;
  overflow: hidden;
}

.review-page.is-gesture-session .session.is-gesture {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.review-page.is-gesture-session .progress-line {
  flex-shrink: 0;
}

.review-page.is-gesture-session .gesture-hint {
  flex-shrink: 0;
}

.gesture-hint {
  display: block;
  margin-top: 20px;
  text-align: center;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.review-page .bottom-action,
.review-page .rating-bar {
  bottom: 0;
}

.deck-switch {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  max-width: 100%;
}

.deck-name {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  padding-bottom: 2px;
  font-size: var(--ld-fs-bar-title);
  font-weight: 600;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
  border-bottom: 1px dashed var(--ld-line);
}

.deck-caret {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  margin-left: 5px;
  border-right: 2px solid var(--ld-accent);
  border-bottom: 2px solid var(--ld-accent);
  transform: translateY(-1px) rotate(45deg);
}

.deck-caret-pixel {
  display: none;
  margin-left: 6px;
}

.theme-paper .deck-caret {
  display: none;
}

.theme-paper .deck-caret-pixel {
  display: block;
}

.panel {
  margin-top: 20px;
  padding: 18px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.panel-title {
  display: block;
  font-size: var(--ld-fs-section);
  font-weight: 700;
  color: var(--ld-ink);
}

.panel-text {
  display: block;
  margin: 8px 0 16px;
  font-size: var(--ld-fs-caption);
  line-height: 1.6;
  color: var(--ld-text-soft);
}

.progress-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
  margin-bottom: 10px;
}

.progress-text {
  font-size: var(--ld-fs-body-sm);
  font-weight: 700;
  color: var(--ld-ink);
}

.progress-tag {
  font-size: var(--ld-fs-note);
  color: var(--ld-accent);
}

.card-panel {
  margin-bottom: 14px;
  padding: 18px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.card-label {
  display: block;
  font-size: var(--ld-fs-micro);
  letter-spacing: 1px;
  color: var(--ld-muted);
}

.card-front {
  display: block;
  margin-top: 10px;
  font-size: var(--ld-fs-number);
  line-height: 1.45;
  font-weight: 700;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.card-back {
  display: block;
  margin-top: 8px;
  font-size: var(--ld-fs-body);
  line-height: 1.7;
  color: var(--ld-text);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.retry-note {
  display: block;
  margin-top: 10px;
  text-align: center;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.bottom-action {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 0px);
  z-index: 20;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 9px 16px calc(10px + env(safe-area-inset-bottom));
  background-color: var(--ld-bg);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
}

.rating-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 0px);
  z-index: 20;
  display: flex;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
  background-color: var(--ld-bg);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
}

.rating-item {
  flex: 1;
  margin-right: 6px;
  padding: 8px 0;
  text-align: center;
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.rating-item:last-child {
  margin-right: 0;
}

.rating-item.is-busy {
  opacity: 0.55;
}

.rating-again {
  background-color: var(--ld-danger);
}

.rating-hard {
  background-color: var(--ld-warn);
}

.rating-good {
  background-color: var(--ld-accent);
}

.rating-label {
  display: block;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  color: var(--ld-on-accent);
}

.rating-interval {
  display: block;
  margin-top: 3px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-on-accent);
}

.rating-xp {
  display: block;
  margin-top: 2px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-on-accent);
}

.rating-again .rating-label,
.rating-again .rating-interval,
.rating-again .rating-xp {
  color: var(--ld-on-danger);
}

.rating-hard .rating-label,
.rating-hard .rating-interval,
.rating-hard .rating-xp {
  color: var(--ld-on-warn);
}

.summary {
  margin-top: 14px;
}

.summary-title {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-page-title);
  font-weight: 700;
  color: var(--ld-ink);
}

.summary-grid {
  display: flex;
  margin-top: 16px;
}

.summary-item {
  flex: 1;
  margin-right: 8px;
  padding: 12px 0;
  text-align: center;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.summary-item:last-child {
  margin-right: 0;
}

.summary-num {
  display: block;
  font-size: var(--ld-fs-number);
  font-weight: 700;
  color: var(--ld-ink);
}

.summary-label {
  display: block;
  margin-top: 2px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-text-soft);
}

.rating-counts {
  display: flex;
  justify-content: space-between;
  margin: 14px 0 18px;
  font-size: var(--ld-fs-note);
}

.count-good {
  color: var(--ld-success);
}

.count-hard {
  color: var(--ld-warn-deep);
}

.count-again {
  color: var(--ld-danger-strong);
}

.summary-extra {
  display: flex;
  justify-content: space-between;
  margin: -6px 0 16px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.summary-actions > * {
  margin-bottom: 10px;
}

.empty-actions > * {
  margin-top: 8px;
}

.pick-cta {
  margin-bottom: 14px;
  padding: 12px;
  background-color: var(--ld-accent-soft);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
}

.pick-cta-text {
  display: block;
  margin-bottom: 8px;
  text-align: center;
  font-size: var(--ld-fs-note);
  color: var(--ld-text-soft);
}
</style>
