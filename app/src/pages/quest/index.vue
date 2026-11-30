<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import TaskSteps from '@/components/TaskSteps.vue';
import TabBar from '@/components/TabBar.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import { useQuestStore } from '@/stores/quest';
import { useTabNavStore } from '@/stores/tabNav';
import { parseTaskTags } from '@/domain/taskMeta';
import { xpForDifficultyValue } from '@/domain/xp';
import { fireLevelUpConfetti } from '@/platform/confetti';
import type { TaskListItem } from '@/data/services/taskService';

const theme = usePageTheme();
const quest = useQuestStore();
const tabNav = useTabNavStore();
const { tasks, openTasks, doneTasks, character, loading, busy, error, toast } =
  storeToRefs(quest);

watch(
  () => quest.levelUp,
  (value) => {
    if (value) fireLevelUpConfetti(theme.theme);
  },
);

/** 每次进入讨伐页随机换一句，避免连续两句重复。 */
const MOTTOS = [
  '今天先完成一件小事。',
  '先做五分钟，剩下的会自己动起来。',
  '进度不是速度，是别停下。',
  '一次只讨伐一个目标。',
  '完成得丑，也比半途而废强。',
  '把大目标拆成今天能做的一步。',
  '现在开始，永远比等会儿早。',
  '不用等状态好，先开始就好。',
  '积累不是加法，是复利。',
  '今天的一小步，是明天的底气。',
  '别和昨天比情绪，和昨天比行动。',
  '能完成的小事，胜过计划中的大事。',
];

const mottoIndex = ref(Math.floor(Math.random() * MOTTOS.length));
const motto = computed(() => MOTTOS[mottoIndex.value] ?? MOTTOS[0]);

function rollMotto(): void {
  if (MOTTOS.length <= 1) return;
  let next = mottoIndex.value;
  while (next === mottoIndex.value) {
    next = Math.floor(Math.random() * MOTTOS.length);
  }
  mottoIndex.value = next;
}

const {
  order: dragOrder,
  draggingId,
  rowStyle,
  suppressClick,
  onLongPress,
  onTouchMove,
  onTouchEnd,
  onMouseDown,
} = useDragReorder({
  rowSelector: '.task-row.is-open',
  ids: () => openTasks.value.map((task) => task.id),
  commit: (orderedIds) => quest.reorder(orderedIds),
});

/** 拖拽过程中按临时顺序渲染，松手后由数据库顺序接管。 */
const displayOpenTasks = computed(() => {
  const order = dragOrder.value;
  if (!order) return openTasks.value;
  const byId = new Map(tasks.value.map((task) => [task.id, task]));
  return order
    .map((id) => byId.get(id))
    .filter((task): task is TaskListItem => Boolean(task));
});

function onRowClick(task: TaskListItem): void {
  if (suppressClick()) return;
  void quest.toggleTask(task);
}

interface RowChip {
  key: string;
  text: string;
}

/** 主页行只带标签，截止、备注和子步骤仍按原有方式展示。 */
function rowChips(task: TaskListItem): RowChip[] {
  return parseTaskTags(task.tags)
    .slice(0, 3)
    .map((tag) => ({ key: `tag-${tag}`, text: tag }));
}

function openAddDialog(): void {
  uni.navigateTo({ url: '/pages/quest/editor?mode=create' });
}

function taskXp(task: TaskListItem): number {
  return xpForDifficultyValue(task.difficulty);
}

function openEdit(task: TaskListItem): void {
  uni.navigateTo({
    url: `/pages/quest/editor?mode=edit&id=${task.id}`,
  });
}

function openTaskActions(task: TaskListItem): void {
  uni.showActionSheet({
    itemList: ['编辑任务', '删除任务'],
    success: (result) => {
      if (result.tapIndex === 0) openEdit(task);
      else if (result.tapIndex === 1) void removeTask(task);
    },
  });
}

function askDeleteTask(task: TaskListItem): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '删除任务',
      content: `「${task.title}」会移出列表；历史与已获得经验保留。`,
      confirmText: '删除',
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

async function removeTask(task: TaskListItem): Promise<void> {
  const confirmed = await askDeleteTask(task);
  if (!confirmed) return;
  await quest.removeTask(task.id);
}

onShow(() => {
  tabNav.show('quest');
  rollMotto();
  void quest.init();
});
</script>

<template>
  <view
    class="ld-page quest-page has-tabbar"
    :class="[theme.themeClass, { 'drag-active': draggingId }]"
  >
    <view class="hero">
      <view class="quest-head">
        <view class="quest-head-copy">
          <text class="ld-eyebrow"
            >QUESTS / 待讨伐 {{ openTasks.length }} · 已讨伐
            {{ doneTasks.length }}</text
          >
          <text class="ld-title">讨伐</text>
          <text class="ld-sub">{{ motto }}</text>
        </view>
        <view class="quest-add" @click="openAddDialog">
          <view class="quest-add-icon">+</view>
          <text class="quest-add-text">发起讨伐</text>
        </view>
      </view>

      <view class="hud">
        <view class="hud-line">
          <text class="hud-level">Lv.{{ character.level.level }}</text>
          <text class="hud-xp">
            {{
              character.level.isMax
                ? 'MAX'
                : `${character.level.currentLevelXP} / ${character.level.needXP} XP`
            }}
          </text>
        </view>
        <PixelProgress
          :value="character.level.currentLevelXP"
          :max="character.level.needXP"
        />
        <view class="hud-today">
          <text class="hud-today-text">
            今日 {{ character.today.taskCount }} 项 ·
            {{ character.today.xpGained }} XP
          </text>
          <text v-if="character.streak > 0" class="hud-streak"
            >连续 {{ character.streak }} 天</text
          >
        </view>
      </view>
    </view>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="quest.init()">重试</PixelButton>
    </view>

    <view v-if="loading && tasks.length === 0" class="empty">
      正在打开本地数据库…
    </view>

    <view v-else class="sections">
      <view class="section">
        <view class="section-head">
          <text class="section-title">待讨伐</text>
          <text v-if="openTasks.length > 1" class="section-hint"
            >长按拖动排序</text
          >
          <text class="section-count">{{ openTasks.length }}</text>
        </view>

        <view
          v-for="task in displayOpenTasks"
          :key="task.id"
          class="task-row is-open"
          :class="{
            'is-busy': busy,
            'is-dragging': draggingId === task.id,
          }"
          :style="rowStyle(task.id)"
          @click="onRowClick(task)"
          @longpress="onLongPress(task.id, $event)"
          @touchmove="onTouchMove($event)"
          @touchend="onTouchEnd"
          @touchcancel="onTouchEnd"
          @mousedown="onMouseDown(task.id, $event)"
        >
          <view class="check" />
          <view class="task-body">
            <view class="task-title-line">
              <text class="task-title">{{ task.title }}</text>
              <text class="task-xp">+{{ taskXp(task) }}</text>
            </view>

            <view v-if="rowChips(task).length" class="chip-row">
              <text
                v-for="chip in rowChips(task)"
                :key="chip.key"
                class="chip"
                >{{ chip.text }}</text
              >
            </view>

            <text v-if="task.note" class="task-note">{{ task.note }}</text>

            <TaskSteps
              v-if="task.steps.length"
              :steps="task.steps"
              @toggle="quest.toggleStep"
            />
          </view>
          <text class="task-menu" @click.stop="openTaskActions(task)">⋯</text>
        </view>

        <view v-if="openTasks.length === 0" class="empty-small">
          没有待办。点下面「＋ 发起讨伐」，写下第一件事。
        </view>
      </view>

      <view v-if="doneTasks.length > 0" class="section">
        <view class="section-head">
          <text class="section-title">已讨伐</text>
          <text class="section-count">{{ doneTasks.length }}</text>
        </view>

        <view
          v-for="task in doneTasks"
          :key="task.id"
          class="task-row is-done"
          @click="onRowClick(task)"
        >
          <view class="check is-checked">
            <text class="check-mark">✓</text>
          </view>
          <view class="task-body">
            <view class="task-title-line">
              <text class="task-title">{{ task.title }}</text>
            </view>

            <view v-if="rowChips(task).length" class="chip-row">
              <text
                v-for="chip in rowChips(task)"
                :key="chip.key"
                class="chip"
                >{{ chip.text }}</text
              >
            </view>

            <text v-if="task.note" class="task-note">{{ task.note }}</text>

            <TaskSteps
              v-if="task.steps.length"
              :steps="task.steps"
              @toggle="quest.toggleStep"
            />
          </view>
          <text class="task-menu" @click.stop="openTaskActions(task)">⋯</text>
        </view>
      </view>
    </view>

    <view
      v-if="quest.levelUp"
      class="levelup-overlay"
      @click="quest.dismissLevelUp()"
    >
      <view class="levelup-card" @click.stop>
        <view class="levelup-head">
          <text class="levelup-card-title">等级提升</text>
          <text class="levelup-close" @click="quest.dismissLevelUp()">×</text>
        </view>
        <view class="levelup">
          <text class="levelup-title">
            Lv.{{ quest.levelUp.from }} → Lv.{{ quest.levelUp.to }}
          </text>
          <text v-if="quest.levelUp.source" class="levelup-source">
            {{ quest.levelUp.source }}
          </text>
        </view>
        <PixelButton block @click="quest.dismissLevelUp()"
          >继续讨伐</PixelButton
        >
      </view>
    </view>

    <view v-if="toast" class="toast">
      <text class="toast-text">{{ toast.text }}</text>
    </view>

    <TabBar />
  </view>
</template>

<style scoped>
.quest-page {
  padding-bottom: 120px;
}

.hero {
  margin-bottom: 4px;
}

.quest-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.quest-head-copy {
  flex: 1;
  min-width: 0;
}

.quest-add {
  display: flex;
  align-items: center;
  margin: 22px 0 0 12px;
  padding: 4px 14px 4px 4px;
  background-color: var(--ld-add-bg);
  border-radius: 999px;
}

.quest-add-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  font-size: 19px;
  font-weight: 400;
  line-height: 1;
  color: var(--ld-add-ink);
  background-color: var(--ld-add-circle);
  border-radius: 999px;
}

.quest-add-text {
  margin-left: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ld-add-ink);
  white-space: nowrap;
}

.hud-level {
  font-size: 22px;
  font-weight: 700;
  color: var(--ld-ink);
}

.hud-today {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: 8px;
}

.hud-today-text {
  font-size: 12px;
  color: var(--ld-text-soft);
}

.hud-streak {
  font-size: 12px;
  color: var(--ld-accent);
}

.sections {
  margin-top: 4px;
}

.section {
  margin-top: 18px;
}

.section-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 8px;
  padding-bottom: 6px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.section-count {
  font-size: 11px;
  color: var(--ld-muted);
}

.section-hint {
  flex: 1;
  padding-left: 10px;
  font-size: 10px;
  letter-spacing: 1px;
  color: var(--ld-disabled);
}

.task-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 2px;
  border-bottom: 1px dashed var(--ld-line);
}

.task-row.is-dragging {
  position: relative;
  z-index: 20;
  background-color: var(--ld-panel);
  border-bottom-color: transparent;
  box-shadow: 0 4px 0 var(--ld-shadow);
  opacity: 0.96;
}

.drag-active {
  user-select: none;
  -webkit-user-select: none;
}

.section-head + .task-row {
  border-top: none;
}

.task-row.is-busy {
  opacity: 0.6;
}

.check {
  width: 18px;
  height: 18px;
  margin-right: 10px;
  flex-shrink: 0;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.check.is-checked {
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--ld-accent);
}

.check-mark {
  font-size: 11px;
  line-height: 1;
  color: var(--ld-on-accent);
}

.task-title {
  flex: 1;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ld-ink);
}

.is-done .task-title {
  color: var(--ld-muted);
  text-decoration: line-through;
}

.task-xp {
  margin-left: 8px;
  flex-shrink: 0;
  font-size: 12px;
  color: var(--ld-text-soft);
}

.task-menu {
  margin-left: 6px;
  padding: 0 4px;
  font-size: 14px;
  line-height: 1;
  color: var(--ld-muted);
}

.task-body {
  flex: 1;
  min-width: 0;
}

.task-title-line {
  display: flex;
  align-items: baseline;
}

.task-note {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--ld-muted);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.task-body .chip-row {
  margin-top: 4px;
}

.empty,
.empty-small {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ld-muted);
}

.levelup-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background-color: var(--ld-mask);
}

.levelup-card {
  width: 100%;
  max-width: 360px;
  padding: 16px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.levelup-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.levelup-card-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ld-ink);
}

.levelup-close {
  padding: 0 4px;
  font-size: 20px;
  line-height: 1;
  color: var(--ld-muted);
}
</style>
