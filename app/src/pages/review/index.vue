<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { fireLevelUpConfetti } from '@/platform/confetti';
import { useReviewStore } from '@/stores/review';
import { useSkillStore } from '@/stores/skill';

const theme = usePageTheme();
const review = useReviewStore();
const skill = useSkillStore();
const { decks } = storeToRefs(skill);

const showEdit = ref(false);
const editFront = ref('');
const editBack = ref('');
const showPicker = ref(false);
const showDeckSwitch = ref(false);
const selectedIds = ref<string[]>([]);

const {
  current,
  revealed,
  loading,
  busy,
  started,
  finished,
  empty,
  error,
  deckName,
  deckLevel,
  candidates,
  remainingSlots,
  stats,
  toast,
  levelUp,
  progressLabel,
  previews,
} = storeToRefs(review);

watch(levelUp, (value) => {
  if (value) fireLevelUpConfetti(theme.theme);
});

function goBack(): void {
  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/skill/index' }),
  });
}

function goSkillLibrary(): void {
  uni.reLaunch({ url: '/pages/skill/index' });
}

function openDeckSwitch(): void {
  if (decks.value.length === 0) {
    uni.showToast({ title: '还没有技能系', icon: 'none' });
    return;
  }
  showDeckSwitch.value = true;
}

function selectDeck(deckId: string | undefined, name: string): void {
  showDeckSwitch.value = false;
  void review.switchDeck(deckId, name);
}

function openEdit(): void {
  const item = current.value;
  if (!item) return;
  editFront.value = item.card.front;
  editBack.value = item.card.back;
  showEdit.value = true;
}

async function saveEdit(): Promise<void> {
  const ok = await review.updateCurrentCard(editFront.value, editBack.value);
  if (ok) showEdit.value = false;
}

const candidateGroups = computed(() => {
  const groups = new Map<
    string,
    { key: string; label: string; items: typeof candidates.value }
  >();
  for (const item of candidates.value) {
    const label = `${item.deckName} / ${item.chapterName ?? '未分组'}`;
    const key = label;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, label, items: [item] });
  }
  return [...groups.values()];
});

async function openPicker(): Promise<void> {
  await review.loadCandidates();
  selectedIds.value = [];
  showPicker.value = true;
}

function togglePick(cardId: string): void {
  const index = selectedIds.value.indexOf(cardId);
  if (index >= 0) {
    selectedIds.value.splice(index, 1);
    return;
  }
  if (selectedIds.value.length >= remainingSlots.value) {
    uni.showToast({
      title: `本轮最多还能选 ${remainingSlots.value} 张`,
      icon: 'none',
    });
    return;
  }
  selectedIds.value.push(cardId);
}

function pickAll(): void {
  selectedIds.value = candidates.value
    .slice(0, remainingSlots.value)
    .map((item) => item.card.id);
}

function clearPick(): void {
  selectedIds.value = [];
}

async function confirmPick(): Promise<void> {
  const added = await review.appendNewCards(selectedIds.value);
  if (added > 0) {
    showPicker.value = false;
    selectedIds.value = [];
    uni.showToast({ title: `加入 ${added} 张新卡`, icon: 'none' });
  }
}

function confirmMarkKnown(): void {
  uni.showModal({
    title: '标记熟识',
    content: '这张卡会排到 180 天后，本轮不再出现。此操作不发 XP。',
    confirmText: '标记',
    success: (result) => {
      if (result.confirm) void review.markKnown();
    },
  });
}

function confirmRemove(): void {
  uni.showModal({
    title: '移出学习',
    content: '卡片仍留在原技能系，之后可以重新加入学习卡池。',
    confirmText: '移出',
    success: (result) => {
      if (result.confirm) void review.removeFromStudy();
    },
  });
}

function openCardMenu(): void {
  if (!current.value) return;
  uni.showActionSheet({
    itemList: ['编辑卡片', '切换卡组', '标记熟识', '跳过', '移出学习'],
    success: (result) => {
      if (result.tapIndex === 0) openEdit();
      else if (result.tapIndex === 1) openDeckSwitch();
      else if (result.tapIndex === 2) confirmMarkKnown();
      else if (result.tapIndex === 3) review.skip();
      else if (result.tapIndex === 4) confirmRemove();
    },
  });
}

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
</script>

<template>
  <view
    class="ld-page review-page has-fixed-bar"
    :class="[theme.themeClass, { 'has-rating': revealed && current }]"
  >
    <view class="top-line">
      <text class="back" @click="goBack">‹ 返回</text>
      <text class="deck-switch" @click="openDeckSwitch">
        {{ deckName || '今日训练'
        }}{{ deckLevel ? ' · Lv.' + deckLevel.level : '' }}
        <text class="deck-caret">⌄</text>
      </text>
      <text class="menu-btn" @click="openCardMenu">⋯</text>
    </view>

    <view v-if="loading" class="empty">正在准备复习队列…</view>

    <view v-else-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="review.restart()">重试</PixelButton>
    </view>

    <view v-else-if="empty" class="panel">
      <text class="panel-title">今天没有待复习卡片</text>
      <text class="panel-text">
        可以先回技能库添加几张，或者下一轮再继续。
      </text>
      <view class="empty-actions">
        <PixelButton v-if="remainingSlots > 0" block @click="openPicker">
          选择新卡
        </PixelButton>
        <PixelButton variant="ghost" block @click="goSkillLibrary">
          返回技能库
        </PixelButton>
      </view>
    </view>

    <view v-else-if="finished" class="summary">
      <text class="ld-eyebrow">本轮完成</text>
      <text class="summary-title">{{ stats.total }} 张</text>

      <view class="summary-grid">
        <view class="summary-item">
          <text class="summary-num">{{ stats.newCount }}</text>
          <text class="summary-label">新学</text>
        </view>
        <view class="summary-item">
          <text class="summary-num">{{ stats.reviewCount }}</text>
          <text class="summary-label">复习</text>
        </view>
        <view class="summary-item">
          <text class="summary-num">{{ stats.xp }}</text>
          <text class="summary-label">XP</text>
        </view>
      </view>

      <view class="rating-counts">
        <text class="count-good">认识 {{ stats.good }}</text>
        <text class="count-hard">模糊 {{ stats.hard }}</text>
        <text class="count-again">忘记 {{ stats.again }}</text>
      </view>

      <view
        v-if="stats.skipped || stats.markedKnown || stats.removed"
        class="summary-extra"
      >
        <text v-if="stats.skipped">跳过 {{ stats.skipped }}</text>
        <text v-if="stats.markedKnown">标记熟识 {{ stats.markedKnown }}</text>
        <text v-if="stats.removed">移出学习 {{ stats.removed }}</text>
      </view>

      <view v-if="remainingSlots > 0" class="pick-cta">
        <text class="pick-cta-text">本轮还有 {{ remainingSlots }} 个位置</text>
        <PixelButton variant="ghost" block @click="openPicker">
          选择新卡继续
        </PixelButton>
      </view>

      <view class="summary-actions">
        <PixelButton :disabled="busy" block @click="review.restart()">
          再训练一轮
        </PixelButton>
        <PixelButton variant="ghost" block @click="goSkillLibrary">
          返回技能库
        </PixelButton>
      </view>
    </view>

    <view v-else-if="started && current" class="session">
      <view class="progress-line">
        <text class="progress-text">{{ progressLabel }}</text>
        <text class="progress-tag">
          {{
            current.isNew
              ? '新卡'
              : `第 ${current.state.review_count + 1} 次复习`
          }}
        </text>
      </view>

      <view class="card-panel">
        <text class="card-label">题面</text>
        <text class="card-front">{{ current.card.front }}</text>

        <view v-if="revealed" class="answer">
          <text class="card-label">答案</text>
          <text class="card-back">{{ current.card.back }}</text>
        </view>
      </view>

      <text v-if="revealed && current.rewarded" class="retry-note">
        本周期已结算，本次只更新记忆状态
      </text>
    </view>

    <view
      v-if="started && current && !revealed && !finished"
      class="bottom-action"
    >
      <text class="bottom-note">先回忆，再看答案</text>
      <PixelButton block @click="review.reveal()">查看答案</PixelButton>
    </view>

    <view v-if="revealed && current && !finished" class="rating-bar">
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

    <view
      v-if="showDeckSwitch"
      class="sheet-mask"
      @click="showDeckSwitch = false"
    />
    <view v-if="showDeckSwitch" class="sheet">
      <scroll-view
        scroll-y
        class="deck-options"
        :style="{
          height: Math.min(260, (decks.length + 1) * 50) + 'px',
        }"
      >
        <view class="sheet-row" @click="selectDeck(undefined, '')">
          <text class="sheet-row-text">全部技能系</text>
        </view>
        <view
          v-for="item in decks"
          :key="item.deck.id"
          class="sheet-row"
          @click="selectDeck(item.deck.id, item.deck.name)"
        >
          <text class="sheet-row-text"
            >{{ item.deck.name }} · Lv.{{ item.deckLevel.level }}</text
          >
        </view>
      </scroll-view>
      <view class="sheet-cancel" @click="showDeckSwitch = false">取消</view>
    </view>

    <PixelModal
      :visible="showPicker"
      title="选择新卡"
      @close="showPicker = false"
    >
      <view class="pick-summary">
        <view class="pick-stat">
          <text class="pick-num">{{ candidates.length }}</text>
          <text class="pick-label">未学</text>
        </view>
        <view class="pick-stat">
          <text class="pick-num">{{ selectedIds.length }}</text>
          <text class="pick-label">已选</text>
        </view>
        <view class="pick-stat">
          <text class="pick-num">{{ remainingSlots }}</text>
          <text class="pick-label">本轮空位</text>
        </view>
      </view>

      <view v-if="remainingSlots === 0" class="pick-empty">
        本轮已满，先复习到期卡。
      </view>
      <view v-else-if="candidates.length === 0" class="pick-empty">
        这个范围里没有未学卡片。
      </view>
      <scroll-view v-else scroll-y class="pick-scroll">
        <view
          v-for="group in candidateGroups"
          :key="group.key"
          class="pick-group"
        >
          <text class="pick-group-label">{{ group.label }}</text>
          <view
            v-for="item in group.items"
            :key="item.card.id"
            class="pick-row"
            @click="togglePick(item.card.id)"
          >
            <view
              class="pick-check"
              :class="{ 'is-on': selectedIds.includes(item.card.id) }"
            >
              <text v-if="selectedIds.includes(item.card.id)">✓</text>
            </view>
            <text class="pick-text">{{ item.card.front }}</text>
          </view>
        </view>
      </scroll-view>

      <view v-if="candidates.length > 0" class="pick-links">
        <text class="pick-link" @click="pickAll">全选空位</text>
        <text class="pick-link" @click="clearPick">清空</text>
      </view>

      <PixelButton
        :disabled="selectedIds.length === 0"
        block
        @click="confirmPick"
        >加入本轮 · {{ selectedIds.length }} 张</PixelButton
      >
    </PixelModal>

    <PixelModal :visible="showEdit" title="编辑卡片" @close="showEdit = false">
      <textarea
        v-model="editFront"
        class="pixel-textarea"
        placeholder="题面：要回忆的内容"
        :maxlength="200"
      />
      <textarea
        v-model="editBack"
        class="pixel-textarea"
        placeholder="答案：完整解释"
        :maxlength="500"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showEdit = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!editFront.trim() || !editBack.trim() || busy"
          @click="saveEdit"
          >保存</PixelButton
        >
      </view>
    </PixelModal>

    <PixelModal
      :visible="levelUp !== null"
      title="等级提升"
      @close="review.dismissLevelUp()"
    >
      <view class="levelup">
        <text class="levelup-title">
          Lv.{{ levelUp?.from }} → Lv.{{ levelUp?.to }}
        </text>
        <text v-if="levelUp?.source" class="levelup-source">
          {{ levelUp?.source }}
        </text>
      </view>
      <PixelButton block @click="review.dismissLevelUp()">继续训练</PixelButton>
    </PixelModal>

    <view v-if="toast" class="toast">
      <text class="toast-text">{{ toast.text }}</text>
    </view>
  </view>
</template>

<style scoped>
.review-page {
  padding-bottom: 118px;
}

.review-page.has-rating {
  padding-bottom: 150px;
}

.review-page .bottom-action,
.review-page .rating-bar {
  bottom: 0;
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
  padding: 12px 0 calc(12px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
}

.sheet-row {
  display: flex;
  align-items: center;
  height: 50px;
  padding: 0 16px;
  border-bottom: 1px solid var(--ld-line);
}

.sheet-row-text {
  display: block;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.sheet-cancel {
  margin-top: 8px;
  padding: 14px 0;
  text-align: center;
  font-size: 14px;
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-line);
}

.back {
  width: 58px;
}

.deck-switch {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.deck-caret {
  margin-left: 2px;
  color: var(--ld-accent);
}

.menu-btn {
  width: 34px;
  text-align: right;
  font-size: 18px;
  line-height: 1;
  color: var(--ld-text-soft);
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
  font-size: 16px;
  font-weight: 700;
  color: var(--ld-ink);
}

.panel-text {
  display: block;
  margin: 8px 0 16px;
  font-size: 12px;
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
  font-size: 13px;
  font-weight: 700;
  color: var(--ld-ink);
}

.progress-tag {
  font-size: 11px;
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
  font-size: 10px;
  letter-spacing: 1px;
  color: var(--ld-muted);
}

.card-front {
  display: block;
  margin-top: 10px;
  font-size: 22px;
  line-height: 1.45;
  font-weight: 700;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.answer {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px dashed var(--ld-line);
}

.card-back {
  display: block;
  margin-top: 8px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--ld-text);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.retry-note {
  display: block;
  margin-top: 10px;
  text-align: center;
  font-size: 11px;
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

.bottom-note {
  display: block;
  margin-bottom: 7px;
  text-align: center;
  font-size: 10px;
  color: var(--ld-muted);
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
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-on-accent);
}

.rating-interval {
  display: block;
  margin-top: 3px;
  font-size: 10px;
  color: var(--ld-on-accent);
}

.rating-xp {
  display: block;
  margin-top: 2px;
  font-size: 9px;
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
  font-size: 28px;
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
  font-size: 22px;
  font-weight: 700;
  color: var(--ld-ink);
}

.summary-label {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: var(--ld-text-soft);
}

.rating-counts {
  display: flex;
  justify-content: space-between;
  margin: 14px 0 18px;
  font-size: 11px;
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
  font-size: 10px;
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
  font-size: 11px;
  color: var(--ld-text-soft);
}

.pick-summary {
  display: flex;
  margin-bottom: 12px;
  padding: 8px 0;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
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
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.pick-label {
  display: block;
  margin-top: 2px;
  font-size: 9px;
  color: var(--ld-muted);
}

.pick-empty {
  padding: 18px 0;
  text-align: center;
  font-size: 11px;
  color: var(--ld-muted);
}

.pick-scroll {
  height: 280px;
}

.pick-group {
  margin-bottom: 10px;
}

.pick-group-label {
  display: block;
  padding-bottom: 4px;
  font-size: 10px;
  font-weight: 600;
  color: var(--ld-text-soft);
  border-bottom: 1px solid var(--ld-line);
}

.pick-row {
  display: flex;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px dashed var(--ld-line);
}

.pick-check {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-right: 9px;
  font-size: 11px;
  color: var(--ld-on-accent);
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
}

.pick-check.is-on {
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

.pick-links {
  display: flex;
  justify-content: space-between;
  margin: 8px 0 12px;
}

.pick-link {
  font-size: 11px;
  color: var(--ld-accent-dark);
}

.pixel-textarea {
  width: 100%;
  min-height: 84px;
  margin-bottom: 10px;
  padding: 10px 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: 13px;
  line-height: 1.5;
  color: var(--ld-ink);
  box-sizing: border-box;
}

.pixel-textarea :deep(textarea) {
  width: 100%;
  height: 100%;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ld-ink);
  background-color: transparent;
}
</style>
