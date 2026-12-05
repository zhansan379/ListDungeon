<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { useBuiltinDeckActions } from '@/composables/useBuiltinDeckActions';
import { usePageTheme } from '@/composables/usePageTheme';
import { useUiModeStore } from '@/stores/uiMode';
import { type BuiltinCard, type BuiltinDeck } from '@/data/builtinDecks';
import { loadBuiltinDecks } from '@/data/builtinDecksLoader';
import {
  deleteCard,
  setCardStudyPool,
  toggleCardFavorite,
} from '@/data/commands/skillCommands';
import {
  getCardDetail,
  getDeck,
  type CardDetail,
} from '@/data/services/skillService';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { confirmModal } from '@/utils/confirm';
import { messageOf } from '@/utils/error';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const ui = useUiModeStore();
const { t } = useI18n();

const cardId = ref('');
const builtinDeckId = ref('');
const builtinIndex = ref(0);
const builtinDeck = ref<BuiltinDeck | null>(null);
const builtinCard = ref<BuiltinCard | null>(null);
const detail = ref<CardDetail | null>(null);
const deckName = ref('');
const revealed = ref(false);
const loading = ref(true);
const error = ref('');
const showCardMenu = ref(false);

const {
  adding,
  updating,
  existingId: builtinExistingId,
  existingVersion: builtinExistingVersion,
  refreshExisting: refreshBuiltinExisting,
  addDeck: addBuiltin,
  addCopy: addBuiltinCopy,
  updateDeck: updateBuiltin,
} = useBuiltinDeckActions(() => builtinDeck.value);

const builtinMode = computed(() => builtinDeck.value !== null);
const builtinAdded = computed(() => builtinExistingId.value !== '');
const builtinUpdateAvailable = computed(() => {
  const item = builtinDeck.value;
  return Boolean(
    item &&
      builtinAdded.value &&
      builtinExistingVersion.value < (item.version ?? 1),
  );
});
const isSelected = computed(() => detail.value?.state.in_study_pool === 1);
const chapterLabel = computed(() => {
  if (builtinMode.value) {
    return builtinCard.value?.chapter ?? t('skill.preview.builtinCard');
  }
  return detail.value?.chapter?.name || t('skill.preview.front');
});

const activeCard = computed(() => detail.value?.card ?? builtinCard.value);

async function load(): Promise<void> {
  if (builtinDeckId.value) {
    loading.value = true;
    error.value = '';
    try {
      const decks = await loadBuiltinDecks();
      const deck =
        decks.find((item) => item.id === builtinDeckId.value) ?? null;
      builtinDeck.value = deck;
      builtinCard.value = deck?.cards[builtinIndex.value] ?? null;
      deckName.value = deck?.name ?? '';
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
    return;
  }

  if (!cardId.value) return;
  loading.value = true;
  error.value = '';
  try {
    const db = await getDatabase();
    const card = await getCardDetail(db, cardId.value);
    detail.value = card;
    if (card) {
      const deck = await getDeck(db, card.card.deck_id);
      deckName.value = deck?.name ?? '';
    }
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    loading.value = false;
  }
}

async function addToStudy(): Promise<void> {
  if (!detail.value || isSelected.value || adding.value) return;

  adding.value = true;
  try {
    const db = await getDatabase();
    await setCardStudyPool(
      db,
      makeCommandContext(),
      detail.value.card.id,
      true,
    );
    await load();
    uni.showToast({ title: t('skill.preview.addedToStudy'), icon: 'none' });
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  } finally {
    adding.value = false;
  }
}

function openBuiltinExisting(): void {
  if (!builtinExistingId.value) return;
  uni.navigateTo({
    url: `/pages/skill/study?deckId=${builtinExistingId.value}`,
  });
}

function openCardMenu(): void {
  showCardMenu.value = true;
}

const cardMenuItems = computed<ActionSheetItem[]>(() => {
  const items: ActionSheetItem[] = [
    {
      key: 'favorite',
      label: detail.value?.card.is_favorite
        ? t('skill.preview.unfavorite')
        : t('skill.preview.favorite'),
    },
  ];
  if (isSelected.value) {
    items.push({ key: 'remove', label: t('skill.preview.removeStudy') });
  }
  items.push(
    { key: 'edit', label: t('skill.preview.editCard') },
    { key: 'delete', label: t('skill.preview.deleteCard'), danger: true },
  );
  return items;
});

function onCardMenuSelect(key: string): void {
  if (key === 'favorite') sheetFavorite();
  else if (key === 'remove') sheetRemoveStudy();
  else if (key === 'edit') sheetEdit();
  else if (key === 'delete') void sheetDelete();
}

async function toggleFavorite(): Promise<void> {
  if (!detail.value) return;
  try {
    const db = await getDatabase();
    await toggleCardFavorite(db, makeCommandContext(), detail.value.card.id);
    await load();
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  }
}

function sheetFavorite(): void {
  void toggleFavorite();
}

async function removeFromStudy(): Promise<void> {
  if (!detail.value || !isSelected.value) return;
  try {
    const db = await getDatabase();
    await setCardStudyPool(
      db,
      makeCommandContext(),
      detail.value.card.id,
      false,
    );
    await load();
    uni.showToast({ title: t('skill.preview.removedStudy'), icon: 'none' });
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  }
}

function sheetRemoveStudy(): void {
  showCardMenu.value = false;
  void removeFromStudy();
}

function sheetEdit(): void {
  showCardMenu.value = false;
  if (!detail.value) return;
  uni.navigateTo({ url: `/pages/skill/card-edit?id=${detail.value.card.id}` });
}

async function sheetDelete(): Promise<void> {
  showCardMenu.value = false;
  if (!detail.value) return;
  const card = detail.value.card;
  const ok = await confirmModal({
    title: t('skill.preview.deleteTitle'),
    content: t('skill.preview.deleteContent', { front: card.front }),
    confirmText: t('common.delete'),
  });
  if (!ok) return;
  try {
    const db = await getDatabase();
    await deleteCard(db, makeCommandContext(), card.id);
    navigateBackOr({ url: `/pages/skill/study?deckId=${card.deck_id}` });
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  }
}

function goBack(): void {
  if (builtinDeck.value) {
    navigateBackOr({
      url: `/pages/skill/builtin?deckId=${builtinDeck.value.id}`,
    });
    return;
  }
  if (detail.value) {
    navigateBackOr({
      url: `/pages/skill/study?deckId=${detail.value.card.deck_id}`,
    });
    return;
  }
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

watch(cardId, () => {
  revealed.value = false;
});

onLoad((options) => {
  cardId.value = typeof options?.cardId === 'string' ? options.cardId : '';
  builtinDeckId.value =
    typeof options?.builtinDeckId === 'string' ? options.builtinDeckId : '';
  const index = Number(options?.cardIndex);
  builtinIndex.value = Number.isFinite(index)
    ? Math.max(0, Math.trunc(index))
    : 0;
});

onShow(() => {
  void load().then(() => {
    if (builtinDeckId.value) void refreshBuiltinExisting();
  });
});
</script>

<template>
  <view class="ld-page preview-page has-fixed-bar" :class="theme.themeClass">
    <view class="ld-appbar">
      <ThemeIcon
        class="ld-appbar-back"
        name="arrow-left"
        glyph="‹"
        :size="20"
        @click="goBack"
      />
      <view class="ld-appbar-title preview-title-wrap">
        <text class="preview-deck">{{
          deckName || t('skill.preview.preview')
        }}</text>
        <ThemeIcon
          v-if="detail?.card.is_favorite"
          class="preview-star"
          name="star"
          glyph="★"
          :size="13"
          tone="warn"
        />
      </view>
      <ThemeIcon
        v-if="!builtinMode"
        class="ld-appbar-icon"
        name="more"
        glyph="⋯"
        :size="18"
        tone="soft"
        @click="openCardMenu"
      />
      <view v-else class="ld-appbar-actions">
        <text class="preview-badge">{{ t('skill.preview.builtin') }}</text>
      </view>
    </view>

    <view v-if="loading && !detail && !builtinCard" class="empty">
      {{ t('skill.preview.loading') }}
    </view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="load">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-else-if="activeCard" class="preview-body">
      <view class="preview-card">
        <view class="preview-card-label">
          <view class="preview-card-bar" />
          <text class="preview-card-tag">{{ chapterLabel }}</text>
        </view>
        <FlashcardView
          :front="activeCard.front"
          :back="activeCard.back"
          :revealed="revealed"
          hide-choice-footer
          @reveal="revealed = true"
        />
      </view>
    </view>

    <view v-else class="empty">{{ t('skill.preview.missing') }}</view>

    <view v-if="detail" class="preview-bottom">
      <view class="preview-reveal" @click="revealed = !revealed">
        <ThemeIcon class="preview-eye" name="eye" glyph="◉" :size="14" />
        <text>{{
          revealed
            ? t('skill.preview.collapseAnswer')
            : t('skill.preview.viewAnswer')
        }}</text>
      </view>

      <view class="preview-select-bar">
        <view class="preview-mark" :class="{ 'is-selected': isSelected }">
          <ThemeIcon
            v-if="isSelected"
            class="preview-mark-check"
            name="check"
            glyph="✓"
            :size="12"
            tone="on-accent"
          />
        </view>
        <view
          class="preview-add"
          :class="{ 'is-disabled': isSelected || adding }"
          @click="addToStudy()"
        >
          {{
            isSelected
              ? t('skill.preview.addedToStudy')
              : t('skill.preview.addToStudy')
          }}
        </view>
      </view>
    </view>

    <view v-if="builtinCard" class="preview-bottom">
      <view class="preview-reveal" @click="revealed = !revealed">
        <ThemeIcon class="preview-eye" name="eye" glyph="◉" :size="14" />
        <text>{{
          revealed
            ? t('skill.preview.collapseAnswer')
            : t('skill.preview.viewAnswer')
        }}</text>
      </view>
      <text class="builtin-status">{{
        builtinAdded ? t('skill.preview.added') : t('skill.preview.notAdded')
      }}</text>
      <view v-if="builtinAdded" class="builtin-button-row">
        <PixelButton block @click="openBuiltinExisting">{{
          t('skill.preview.open')
        }}</PixelButton>
        <PixelButton
          variant="ghost"
          block
          :disabled="adding"
          @click="addBuiltinCopy"
          >{{ ui.labels.newCopy }}</PixelButton
        >
      </view>
      <PixelButton v-else block :disabled="adding" @click="addBuiltin">{{
        adding ? t('skill.preview.adding') : t('skill.preview.add')
      }}</PixelButton>
      <text
        v-if="builtinAdded && builtinUpdateAvailable"
        class="builtin-update"
        @click="updateBuiltin"
        >{{
          updating
            ? t('skill.preview.updating')
            : t('skill.preview.updateBuiltin')
        }}</text
      >
    </view>

    <ActionSheet
      :visible="!builtinMode && showCardMenu"
      :items="cardMenuItems"
      @select="onCardMenuSelect"
      @close="showCardMenu = false"
    />
  </view>
</template>

<style scoped>
.preview-page {
  padding-bottom: 230px;
}

.preview-title-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
}

.preview-deck {
  min-width: 0;
  overflow: hidden;
  text-align: center;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.preview-star {
  flex-shrink: 0;
  font-size: var(--ld-fs-body-sm);
  line-height: 1;
  color: var(--ld-warn);
}

.preview-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  font-size: var(--ld-fs-micro);
  font-weight: 700;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.preview-card {
  margin-top: 8px;
  padding: 16px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.preview-card-label {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 12px;
}

.preview-card-bar {
  flex-shrink: 0;
  width: 4px;
  height: 15px;
  background-color: var(--ld-accent);
}

.preview-card-tag {
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-note);
  font-weight: 600;
  color: var(--ld-accent-deep);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.preview-reveal {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 46px;
  font-size: var(--ld-fs-body);
  color: var(--ld-text);
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.preview-eye {
  font-size: var(--ld-fs-section);
  line-height: 1;
}

.preview-select-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 9px;
}

.preview-mark {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  background-color: transparent;
  border: 2px solid var(--ld-accent-2);
  border-radius: 50%;
}

.preview-mark.is-selected {
  background-color: var(--ld-accent);
  border-color: var(--ld-accent);
}

.preview-mark-check {
  font-size: var(--ld-fs-note);
  font-weight: 700;
  line-height: 1;
  color: var(--ld-on-accent);
}

.preview-quota {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-accent-deep);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.preview-add {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  margin-left: auto;
  height: 38px;
  padding: 0 16px;
  font-size: var(--ld-fs-body-sm);
  font-weight: 700;
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-radius: var(--ld-radius);
}

.preview-add.is-disabled {
  color: var(--ld-muted);
  background-color: var(--ld-bg-alt);
}

.builtin-status {
  display: block;
  margin-top: 7px;
  text-align: center;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.builtin-button-row {
  display: flex;
  gap: 8px;
  margin-top: 7px;
}

.builtin-update {
  display: block;
  margin-top: 7px;
  text-align: center;
  font-size: var(--ld-fs-note);
  color: var(--ld-accent-deep);
}
</style>
