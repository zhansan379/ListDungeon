<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import { useQuestStore } from '@/stores/quest';
import { xpForTask } from '@/domain/xp';
import type { TaskListItem } from '@/data/services/taskService';

const quest = useQuestStore();
const {
  tasks,
  openTasks,
  doneTasks,
  character,
  loading,
  busy,
  error,
  toast,
} = storeToRefs(quest);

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
  <view class="ld-page quest-page">
    <view class="hero">
      <text class="ld-eyebrow">LV.{{ character.level.level }} / 连续 {{ character.streak }} 天</text>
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
            今日 {{ character.today.taskCount }} 项 · {{ character.today.xpGained }} XP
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
          <text class="section-count">{{ openTasks.length }}</text>
        </view>

        <view
          v-for="task in openTasks"
          :key="task.id"
          class="task-row"
          :class="{ 'is-busy': busy }"
          @click="quest.toggleTask(task)"
        >
          <view class="check" />
          <view class="task-body">
            <view class="task-title-line">
              <text class="task-title">{{ task.title }}</text>
              <text class="task-xp">+{{ taskXp(task) }}</text>
            </view>

            <text v-if="task.note" class="task-note">{{ task.note }}</text>

            <view v-if="task.steps.length" class="task-steps">
              <view
                v-for="step in task.steps.slice(0, 3)"
                :key="step.id"
                class="task-step"
                @click.stop="quest.toggleStep(step.id)"
              >
                <view class="step-check" :class="{ 'is-done': step.done === 1 }">
                  <text v-if="step.done === 1" class="step-mark">✓</text>
                </view>
                <text
                  class="step-title"
                  :class="{ 'is-done': step.done === 1 }"
                >
                  {{ step.title }}
                </text>
              </view>
              <text v-if="task.steps.length > 3" class="step-more">
                还有 {{ task.steps.length - 3 }} 步
              </text>
            </view>
          </view>
          <text class="task-menu" @click.stop="openTaskActions(task)">⋯</text>
        </view>

        <view v-if="openTasks.length === 0" class="empty-small">
          没有待办，添加一件现实里的小事。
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

            <view v-if="task.steps.length" class="task-steps">
              <view
                v-for="step in task.steps.slice(0, 3)"
                :key="step.id"
                class="task-step"
                @click.stop="quest.toggleStep(step.id)"
              >
                <view class="step-check" :class="{ 'is-done': step.done === 1 }">
                  <text v-if="step.done === 1" class="step-mark">✓</text>
                </view>
                <text
                  class="step-title"
                  :class="{ 'is-done': step.done === 1 }"
                >
                  {{ step.title }}
                </text>
              </view>
              <text v-if="task.steps.length > 3" class="step-more">
                还有 {{ task.steps.length - 3 }} 步
              </text>
            </view>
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
        <PixelButton block @click="quest.dismissLevelUp()">继续讨伐</PixelButton>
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

.hud {
  margin-top: 16px;
  padding: 14px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.hud-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 8px;
}

.hud-level {
  font-size: 22px;
  font-weight: 700;
  color: #3b3a36;
}

.hud-xp {
  font-size: 12px;
  color: #6f6a60;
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
  justify-content: space-between;
  padding-bottom: 6px;
  border-bottom: 2px solid #3b3a36;
}

.section-title {
  font-size: 15px;
  font-weight: 700;
  color: #3b3a36;
}

.section-count {
  font-size: 11px;
  color: #8a8175;
}

.task-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 2px;
  border-bottom: 1px dashed #d8cfc0;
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
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.task-steps {
  margin-top: 6px;
  padding-left: 0;
}

.task-step {
  display: flex;
  align-items: center;
  padding: 2px 0;
}

.step-check {
  width: 18px;
  height: 18px;
  margin-right: 10px;
  flex-shrink: 0;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
}

.step-check.is-done {
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #6b7f63;
}

.step-mark {
  font-size: 11px;
  line-height: 1;
  color: #fbf7ed;
}

.step-title {
  flex: 1;
  font-size: 14px;
  line-height: 1.5;
  color: #4a463f;
}

.step-title.is-done {
  color: #8a8175;
  text-decoration: line-through;
}

.step-more {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: #8a8175;
}

.due-row {
  display: flex;
  align-items: center;
  margin-bottom: 12px;
}

.due-value {
  min-width: 140px;
  padding: 10px 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 13px;
  color: #3b3a36;
}

.due-clear {
  margin-left: 10px;
  font-size: 11px;
  color: #a65d4e;
}

.edit-note {
  width: 100%;
  height: 72px;
  padding: 10px 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 13px;
  line-height: 1.5;
  color: #3b3a36;
}

.edit-note :deep(textarea) {
  width: 100%;
  height: 100%;
  font-size: 13px;
  line-height: 1.5;
  color: #3b3a36;
  background-color: transparent;
}

.empty,
.empty-small {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: #8a8175;
}

.error-box {
  margin-top: 16px;
  padding: 12px;
  background-color: #f3e3dc;
  border: 2px solid #b96a5b;
}

.error-text {
  display: block;
  margin-bottom: 10px;
  font-size: 12px;
  line-height: 1.5;
  color: #7a3f34;
}

.bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: var(--window-bottom, 0px);
  z-index: 20;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  background-color: #f5f0e6;
  border-top: 2px solid #3b3a36;
}

.pixel-input {
  height: 44px;
  padding: 0 12px;
  background-color: #fffdf7;
  border: 2px solid #3b3a36;
  font-size: 14px;
  color: #3b3a36;
}

.pixel-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: 14px;
  color: #3b3a36;
  background-color: transparent;
}

.field-label {
  display: block;
  margin: 14px 0 8px;
  font-size: 12px;
  color: #6f6a60;
}

.seg {
  display: flex;
}

.seg-item {
  flex: 1;
  margin-right: 6px;
  padding: 8px 0;
  text-align: center;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
}

.seg-item:last-child {
  margin-right: 0;
}

.seg-item.is-active {
  background-color: #e6eadf;
  box-shadow: inset 0 0 0 2px #6b7f63;
}

.seg-label {
  display: block;
  font-size: 13px;
  font-weight: 700;
  color: #3b3a36;
}

.seg-xp {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  color: #6f6a60;
}

.modal-actions {
  display: flex;
  margin-top: 16px;
}

.modal-actions > * {
  flex: 1;
}

.modal-actions > *:first-child {
  margin-right: 8px;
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

.levelup {
  padding: 8px 0 18px;
  text-align: center;
}

.levelup-title {
  display: block;
  font-size: 26px;
  font-weight: 700;
  color: #6b7f63;
}

.levelup-sub {
  display: block;
  margin-top: 8px;
  font-size: 13px;
  color: #3b3a36;
}

.levelup-source {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: #6f6a60;
}

.levelup-note {
  display: block;
  margin-top: 10px;
  font-size: 11px;
  line-height: 1.6;
  color: #8a8175;
}

.toast {
  position: fixed;
  top: 72px;
  left: 50%;
  z-index: 200;
  padding: 8px 16px;
  background-color: #3b3a36;
  border: 2px solid #fbf7ed;
  transform: translateX(-50%);
}

.toast-text {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 1px;
  color: #fbf7ed;
}
</style>
