<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import {
  BUILTIN_DECKS,
  type BuiltinCard,
  type BuiltinDeck,
} from '@/data/builtinDecks';
import {
  deleteCard,
  setCardStudyPool,
  toggleCardFavorite,
} from '@/data/commands/skillCommands';
import {
  getCardDetail,
  getDeck,
  getStudyQuota,
  type CardDetail,
  type StudyQuota,
} from '@/data/services/skillService';
import { localDate } from '@/domain/time';
import { makeCommandContext } from '@/platform/appContext';
import { getDatabase } from '@/platform/db';
import { getTimeZone } from '@/platform/device';
import { useSkillStore } from '@/stores/skill';
import { messageOf } from '@/utils/error';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const skill = useSkillStore();
const { decks } = storeToRefs(skill);

const cardId = ref('');
const builtinDeckId = ref('');
const builtinIndex = ref(0);
const builtinDeck = ref<BuiltinDeck | null>(null);
const builtinCard = ref<BuiltinCard | null>(null);
const detail = ref<CardDetail | null>(null);
const deckName = ref('');
const revealed = ref(false);
const loading = ref(true);
const adding = ref(false);
const updating = ref(false);
const builtinExistingId = ref('');
const builtinExistingVersion = ref(0);
const error = ref('');
const quota = ref<StudyQuota>({ limit: 10, used: 0 });
const showQuotaModal = ref(false);
const showCardMenu = ref(false);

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
const remaining = computed(() =>
  Math.max(0, quota.value.limit - quota.value.used),
);
const chapterLabel = computed(() => {
  if (builtinMode.value) return builtinCard.value?.chapter ?? '内置卡片';
  return detail.value?.chapter?.name || '题面';
});

async function load(): Promise<void> {
  if (builtinDeckId.value) {
    loading.value = true;
    error.value = '';
    const deck =
      BUILTIN_DECKS.find((item) => item.id === builtinDeckId.value) ?? null;
    builtinDeck.value = deck;
    builtinCard.value = deck?.cards[builtinIndex.value] ?? null;
    deckName.value = deck?.name ?? '';
    loading.value = false;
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
    quota.value = await getStudyQuota(db, localDate(Date.now(), getTimeZone()));
  } catch (errorValue) {
    error.value = messageOf(errorValue);
  } finally {
    loading.value = false;
  }
}

async function addToStudy(): Promise<void> {
  if (!detail.value || isSelected.value || adding.value) return;
  if (remaining.value <= 0) {
    showQuotaModal.value = true;
    return;
  }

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
    uni.showToast({ title: '已加入学习', icon: 'none' });
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  } finally {
    adding.value = false;
  }
}

function adjustQuota(): void {
  showQuotaModal.value = false;
  uni.setStorageSync('listdungeon.focusStudyPlan', '1');
  uni.switchTab({ url: '/pages/profile/index' });
}

async function refreshBuiltinExisting(): Promise<void> {
  const item = builtinDeck.value;
  if (!item) {
    builtinExistingId.value = '';
    builtinExistingVersion.value = 0;
    return;
  }
  const id = await skill.findBuiltinDeckId(item);
  builtinExistingId.value = id ?? '';
  if (!id) {
    builtinExistingVersion.value = 0;
    return;
  }
  await skill.loadDecks();
  const summary = decks.value.find((entry) => entry.deck.id === id);
  builtinExistingVersion.value = summary?.deck.builtin_version ?? 0;
}

async function addBuiltin(): Promise<void> {
  if (!builtinDeck.value || adding.value || builtinAdded.value) return;
  adding.value = true;
  try {
    const id = await skill.addBuiltinDeck(builtinDeck.value);
    if (id) {
      builtinExistingId.value = id;
      await refreshBuiltinExisting();
      uni.showToast({ title: '已添加技能系', icon: 'none' });
    } else {
      uni.showToast({ title: '添加失败', icon: 'none' });
    }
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

async function addBuiltinCopy(): Promise<void> {
  if (!builtinDeck.value || adding.value) return;
  adding.value = true;
  try {
    const id = await skill.addBuiltinDeck(builtinDeck.value, {
      allowDuplicate: true,
    });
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

async function updateBuiltin(): Promise<void> {
  if (!builtinDeck.value || !builtinExistingId.value || updating.value) return;
  updating.value = true;
  try {
    const ok = await skill.syncBuiltinDeck(
      builtinExistingId.value,
      builtinDeck.value,
    );
    if (ok) {
      await refreshBuiltinExisting();
      uni.showToast({ title: '已更新内置内容', icon: 'none' });
    } else {
      uni.showToast({ title: '更新失败', icon: 'none' });
    }
  } finally {
    updating.value = false;
  }
}

function openCardMenu(): void {
  showCardMenu.value = true;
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
  showCardMenu.value = false;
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
    uni.showToast({ title: '已移出学习', icon: 'none' });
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

function sheetDelete(): void {
  showCardMenu.value = false;
  if (!detail.value) return;
  const card = detail.value.card;
  uni.showModal({
    title: '删除卡片',
    content: `「${card.front}」会被删除，复习历史保留。`,
    confirmText: '删除',
    success: async (result) => {
      if (!result.confirm) return;
      try {
        const db = await getDatabase();
        await deleteCard(db, makeCommandContext(), card.id);
        navigateBackOr({ url: `/pages/skill/study?deckId=${card.deck_id}` });
      } catch (errorValue) {
        uni.showToast({ title: messageOf(errorValue), icon: 'none' });
      }
    },
  });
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
    <view class="preview-top">
      <text class="back" @click="goBack">‹ 返回</text>
      <view class="preview-title-wrap">
        <text class="preview-deck">{{ deckName || '卡片预览' }}</text>
        <text v-if="detail?.card.is_favorite" class="preview-star">★</text>
      </view>
      <text v-if="!builtinMode" class="preview-menu" @click="openCardMenu"
        >⋯</text
      >
      <text v-else class="preview-badge">内置</text>
    </view>

    <view v-if="loading && !detail && !builtinCard" class="empty">
      正在加载卡片…
    </view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="load">重试</PixelButton>
    </view>

    <view v-else-if="detail" class="preview-body">
      <view class="preview-card">
        <view class="preview-card-label">
          <view class="preview-card-bar" />
          <text class="preview-card-tag">{{ chapterLabel }}</text>
        </view>
        <FlashcardView
          :front="detail.card.front"
          :back="detail.card.back"
          :revealed="revealed"
          @reveal="revealed = true"
        />
      </view>
    </view>

    <view v-else-if="builtinCard" class="preview-body">
      <view class="preview-card">
        <view class="preview-card-label">
          <view class="preview-card-bar" />
          <text class="preview-card-tag">{{ chapterLabel }}</text>
        </view>
        <FlashcardView
          :front="builtinCard.front"
          :back="builtinCard.back"
          :revealed="revealed"
          @reveal="revealed = true"
        />
      </view>
    </view>

    <view v-else class="empty">卡片不存在或已被删除。</view>

    <view v-if="detail" class="preview-bottom">
      <view class="preview-reveal" @click="revealed = !revealed">
        <text class="preview-eye">◉</text>
        <text>{{ revealed ? '收起答案' : '查看答案' }}</text>
      </view>

      <view class="preview-select-bar">
        <view class="preview-mark" :class="{ 'is-selected': isSelected }">
          <text v-if="isSelected" class="preview-mark-check">✓</text>
        </view>
        <text class="preview-quota"
          >已选 {{ quota.used }} | 建议选 {{ quota.limit }}</text
        >
        <view
          class="preview-add"
          :class="{ 'is-disabled': isSelected || adding }"
          @click="addToStudy"
        >
          {{ isSelected ? '已加入学习' : '加入学习' }}
        </view>
      </view>
    </view>

    <view v-if="builtinCard" class="preview-bottom">
      <view class="preview-reveal" @click="revealed = !revealed">
        <text class="preview-eye">◉</text>
        <text>{{ revealed ? '收起答案' : '查看答案' }}</text>
      </view>
      <text class="builtin-status">{{
        builtinAdded ? '已添加' : '未添加'
      }}</text>
      <view v-if="builtinAdded" class="builtin-button-row">
        <PixelButton block @click="openBuiltinExisting">打开</PixelButton>
        <PixelButton
          variant="ghost"
          block
          :disabled="adding"
          @click="addBuiltinCopy"
          >新建副本</PixelButton
        >
      </view>
      <PixelButton v-else block :disabled="adding" @click="addBuiltin">{{
        adding ? '添加中…' : '添加'
      }}</PixelButton>
      <text
        v-if="builtinAdded && builtinUpdateAvailable"
        class="builtin-update"
        @click="updateBuiltin"
        >{{ updating ? '更新中…' : '更新内置内容' }}</text
      >
    </view>

    <view
      v-if="!builtinMode && showCardMenu"
      class="sheet-mask"
      @click="showCardMenu = false"
    />
    <view v-if="!builtinMode && showCardMenu" class="sheet">
      <view class="sheet-item" @click="sheetFavorite">
        <view class="sheet-icon">{{
          detail?.card.is_favorite ? '★' : '☆'
        }}</view>
        <view class="sheet-copy">
          <text class="sheet-title">{{
            detail?.card.is_favorite ? '取消收藏' : '收藏卡片'
          }}</text>
        </view>
      </view>
      <view v-if="isSelected" class="sheet-item" @click="sheetRemoveStudy">
        <view class="sheet-icon">→</view>
        <view class="sheet-copy">
          <text class="sheet-title">移出学习</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetEdit">
        <view class="sheet-icon">✎</view>
        <view class="sheet-copy">
          <text class="sheet-title">编辑卡片</text>
        </view>
      </view>
      <view class="sheet-item" @click="sheetDelete">
        <view class="sheet-icon is-danger">⌫</view>
        <view class="sheet-copy">
          <text class="sheet-title is-danger">删除卡片</text>
        </view>
      </view>
    </view>

    <PixelModal
      :visible="showQuotaModal"
      title="无法加入学习"
      @close="showQuotaModal = false"
    >
      <text class="quota-modal-text">
        你已经达到每日学习量上限，加入学习需调高每日学习量。
      </text>
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showQuotaModal = false"
          >我知道了</PixelButton
        >
        <PixelButton @click="adjustQuota">调整学习量</PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.preview-page {
  padding-bottom: 230px;
}

.preview-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.preview-title-wrap {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
}

.preview-deck {
  min-width: 0;
  overflow: hidden;
  text-align: center;
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.preview-star {
  flex-shrink: 0;
  font-size: 13px;
  line-height: 1;
  color: var(--ld-warn);
}

.preview-menu {
  flex-shrink: 0;
  padding: 0 4px;
  font-size: 18px;
  line-height: 1;
  color: var(--ld-text-soft);
}

.preview-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  font-size: 10px;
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
  font-size: 11px;
  font-weight: 600;
  color: var(--ld-accent-deep);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.preview-bottom {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 60;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 9px 16px calc(10px + env(safe-area-inset-bottom));
  background-color: var(--ld-bg);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
}

.preview-reveal {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 46px;
  font-size: 14px;
  color: var(--ld-text);
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.preview-eye {
  font-size: 15px;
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
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  color: var(--ld-on-accent);
}

.preview-quota {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 12.5px;
  color: var(--ld-accent-deep);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.preview-add {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  height: 38px;
  padding: 0 16px;
  font-size: 13px;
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
  font-size: 10px;
  color: var(--ld-muted);
}

.builtin-button-row {
  display: flex;
  gap: 8px;
  margin-top: 7px;
}

.builtin-button-row > * {
  flex: 1;
}

.builtin-update {
  display: block;
  margin-top: 7px;
  text-align: center;
  font-size: 11px;
  color: var(--ld-accent-deep);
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

.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}
</style>
