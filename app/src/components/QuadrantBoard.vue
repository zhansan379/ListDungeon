<script setup lang="ts">
import { computed, getCurrentInstance, onBeforeUnmount, ref } from 'vue';
import { onHide } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import DragScrollLock from '@/components/DragScrollLock.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import QuestTaskRow from '@/components/QuestTaskRow.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { useQuestStore } from '@/stores/quest';
import { parseTaskTags } from '@/domain/taskMeta';
import { vibrateShort } from '@/platform/feedback';
import {
  groupByQuadrant,
  parseQuadrant,
  quadrantLabel,
  type Quadrant,
} from '@/domain/quadrant';
import type { TaskListItem } from '@/data/services/taskService';

const props = withDefaults(
  defineProps<{
    /** 首页标签筛选，空数组表示不筛 */
    activeTags?: string[];
  }>(),
  {
    activeTags: () => [],
  },
);

const emit = defineEmits<{
  showList: [];
  history: [];
  assign: [quadrant: Quadrant];
  /** 任务操作交给页面根节点，避免固定在页面内被底栏盖住 */
  menu: [task: TaskListItem];
}>();

const { t } = useI18n();

/** 参考图顺序：上排 重要不紧急 / 重要且紧急，下排 不重要但紧急 / 不重要不紧急 */
const DISPLAY_ORDER: Quadrant[] = ['q2', 'q1', 'q3', 'q4'];

const quest = useQuestStore();
const { openTasks, busy } = storeToRefs(quest);
const instance = getCurrentInstance();

const focusedQuadrant = ref<Quadrant | null>(null);

/**
 * 拖拽落点先本地生效，等 setQuadrant 写完库再交回 store。
 * App 端 SQLite 是异步桥调用，刷新前会有一两百毫秒的窗口，
 * 若直接等 store，任务会先以原样回到旧象限闪一下再跳过去。
 */
const pendingQuadrants = ref<
  Record<string, { quadrant: Quadrant; token: number }>
>({});
let pendingSeq = 0;

const dragTask = ref<TaskListItem | null>(null);
const dragFrom = ref<Quadrant | null>(null);
const dragPoint = ref({ x: 0, y: 0 });
const dragOver = ref<Quadrant | null>(null);
const dragActive = ref(false);
const dragArmed = ref(false);

function compareDue(a: TaskListItem, b: TaskListItem): number {
  const ad = a.due_at ?? a.start_at ?? Number.MAX_SAFE_INTEGER;
  const bd = b.due_at ?? b.start_at ?? Number.MAX_SAFE_INTEGER;
  return (
    ad - bd ||
    a.sort_order - b.sort_order ||
    (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)
  );
}

/** 只展示已开始（逾期、今天、无日期）的未完成任务；未来任务留在列表的未来区。 */
const groups = computed(() => {
  const sorted = [...openTasks.value]
    .map((task) => {
      const pending = pendingQuadrants.value[task.id];
      if (!pending || pending.quadrant === task.quadrant) return task;
      return { ...task, quadrant: pending.quadrant };
    })
    .filter((task) => {
      if (props.activeTags.length === 0) return true;
      const tags = parseTaskTags(task.tags);
      return tags.some((tag) => props.activeTags.includes(tag));
    })
    .sort(compareDue);
  return groupByQuadrant(sorted);
});

const quadrantGroups = computed(() => {
  const byKey = new Map(
    groups.value
      .filter((group) => group.key !== null)
      .map((group) => [group.key as Quadrant, group]),
  );

  return DISPLAY_ORDER.map((key) => {
    const group = byKey.get(key);
    return {
      key,
      meta: { key, label: quadrantLabel(key) },
      tasks: group?.tasks ?? [],
    };
  });
});

const focusedGroup = computed(() =>
  focusedQuadrant.value
    ? (quadrantGroups.value.find(
        (group) => group.key === focusedQuadrant.value,
      ) ?? null)
    : null,
);

function focusQuadrant(key: Quadrant): void {
  focusedQuadrant.value = focusedQuadrant.value === key ? null : key;
}

function complete(task: TaskListItem): void {
  void quest.toggleTask(task);
}

interface CellRect {
  key: Quadrant;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const LONG_PRESS_MS = 350;
const MOUSE_PRESS_MS = 280;
const MOVE_SLOP = 10;

let cellRects: CellRect[] = [];
let dragSession = 0;
let lastDragAt = 0;
let lastDragTaskId = '';

let touchTimer: ReturnType<typeof setTimeout> | undefined;
let touchStart = { x: 0, y: 0 };
let lastTouchAt = 0;

let mouseTimer: ReturnType<typeof setTimeout> | undefined;
let mouseStart = { x: 0, y: 0 };
let mouseListening = false;

function pointXY(event: any): { x: number; y: number } {
  const touch = event?.touches?.[0] ?? event?.changedTouches?.[0];
  if (touch) {
    return {
      x: Number(touch.clientX ?? touch.pageX ?? 0),
      y: Number(touch.clientY ?? touch.pageY ?? 0),
    };
  }
  return {
    x: Number(event?.clientX ?? 0),
    y: Number(event?.clientY ?? 0),
  };
}

function cancelTouchTimer(): void {
  if (touchTimer) {
    clearTimeout(touchTimer);
    touchTimer = undefined;
  }
}

function cancelMouseTimer(): void {
  if (mouseTimer) {
    clearTimeout(mouseTimer);
    mouseTimer = undefined;
  }
}

function removeMouseListeners(): void {
  if (!mouseListening || typeof window === 'undefined') return;
  window.removeEventListener('mousemove', onWindowMouseMove);
  window.removeEventListener('mouseup', onWindowMouseUp);
  mouseListening = false;
}

function measureCells(): Promise<CellRect[]> {
  return new Promise((resolve) => {
    const query = uni.createSelectorQuery();
    const scoped = instance?.proxy ? query.in(instance.proxy as any) : query;
    scoped
      .selectAll('.quadrant-cell')
      .boundingClientRect((result: any) => {
        const list = Array.isArray(result) ? result : [];
        const keys = quadrantGroups.value.map((group) => group.key);
        resolve(
          list
            .map((rect: any, index: number) => ({
              key: keys[index],
              left: Number(rect.left),
              top: Number(rect.top),
              right: Number(rect.right),
              bottom: Number(rect.bottom),
            }))
            .filter((rect) => Boolean(rect.key)),
        );
      })
      .exec();
  });
}

function updateDragTarget(point: { x: number; y: number }): void {
  dragPoint.value = point;
  const hit = cellRects.find(
    (rect) =>
      point.x >= rect.left &&
      point.x <= rect.right &&
      point.y >= rect.top &&
      point.y <= rect.bottom,
  );
  dragOver.value = hit?.key ?? null;
}

async function beginDrag(
  task: TaskListItem,
  point: { x: number; y: number },
): Promise<void> {
  const token = ++dragSession;
  dragTask.value = task;
  dragFrom.value = parseQuadrant(task.quadrant);
  dragPoint.value = point;
  dragOver.value = null;
  dragArmed.value = true;
  // 从长按确认开始就标记，避免测距期间松手后合成 click。
  lastDragAt = Date.now();
  lastDragTaskId = task.id;
  vibrateShort();

  const rects = await measureCells();
  if (token !== dragSession) return;
  cellRects = rects;
  dragActive.value = true;
  updateDragTarget(point);
}

function resetDrag(): void {
  dragSession += 1;
  cancelTouchTimer();
  cancelMouseTimer();
  removeMouseListeners();
  dragArmed.value = false;
  dragActive.value = false;
  dragTask.value = null;
  dragFrom.value = null;
  dragOver.value = null;
  cellRects = [];
}

function finishDrag(): void {
  if (!dragActive.value) {
    resetDrag();
    return;
  }

  const task = dragTask.value;
  const target = dragOver.value;
  const from = dragFrom.value;
  const shouldMove = Boolean(task && target && target !== from);

  // 只要发生过拖拽，无论是否换象限，都抑制松手后的合成 click。
  lastDragAt = Date.now();
  resetDrag();
  if (!shouldMove || !task || !target) return;

  // 先本地换象限，避免等数据库刷新期间任务在原位闪一下。
  const token = ++pendingSeq;
  pendingQuadrants.value = {
    ...pendingQuadrants.value,
    [task.id]: { quadrant: target, token },
  };
  void quest.setQuadrant(task.id, target).finally(() => {
    const current = pendingQuadrants.value[task.id];
    // 期间又拖了一次：让最新一次负责收尾。
    if (!current || current.token !== token) return;
    const next = { ...pendingQuadrants.value };
    delete next[task.id];
    pendingQuadrants.value = next;
  });
}

function onTaskClick(task: TaskListItem): void {
  if (dragArmed.value || dragActive.value) return;
  if (Date.now() - lastDragAt < 800 && task.id === lastDragTaskId) {
    return;
  }
  complete(task);
}

function onTaskTouchStart(task: TaskListItem, event: any): void {
  lastTouchAt = Date.now();
  if (dragArmed.value || dragTask.value) return;
  const point = pointXY(event);
  touchStart = point;
  cancelTouchTimer();
  touchTimer = setTimeout(() => {
    touchTimer = undefined;
    void beginDrag(task, touchStart);
  }, LONG_PRESS_MS);
}

function onTaskTouchMove(event: any): void {
  if (dragActive.value) {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    updateDragTarget(pointXY(event));
    return;
  }
  if (!touchTimer) return;
  const point = pointXY(event);
  const dx = point.x - touchStart.x;
  const dy = point.y - touchStart.y;
  if (dx * dx + dy * dy > MOVE_SLOP * MOVE_SLOP) cancelTouchTimer();
}

function onTaskTouchEnd(event?: any): void {
  cancelTouchTimer();
  if (dragActive.value) {
    // 阻止触摸端在 touchend 后合成 click。
    event?.preventDefault?.();
    finishDrag();
    return;
  }
  if (dragArmed.value) {
    event?.preventDefault?.();
    lastDragAt = Date.now();
    resetDrag();
  }
}

function onWindowMouseMove(event: MouseEvent): void {
  if (dragActive.value) {
    event.preventDefault();
    updateDragTarget(pointXY(event));
    return;
  }
  const dx = event.clientX - mouseStart.x;
  const dy = event.clientY - mouseStart.y;
  if (dx * dx + dy * dy > MOVE_SLOP * MOVE_SLOP) cancelMouseTimer();
}

function onWindowMouseUp(): void {
  if (dragActive.value) {
    finishDrag();
    return;
  }
  if (dragArmed.value) {
    lastDragAt = Date.now();
    resetDrag();
    return;
  }
  cancelMouseTimer();
  removeMouseListeners();
}

function onTaskMouseDown(task: TaskListItem, event: MouseEvent): void {
  if (typeof window === 'undefined') return;
  // 触摸后浏览器合成的 mouse 事件不要再次触发长按
  if (Date.now() - lastTouchAt < 800) return;
  if (dragArmed.value || dragTask.value) return;
  cancelMouseTimer();
  removeMouseListeners();
  mouseStart = { x: event.clientX, y: event.clientY };
  window.addEventListener('mousemove', onWindowMouseMove);
  window.addEventListener('mouseup', onWindowMouseUp);
  mouseListening = true;
  mouseTimer = setTimeout(() => {
    mouseTimer = undefined;
    void beginDrag(task, mouseStart);
  }, MOUSE_PRESS_MS);
}

onHide(resetDrag);
onBeforeUnmount(resetDrag);

function openAssignSheet(quadrant: Quadrant): void {
  emit('assign', quadrant);
}
</script>

<template>
  <view class="quadrant-board-wrap">
    <DragScrollLock :active="dragArmed || dragActive" />

    <view class="quadrant-head">
      <text class="quadrant-head-title">{{
        t('components.quadrantTitle')
      }}</text>
      <view class="quadrant-head-actions">
        <view class="quadrant-history-entry" @click="emit('history')">
          <view class="history-entry-icon">
            <view class="history-entry-ring is-left" />
            <view class="history-entry-ring is-right" />
            <view class="history-entry-rule" />
          </view>
          <PixelIcon
            class="quadrant-history-pixel"
            name="calendar"
            :size="18"
          />
        </view>
        <view class="quadrant-list-toggle" @click="emit('showList')">
          <view class="list-icon">
            <view v-for="n in 3" :key="n" class="list-row">
              <view class="list-dot" />
              <view class="list-line" />
            </view>
          </view>
          <PixelIcon class="quadrant-list-pixel" name="list" :size="18" />
        </view>
      </view>
    </view>

    <view v-if="!focusedQuadrant" class="quadrant-grid">
      <view
        v-for="group in quadrantGroups"
        :key="group.key"
        class="quadrant-cell"
        :class="[
          `is-${group.key}`,
          { 'is-drop-target': dragOver === group.key },
        ]"
      >
        <view class="quadrant-cell-head" @click="focusQuadrant(group.key)">
          <text class="quadrant-cell-title">{{ group.meta.label }}</text>
          <view class="quadrant-add" @click.stop="openAssignSheet(group.key)"
            ><ThemeIcon name="plus" glyph="+" :size="14" tone="current"
          /></view>
        </view>

        <view class="quadrant-list">
          <view
            v-for="task in group.tasks"
            :key="task.id"
            class="quadrant-task"
            :class="{ 'is-dragging': dragTask?.id === task.id }"
            @touchstart.stop="onTaskTouchStart(task, $event)"
            @touchmove.stop="onTaskTouchMove($event)"
            @touchend.stop="onTaskTouchEnd"
            @touchcancel.stop="onTaskTouchEnd"
            @mousedown="onTaskMouseDown(task, $event)"
            @click="onTaskClick(task)"
          >
            <view
              class="quadrant-check"
              :class="{ 'is-busy': busy }"
              @click.stop="onTaskClick(task)"
            />
            <text class="quadrant-task-title">{{ task.title }}</text>
          </view>
        </view>
      </view>
    </view>

    <view
      v-else-if="focusedGroup"
      class="quadrant-focus"
      :class="`is-${focusedGroup.key}`"
    >
      <view
        class="quadrant-cell-head quadrant-focus-head"
        @click="focusedQuadrant = null"
      >
        <text class="quadrant-cell-title">{{ focusedGroup.meta.label }}</text>
        <view
          class="quadrant-add"
          @click.stop="openAssignSheet(focusedGroup.key)"
          ><ThemeIcon name="plus" glyph="+" :size="14" tone="current"
        /></view>
      </view>

      <view class="quadrant-focus-list">
        <QuestTaskRow
          v-for="task in focusedGroup.tasks"
          :key="task.id"
          :task="task"
          variant="open"
          :busy="busy"
          :show-quadrant="false"
          @click="complete(task)"
          @menu="emit('menu', task)"
          @step-toggle="quest.toggleStep"
        />
      </view>
    </view>

    <view
      v-if="dragTask"
      class="quadrant-drag-ghost"
      :class="dragFrom ? `is-${dragFrom}` : ''"
      :style="{ left: dragPoint.x + 'px', top: dragPoint.y + 'px' }"
    >
      <view class="quadrant-drag-check" />
      <text class="quadrant-drag-title">{{ dragTask.title }}</text>
    </view>
  </view>
</template>

<style scoped>
.quadrant-board-wrap {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.quadrant-head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  margin: 14px 16px 0;
  padding: 0 0 6px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.quadrant-head-title {
  font-size: var(--ld-fs-section);
  font-weight: 600;
  color: var(--ld-ink);
}

.quadrant-list-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  color: var(--ld-accent);
}

.quadrant-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* 与首页「待完成」标题栏同款日历图标：进入已完成任务档案 */
.quadrant-history-entry {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  color: var(--ld-accent);
}

.history-entry-icon {
  position: relative;
  width: 15px;
  height: 14px;
  border: 1.5px solid currentColor;
  border-radius: 3px;
}

.history-entry-ring {
  position: absolute;
  top: -3px;
  width: 1.5px;
  height: 4px;
  background-color: currentColor;
  border-radius: 1px;
}

.history-entry-ring.is-left {
  left: 3px;
}

.history-entry-ring.is-right {
  right: 3px;
}

.history-entry-rule {
  position: absolute;
  top: 4px;
  left: 0;
  right: 0;
  height: 1.5px;
  background-color: currentColor;
}

.list-icon {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.list-row {
  display: flex;
  align-items: center;
  gap: 2px;
}

.list-dot {
  width: 3px;
  height: 3px;
  background-color: currentColor;
  border-radius: 1px;
}

.list-line {
  width: 11px;
  height: 2px;
  background-color: currentColor;
  border-radius: 1px;
}

.quadrant-history-pixel,
.quadrant-list-pixel {
  display: none;
}

.theme-paper .history-entry-icon,
.theme-paper .list-icon {
  display: none;
}

.theme-paper .quadrant-history-pixel,
.theme-paper .quadrant-list-pixel {
  display: block;
}

.quadrant-grid {
  display: grid;
  flex: 1;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  margin-top: 0;
  overflow: hidden;
  background-color: var(--ld-panel);
}

.quadrant-grid,
.quadrant-focus {
  animation-name: quadrant-view-in;
  animation-duration: var(--ld-dur-move);
  animation-timing-function: var(--ld-ease-arrive);
}

@keyframes quadrant-view-in {
  from {
    opacity: 0.75;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .quadrant-grid,
  .quadrant-focus {
    animation: none;
  }
}

.quadrant-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background-color: var(--ld-bg);
  border-right: 1px solid var(--ld-line);
  border-bottom: 1px solid var(--ld-line);
}

.quadrant-cell:nth-child(2n) {
  border-right: none;
}

.quadrant-cell:nth-child(n + 3) {
  border-bottom: none;
}

.quadrant-cell.is-q1,
.quadrant-focus.is-q1 {
  --q-color: var(--ld-q1);
  --q-soft: var(--ld-q1-soft);
}

.quadrant-cell.is-q2,
.quadrant-focus.is-q2 {
  --q-color: var(--ld-q2);
  --q-soft: var(--ld-q2-soft);
}

.quadrant-cell.is-q3,
.quadrant-focus.is-q3 {
  --q-color: var(--ld-q3);
  --q-soft: var(--ld-q3-soft);
}

.quadrant-cell.is-q4,
.quadrant-focus.is-q4 {
  --q-color: var(--ld-q4);
  --q-soft: var(--ld-q4-soft);
}

.quadrant-cell-head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  padding: 5px 8px;
  background-color: var(--q-soft);
  border-bottom: 1px solid var(--ld-line);
}

.quadrant-cell-title {
  display: -webkit-box;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  line-height: 1.2;
  color: var(--q-color);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.quadrant-add {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin-left: 4px;
  font-size: var(--ld-fs-section);
  font-weight: 400;
  line-height: 1;
  color: var(--q-color);
  background-color: var(--ld-surface);
  border-radius: 999px;
}

.quadrant-list {
  flex: 1;
  min-height: 0;
  padding: 4px;
  overflow-y: auto;
}

.quadrant-list::-webkit-scrollbar {
  display: none;
}

.quadrant-task {
  display: flex;
  align-items: flex-start;
  margin-bottom: 4px;
  padding: 6px;
  background-color: var(--ld-panel);
  border-radius: 8px;
}

.quadrant-task:last-child {
  margin-bottom: 0;
}

.quadrant-task.is-dragging {
  opacity: 0.32;
}

.quadrant-cell.is-drop-target {
  background-color: var(--q-soft);
  box-shadow: inset 0 0 0 2px var(--q-color);
}

.quadrant-drag-ghost {
  position: fixed;
  z-index: 120;
  display: flex;
  align-items: flex-start;
  width: 220px;
  padding: 8px;
  background-color: var(--ld-panel);
  border-left: 4px solid var(--q-color);
  border-radius: 10px;
  box-shadow: 0 10px 26px var(--ld-shadow);
  pointer-events: none;
  transform: translate(-50%, -50%);
}

.quadrant-drag-ghost.is-q1 {
  --q-color: var(--ld-q1);
}

.quadrant-drag-ghost.is-q2 {
  --q-color: var(--ld-q2);
}

.quadrant-drag-ghost.is-q3 {
  --q-color: var(--ld-q3);
}

.quadrant-drag-ghost.is-q4 {
  --q-color: var(--ld-q4);
}

.quadrant-drag-check {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  margin: 0 8px 0 0;
  background-color: transparent;
  border: 2px solid var(--ld-muted);
  border-radius: 999px;
}

.quadrant-drag-title {
  flex: 1;
  min-width: 0;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.4;
  color: var(--ld-ink);
  word-break: break-word;
}

.quadrant-check {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  margin: 0 6px 0 0;
  background-color: transparent;
  border: 2px solid var(--ld-muted);
  border-radius: 999px;
}

.quadrant-check.is-busy {
  opacity: 0.55;
}

.quadrant-task-title {
  flex: 1;
  min-width: 0;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.5;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

/* 单象限聚焦：标题栏保留，任务行使用原本的 QuestTaskRow */
.quadrant-focus {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.quadrant-focus-head {
  flex-shrink: 0;
}

.quadrant-focus-list {
  flex: 1;
  min-height: 0;
  padding: 8px 16px 16px;
  overflow-y: auto;
}

.quadrant-focus-list::-webkit-scrollbar {
  display: none;
}
</style>
