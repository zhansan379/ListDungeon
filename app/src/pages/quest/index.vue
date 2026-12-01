<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { onPageScroll, onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelProgress from '@/components/pixel/PixelProgress.vue';
import DragScrollLock from '@/components/DragScrollLock.vue';
import TagFilterBar from '@/components/TagFilterBar.vue';
import TaskSteps from '@/components/TaskSteps.vue';
import TabBar from '@/components/TabBar.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import { useQuestStore } from '@/stores/quest';
import { useTabNavStore } from '@/stores/tabNav';
import { parseTaskTags } from '@/domain/taskMeta';
import { localDate, shiftLocalDate } from '@/domain/time';
import { xpForDifficultyValue } from '@/domain/xp';
import { fireLevelUpConfetti } from '@/platform/confetti';
import { sceneryForSession } from '@/platform/scenery';
import { getTimeZone } from '@/platform/device';
import type { TaskListItem } from '@/data/services/taskService';

const theme = usePageTheme();
const quest = useQuestStore();
const tabNav = useTabNavStore();

const heroImage = sceneryForSession();
const showFuture = ref(false);

const COLLAPSE_PX = 104;
const scrollTop = ref(0);
const pull = ref(0);
const pulling = ref(false);
const releasing = ref(false);
const snapping = ref(false);
let touchStartY = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;
let snapTimer: ReturnType<typeof setTimeout> | undefined;
/** 手指是否还在屏幕上；按住期间不自动吸附 */
let touchActive = false;

const progress = computed(() =>
  Math.min(1, Math.max(0, scrollTop.value / COLLAPSE_PX)),
);

const heroStyle = computed(() => {
  const shift = Math.min(scrollTop.value, COLLAPSE_PX) * 0.5;
  return {
    transform: `translateX(-50%) translateY(${
      shift + pull.value * 0.3
    }px) scale(${1 + pull.value / 700})`,
  };
});

const dimStyle = computed(() => ({
  opacity: String(progress.value * 0.4),
}));

const titleStyle = computed(() => ({
  transform: `translateY(${progress.value * -6}px) scale(${
    1 - progress.value * 0.5
  })`,
  opacity: String(Math.max(0, 1 - progress.value * 1.35)),
}));

const fadeStyle = computed(() => ({
  opacity: String(Math.max(0, 1 - progress.value * 1.7)),
}));

const navBgStyle = computed(() => {
  const p = progress.value;
  return {
    opacity: String(p),
    backdropFilter: `blur(${p * 14}px)`,
    WebkitBackdropFilter: `blur(${p * 14}px)`,
  };
});

const navTitleStyle = computed(() => ({
  opacity: String(Math.max(0, (progress.value - 0.55) / 0.45)),
}));

function settle(target: number): void {
  if (snapping.value) return;
  snapping.value = true;
  if (idleTimer) clearTimeout(idleTimer);
  if (snapTimer) clearTimeout(snapTimer);
  // #ifndef H5
  uni.pageScrollTo({
    scrollTop: target,
    duration: 180,
    fail: () => undefined,
  });
  // #endif
  // #ifdef H5
  window.scrollTo(0, target);
  document.documentElement.scrollTop = target;
  // #endif
  scrollTop.value = target;
  if (idleTimer) clearTimeout(idleTimer);
  snapTimer = setTimeout(() => {
    snapping.value = false;
  }, 400);
}

function maybeSettle(): void {
  if (snapping.value || pulling.value) return;
  const top = scrollTop.value;
  if (top <= 0 || top >= COLLAPSE_PX) return;

  // 中间区域保持用户滚到的位置，只在非常贴近两端时补正，
  // 否则滚动过程中会突然自动吸附，看起来像页面自己跳动。
  if (top < 2) {
    settle(0);
  } else if (top > COLLAPSE_PX - 2) {
    settle(COLLAPSE_PX);
  }
}

function onHeroTouchStart(event: {
  touches?: Array<{ clientY?: number }>;
}): void {
  touchActive = true;
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  if (draggingId.value || armed.value) return;
  touchStartY = event.touches?.[0]?.clientY ?? 0;
  pulling.value = scrollTop.value <= 0;
  if (!pulling.value) return;
  pull.value = 0;
}

function onHeroTouchMove(event: {
  touches?: Array<{ clientY?: number }>;
}): void {
  if (draggingId.value || armed.value || !pulling.value) return;
  const y = event.touches?.[0]?.clientY ?? touchStartY;
  pull.value = Math.max(0, y - touchStartY);
  if (releaseTimer) clearTimeout(releaseTimer);
  releasing.value = false;
}

function onHeroTouchEnd(): void {
  touchActive = false;
  if (draggingId.value || armed.value) return;
  if (pulling.value) {
    pulling.value = false;
    pull.value = 0;
    releasing.value = true;
    releaseTimer = setTimeout(() => {
      releasing.value = false;
    }, 240);
  }
  maybeSettle();
}

function applyScroll(top: number): void {
  scrollTop.value = top;

  // 手指还在屏幕上（哪怕暂时停住）不自动吸附，松手后才决定
  if (pulling.value || snapping.value || touchActive) return;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    maybeSettle();
  }, 240);
}

// #ifndef H5
onPageScroll((event) => {
  applyScroll(event.scrollTop);
});
// #endif

function onDomScroll(): void {
  if (typeof document === 'undefined') return;
  const top =
    document.body?.scrollTop ||
    document.documentElement?.scrollTop ||
    (typeof window !== 'undefined' ? window.scrollY : 0) ||
    0;
  applyScroll(top);
}

onMounted(() => {
  // #ifdef H5
  document.addEventListener('scroll', onDomScroll, true);
  // #endif
});

onUnmounted(() => {
  // #ifdef H5
  document.removeEventListener('scroll', onDomScroll, true);
  // #endif
  if (idleTimer) clearTimeout(idleTimer);
  if (snapTimer) clearTimeout(snapTimer);
  if (releaseTimer) clearTimeout(releaseTimer);
});
const {
  tasks,
  openTasks,
  futureTasks,
  doneTasks,
  character,
  loading,
  busy,
  error,
  toast,
} = storeToRefs(quest);

watch(
  () => quest.levelUp,
  (value) => {
    if (value) fireLevelUpConfetti(theme.theme);
  },
);

/** 每次进入冒险任务页随机换一句，避免连续两句重复。 */
const MOTTOS = [
  '今天先完成一件小事。',
  '先做五分钟，剩下的会自己动起来。',
  '进度不是速度，是别停下。',
  '一次只专注一个目标。',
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
  armed,
  rowStyle,
  suppressClick,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onMouseDown,
} = useDragReorder({
  rowSelector: '.task-row.is-open',
  // 筛选时列表是子集，按子集排序会打乱整体顺序，直接禁用拖拽
  ids: () => (filtering.value ? [] : openTasks.value.map((task) => task.id)),
  commit: (orderedIds) => quest.reorder(orderedIds),
});

// 长按确认拖拽后关闭下拉回弹，避免拖动时头图被 pull 放大
watch(armed, (value) => {
  if (!value) return;
  pulling.value = false;
  pull.value = 0;
  releasing.value = false;
  if (releaseTimer) clearTimeout(releaseTimer);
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

/** 按任务标签多选筛选，三个分区一起收敛；空选表示不筛。 */
const activeTags = ref<string[]>([]);
const filtering = computed(() => activeTags.value.length > 0);

function filterByTags(list: TaskListItem[]): TaskListItem[] {
  if (activeTags.value.length === 0) return list;
  return list.filter((task) =>
    parseTaskTags(task.tags).some((tag) => activeTags.value.includes(tag)),
  );
}

const filteredOpenTasks = computed(() => filterByTags(displayOpenTasks.value));
const filteredFutureTasks = computed(() => filterByTags(futureTasks.value));
const filteredDoneTasks = computed(() => filterByTags(doneTasks.value));
const noTagMatches = computed(
  () =>
    filtering.value &&
    filteredOpenTasks.value.length === 0 &&
    filteredFutureTasks.value.length === 0 &&
    filteredDoneTasks.value.length === 0,
);

/** 主页已完成只展示最近 7 天，更早的进档案页。 */
const DONE_WINDOW_DAYS = 7;

function completedAt(task: TaskListItem): number {
  return task.completed_at ?? task.updated_at;
}

function localDayOf(timestamp: number): string {
  return localDate(timestamp, getTimeZone());
}

const recentDoneTasks = computed(() => {
  const cutoff = shiftLocalDate(
    localDayOf(Date.now()),
    -(DONE_WINDOW_DAYS - 1),
  );
  return doneTasks.value.filter(
    (task) => localDayOf(completedAt(task)) >= cutoff,
  );
});
const filteredRecentDone = computed(() => filterByTags(recentDoneTasks.value));
const olderDoneCount = computed(
  () => filteredDoneTasks.value.length - filteredRecentDone.value.length,
);
const showDoneSection = computed(
  () =>
    filteredDoneTasks.value.length > 0 ||
    (!filtering.value && doneTasks.value.length > 0),
);

/** 标签清单与数量按全部任务的标签统计，筛选后仍然知道每个标签有多少条。 */
const tagFilters = computed(() => {
  const counts = new Map<string, number>();
  for (const task of tasks.value) {
    for (const tag of parseTaskTags(task.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort(
      (a, b) =>
        b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0),
    );
});

/** 数字变化或点选标签时，数量跳动由 TagFilterBar 自己处理。 */
watch(tagFilters, (next) => {
  const tags = new Set(next.map((item) => item.tag));
  if (activeTags.value.some((tag) => !tags.has(tag))) {
    activeTags.value = activeTags.value.filter((tag) => tags.has(tag));
  }
});

function isTagActive(tag: string): boolean {
  return activeTags.value.includes(tag);
}

function toggleTag(tag: string): void {
  activeTags.value = isTagActive(tag)
    ? activeTags.value.filter((item) => item !== tag)
    : [...activeTags.value, tag];
}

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

function openHistory(): void {
  uni.navigateTo({ url: '/pages/quest/history' });
}

function taskXp(task: TaskListItem): number {
  return xpForDifficultyValue(task.difficulty);
}

function futureLabel(task: TaskListItem): string {
  if (task.due_at === null) return '未来';
  const zone = getTimeZone();
  const date = localDate(task.due_at, zone);
  const today = localDate(Date.now(), zone);
  if (date === today) return '今天';
  if (date === shiftLocalDate(today, 1)) return '明天';
  if (date === shiftLocalDate(today, 2)) return '后天';
  return date.slice(5);
}

function notYet(): void {
  uni.showToast({ title: '这一期还没到期', icon: 'none' });
}

/** 筛选时「未来」自动展开，避免结果藏在折叠区里。 */
function toggleFuture(): void {
  if (filtering.value) return;
  showFuture.value = !showFuture.value;
}

function openEdit(task: TaskListItem): void {
  uni.navigateTo({
    url: `/pages/quest/editor?mode=edit&id=${task.id}`,
  });
}

const taskSheetVisible = ref(false);
const sheetTask = ref<TaskListItem | null>(null);

const taskSheetItems: ActionSheetItem[] = [
  { key: 'edit', label: '编辑任务' },
  { key: 'delete', label: '删除任务', danger: true },
];

function openTaskActions(task: TaskListItem): void {
  sheetTask.value = task;
  taskSheetVisible.value = true;
}

function onTaskSheetSelect(key: string): void {
  const task = sheetTask.value;
  if (!task) return;
  if (key === 'edit') openEdit(task);
  else if (key === 'delete') void removeTask(task);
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
    @touchstart="onHeroTouchStart"
    @touchmove="onHeroTouchMove"
    @touchend="onHeroTouchEnd"
    @touchcancel="onHeroTouchEnd"
  >
    <DragScrollLock :active="armed" />
    <view class="quest-nav">
      <view class="quest-nav-bg" :style="navBgStyle" />
      <view class="quest-nav-inner">
        <text class="quest-nav-title" :style="navTitleStyle">冒险任务Todo</text>
        <view class="quest-nav-actions" :style="navTitleStyle">
          <text class="quest-nav-level">Lv.{{ character.level.level }}</text>
          <view class="quest-nav-add" @click="openAddDialog"
            ><text class="icon-plus">+</text></view
          >
        </view>
      </view>
    </view>

    <image
      class="quest-hero"
      :class="{ 'is-releasing': releasing }"
      :src="heroImage"
      mode="aspectFill"
      :style="heroStyle"
    />
    <view class="quest-hero-dim" :style="dimStyle" />
    <view class="quest-hero-mask" />

    <view class="quest-hero-copy">
      <view class="hero-top">
        <text class="hero-eyebrow" :style="fadeStyle"
          >待完成 {{ openTasks.length
          }}{{ futureTasks.length ? ` · 未来 ${futureTasks.length}` : '' }} ·
          已完成 {{ doneTasks.length }}</text
        >
        <view class="quest-add" @click="openAddDialog">
          <view class="quest-add-icon"><text class="icon-plus">+</text></view>
          <text class="quest-add-text">接受委托</text>
        </view>
      </view>
      <text class="hero-title" :style="titleStyle">冒险任务Todo</text>
      <text class="hero-sub" :style="fadeStyle">{{ motto }}</text>
      <view class="chip-row hero-chips" :style="fadeStyle">
        <text v-if="character.streak > 0" class="chip"
          >连续 {{ character.streak }} 天</text
        >
        <text class="chip"
          >今日 {{ character.today.taskCount }} 项 ·
          {{ character.today.xpGained }} XP</text
        >
      </view>
    </view>

    <view class="quest-sheet">
      <view class="sheet-grip" />

      <view class="sheet-progress">
        <view class="progress-row">
          <text class="progress-level">Lv.{{ character.level.level }}</text>
          <view class="progress-bar">
            <PixelProgress
              :value="character.level.currentLevelXP"
              :max="character.level.needXP"
            />
          </view>
          <text class="progress-value">
            {{
              character.level.isMax
                ? 'MAX'
                : `${character.level.currentLevelXP} / ${character.level.needXP} XP`
            }}
          </text>
        </view>
      </view>

      <TagFilterBar
        class="quest-filter"
        :options="tagFilters"
        :active="activeTags"
        @toggle="toggleTag"
      />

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
            <text class="section-title">待完成</text>
            <text v-if="!filtering && openTasks.length > 1" class="section-hint"
              >长按拖动排序</text
            >
            <text class="section-count">{{ filteredOpenTasks.length }}</text>
          </view>

          <view
            v-for="task in filteredOpenTasks"
            :key="task.id"
            class="task-row is-open"
            :class="{
              'is-busy': busy,
              'is-dragging': draggingId === task.id,
            }"
            :style="rowStyle(task.id)"
            @click="onRowClick(task)"
            @touchstart="onTouchStart(task.id, $event)"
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
            没有待办。点下面「＋ 接受委托」，写下第一件事。
          </view>
          <view v-else-if="noTagMatches" class="empty-small">
            没有带这些标签的任务。
          </view>
        </view>

        <view
          v-if="filteredFutureTasks.length > 0"
          class="section future-section"
        >
          <view class="section-head future-head" @click="toggleFuture">
            <text class="section-title">未来</text>
            <text v-if="!filtering" class="section-hint">{{
              showFuture ? '收起' : '展开'
            }}</text>
            <text class="section-count">{{ filteredFutureTasks.length }}</text>
          </view>

          <template v-if="filtering || showFuture">
            <view
              v-for="task in filteredFutureTasks"
              :key="task.id"
              class="task-row is-future"
              @click="notYet"
            >
              <view class="check is-future" />
              <view class="task-body">
                <view class="task-title-line">
                  <text class="task-title">{{ task.title }}</text>
                  <text class="task-xp">+{{ taskXp(task) }}</text>
                </view>
                <view class="chip-row">
                  <text class="chip">{{ futureLabel(task) }}</text>
                  <text
                    v-for="tag in parseTaskTags(task.tags)"
                    :key="tag"
                    class="chip"
                    >{{ tag }}</text
                  >
                </view>
              </view>
              <text class="task-menu" @click.stop="openTaskActions(task)"
                >⋯</text
              >
            </view>
          </template>
        </view>

        <view v-if="showDoneSection" class="section">
          <view class="section-head">
            <text class="section-title">已完成</text>
            <view class="section-tail">
              <text
                v-if="olderDoneCount > 0"
                class="section-link"
                @click="openHistory"
                >更早 {{ olderDoneCount }} ›</text
              >
              <text
                v-if="filteredRecentDone.length > 0"
                class="section-count"
                >{{ filteredRecentDone.length }}</text
              >
            </view>
          </view>

          <view
            v-for="task in filteredRecentDone"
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
          >继续冒险</PixelButton
        >
      </view>
    </view>

    <view v-if="toast" class="toast">
      <text class="toast-text">{{ toast.text }}</text>
    </view>

    <ActionSheet
      :visible="taskSheetVisible"
      :items="taskSheetItems"
      @select="onTaskSheetSelect"
      @close="taskSheetVisible = false"
    />

    <TabBar />
  </view>
</template>

<style scoped>
.quest-page {
  position: relative;
  padding: 27vh 16px 120px;
}

.quest-hero {
  position: fixed;
  top: -52px;
  left: 50%;
  z-index: 0;
  width: 100vw;
  height: calc(30vh + 52px);
  transform: translateX(-50%);
  transform-origin: center top;
}

.quest-hero.is-releasing {
  transition: transform 0.22s ease;
}

.quest-hero-dim {
  position: fixed;
  top: 0;
  left: 50%;
  z-index: 1;
  width: 100vw;
  height: 30vh;
  background-color: #000000;
  transform: translateX(-50%);
  pointer-events: none;
}

.quest-nav {
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  height: calc(50px + env(safe-area-inset-top));
  padding-top: env(safe-area-inset-top);
  pointer-events: none;
}

.quest-nav-inner {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-right: max(16px, calc((100vw - 560px) / 2 + 16px));
  padding-left: max(16px, calc((100vw - 560px) / 2 + 16px));
}

.quest-nav-actions {
  display: flex;
  align-items: center;
}

.quest-nav-level {
  margin-right: 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ld-ink);
  letter-spacing: 0.5px;
}

.quest-nav-add {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  font-size: 18px;
  line-height: 1;
  color: var(--ld-on-ink);
  background-color: var(--ld-ink);
  border-radius: 999px;
  pointer-events: auto;
}

.quest-nav-bg {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background-color: var(--ld-bg);
  border-bottom: 1px solid var(--ld-line);
}

.quest-nav-title {
  position: relative;
  font-size: 17px;
  font-weight: 600;
  color: var(--ld-ink);
}

.quest-hero-mask {
  position: fixed;
  top: 0;
  left: 50%;
  z-index: 0;
  width: 100vw;
  height: 30vh;
  transform: translateX(-50%);
  background: linear-gradient(
    180deg,
    rgba(0, 0, 0, 0.55) 0%,
    rgba(0, 0, 0, 0.22) 46%,
    rgba(0, 0, 0, 0) 82%
  );
  pointer-events: none;
}

.quest-hero-copy {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  z-index: 3;
  padding: calc(10px + env(safe-area-inset-top)) 16px 0;
}

.hero-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.hero-eyebrow {
  font-size: 10px;
  letter-spacing: 1px;
  color: rgba(255, 255, 255, 0.85);
}

.hero-title {
  display: block;
  margin-top: 6px;
  font-size: 30px;
  font-weight: 700;
  line-height: 1.2;
  color: #ffffff;
  transform-origin: left top;
  will-change: transform, opacity;
}

.hero-sub {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.92);
}

.hero-chips {
  margin-top: 8px;
}

.hero-chips .chip {
  color: #ffffff;
  background-color: rgba(0, 0, 0, 0.28);
  border-color: rgba(255, 255, 255, 0.35);
}

.quest-sheet {
  position: relative;
  z-index: 2;
  min-height: 68vh;
  margin: 0 -16px;
  padding: 18px 16px 0;
  background-color: var(--ld-bg);
  border-radius: 26px 26px 0 0;
  box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.1);
}

.sheet-grip {
  width: 40px;
  height: 4px;
  margin: 0 auto 10px;
  background-color: var(--ld-muted);
  border-radius: 999px;
  opacity: 0.35;
}

.sheet-progress {
  margin: 6px 0 4px;
}

.progress-row {
  display: flex;
  align-items: center;
}

.progress-level {
  flex-shrink: 0;
  margin-right: 8px;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--ld-ink);
  font-variant-numeric: tabular-nums;
}

.progress-bar {
  flex: 1;
  min-width: 0;
}

.progress-value {
  flex-shrink: 0;
  margin-left: 8px;
  font-size: 10px;
  color: var(--ld-text-soft);
  font-variant-numeric: tabular-nums;
}

/* 经验条：主色渐变缓慢流动，只在本页生效 */
.progress-bar :deep(.fill) {
  background-color: var(--ld-accent);
  background-image: linear-gradient(
    90deg,
    var(--ld-accent-dark) 0%,
    var(--ld-accent) 42%,
    var(--ld-accent-strong) 100%
  );
  background-size: 220% 100%;
  animation: exp-flow 4.2s ease-in-out infinite;
}

@keyframes exp-flow {
  0% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0% 50%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .progress-bar :deep(.fill) {
    animation: none;
  }
}

/* 标签筛选用 TagFilterBar，组件只负责胶囊本身，这里控制与经验条的间距 */
.quest-filter {
  margin: 10px 0 2px;
}

.quest-add {
  display: flex;
  align-items: center;
  margin: 2px 0 0 12px;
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
  border: 1px solid var(--ld-muted);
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

.section-tail {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

.section-link {
  font-size: 11px;
  color: var(--ld-accent);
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
  box-shadow: var(--ld-drag-shadow);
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

.check.is-future {
  background-color: transparent;
  border-style: dashed;
}

.future-head {
  cursor: pointer;
}

.future-section .is-future {
  opacity: 0.88;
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
