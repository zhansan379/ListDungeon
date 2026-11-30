<script setup lang="ts">
import { computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import TaskSteps from '@/components/TaskSteps.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { useQuestStore } from '@/stores/quest';
import { xpForTask } from '@/domain/xp';
import type { TaskListItem } from '@/data/services/taskService';

const quest = useQuestStore();
const { tasks, openTasks, doneTasks, character, loading, busy, error, toast } =
  storeToRefs(quest);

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

function onOpenRowClick(task: TaskListItem): void {
  if (suppressClick()) return;
  void quest.toggleTask(task);
}

function openAddDialog(): void {
  uni.navigateTo({ url: '/pages/quest/editor?mode=create' });
}

function openEdit(task: TaskListItem): void {
  uni.navigateTo({
    url: `/pages/quest/editor?mode=edit&id=${task.id}`,
  });
}

function taskXp(task: TaskListItem): number {
  const value = task.difficulty;
  return xpForTask(value === 'easy' || value === 'hard' ? value : 'normal');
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
  void quest.init();
});
</script>

<template>
  <view class="ld-page quest-page" :class="{ 'drag-active': draggingId }">
    <view class="hero">
      <text class="ld-eyebrow"
        >LV.{{ character.level.level }} / 连续 {{ character.streak }} 天</text
      >
      <text class="ld-title">讨伐</text>
      <text class="ld-sub">今天先完成一件小事。</text>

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
          @click="onOpenRowClick(task)"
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
          没有待办。点下面「＋ 新增讨伐」，写下第一件事。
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
          @click="quest.toggleTask(task)"
        >
          <view class="check is-checked">
            <text class="check-mark">✓</text>
          </view>
          <view class="task-body">
            <view class="task-title-line">
              <text class="task-title">{{ task.title }}</text>
            </view>

            <text v-if="task.note" class="task-note">{{ task.note }}</text>

            <TaskSteps
              v-if="task.steps.length"
              :steps="task.steps"
              @toggle="quest.toggleStep"
            />
          </view>
          <text class="task-undo">撤销</text>
          <text class="task-menu" @click.stop="openTaskActions(task)">⋯</text>
        </view>
      </view>
    </view>

    <text class="ld-footer">待办即讨伐，闪卡即技能</text>

    <view class="bottom-bar">
      <PixelButton block @click="openAddDialog">＋ 新增讨伐</PixelButton>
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
          <text class="levelup-sub">
            这次行动带来 +{{ quest.levelUp.xp }} XP
          </text>
          <text v-if="quest.levelUp.source" class="levelup-source">
            {{ quest.levelUp.source }}
          </text>
          <text class="levelup-note">
            等级只记录长期积累，不提供数值加成。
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
  </view>
</template>

<style scoped>
.quest-page {
  padding-bottom: 120px;
}

.hero {
  margin-bottom: 4px;
}

.hud-level {
  font-size: 22px;
  font-weight: 700;
  color: #3b3a36;
}

.hud-today {
  margin-top: 8px;
}

.hud-today-text {
  font-size: 12px;
  color: #6f6a60;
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
  border-bottom: 2px solid #3b3a36;
}

.section-count {
  font-size: 11px;
  color: #8a8175;
}

.section-hint {
  flex: 1;
  padding-left: 10px;
  font-size: 10px;
  letter-spacing: 1px;
  color: #a8a094;
}

.task-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 2px;
  border-bottom: 1px dashed #d8cfc0;
}

.task-row.is-dragging {
  position: relative;
  z-index: 20;
  background-color: #fbf7ed;
  border-bottom-color: transparent;
  box-shadow: 0 4px 0 rgba(59, 58, 54, 0.12);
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
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
}

.check.is-checked {
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #6b7f63;
}

.check-mark {
  font-size: 11px;
  line-height: 1;
  color: #fbf7ed;
}

.task-title {
  flex: 1;
  font-size: 14px;
  line-height: 1.5;
  color: #3b3a36;
}

.is-done .task-title {
  color: #8a8175;
  text-decoration: line-through;
}

.task-xp {
  margin-left: 8px;
  font-size: 12px;
  color: #6f6a60;
}

.task-undo {
  margin-left: 8px;
  font-size: 11px;
  color: #a65d4e;
}

.task-menu {
  margin-left: 6px;
  padding: 0 4px;
  font-size: 14px;
  line-height: 1;
  color: #8a8175;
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
  color: #8a8175;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.empty,
.empty-small {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: #8a8175;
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
  background-color: rgba(59, 58, 54, 0.55);
}

.levelup-card {
  width: 100%;
  max-width: 360px;
  padding: 16px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.levelup-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
  border-bottom: 2px solid #3b3a36;
}

.levelup-card-title {
  font-size: 16px;
  font-weight: 700;
  color: #3b3a36;
}

.levelup-close {
  padding: 0 4px;
  font-size: 20px;
  line-height: 1;
  color: #8a8175;
}

.levelup-note {
  display: block;
  margin-top: 10px;
  font-size: 11px;
  line-height: 1.6;
  color: #8a8175;
}
</style>
