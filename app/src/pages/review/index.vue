<script setup lang="ts">
import { ref, watch } from 'vue';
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
  const items = ['全部技能系'];
  for (const item of decks.value) {
    items.push(`${item.deck.name} · Lv.${item.deckLevel.level}`);
  }
  if (items.length === 1) {
    uni.showToast({ title: '还没有技能系', icon: 'none' });
    return;
  }

  uni.showActionSheet({
    itemList: items.slice(0, 6),
    success: (result) => {
      if (result.tapIndex === 0) {
        void review.switchDeck(undefined, '');
        return;
      }
      const target = decks.value[result.tapIndex - 1];
      if (target) void review.switchDeck(target.deck.id, target.deck.name);
    },
  });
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
    class="ld-page review-page"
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
      <PixelButton block @click="goSkillLibrary">返回技能库</PixelButton>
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
