<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onHide, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import LevelUpDialog from '@/components/LevelUpDialog.vue';
import LdToast from '@/components/LdToast.vue';
import DragScrollLock from '@/components/DragScrollLock.vue';
import TagFilterBar from '@/components/TagFilterBar.vue';
import QuestTaskRow from '@/components/QuestTaskRow.vue';
import QuadrantBoard from '@/components/QuadrantBoard.vue';
import QuadrantAssignSheet from '@/components/QuadrantAssignSheet.vue';
import FocusSetupSheet from '@/components/focus/FocusSetupSheet.vue';
import TabBar from '@/components/TabBar.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import { useQuestHeroScroll } from '@/composables/useQuestHeroScroll';
import { useTaskActions } from '@/composables/useTaskActions';
import { useTaskTags } from '@/composables/useTaskTags';
import { useFocusStore } from '@/stores/focus';
import { useMottoStore } from '@/stores/motto';
import { useQuestStore } from '@/stores/quest';
import { useQuestViewPrefsStore } from '@/stores/questViewPrefs';
import { useTabNavStore } from '@/stores/tabNav';
import { useUiModeStore } from '@/stores/uiMode';
import { messageOf } from '@/utils/error';
import { parseTaskTags } from '@/domain/taskMeta';
import { QUADRANTS, parseQuadrant, type Quadrant } from '@/domain/quadrant';
import { formatClock, formatCountdown, type FocusMode } from '@/domain/focus';
import { localDate, localDateToEpoch, shiftLocalDate } from '@/domain/time';
import { sceneryForSession } from '@/platform/scenery';
import { getTimeZone } from '@/platform/device';
import type { TaskListItem } from '@/data/services/taskService';

const theme = usePageTheme();
const quest = useQuestStore();
const focus = useFocusStore();
const mottoStore = useMottoStore();
const questView = useQuestViewPrefsStore();
const tabNav = useTabNavStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { version: tagVersion } = useTaskTags();

const quadrantEnabled = computed(() => questView.quadrantEnabled);
const quadrantView = ref(false);
const assignQuadrant = ref<Quadrant | null>(null);

watch(quadrantEnabled, (enabled) => {
  if (!enabled) quadrantView.value = false;
});

const heroImage = computed(() => sceneryForSession(theme.theme));
const showFuture = ref(false);

type DateSort = 'none' | 'asc' | 'desc';
const dateSort = ref<DateSort>('none');

const {
  tasks,
  openTasks,
  futureTasks,
  doneTasks,
  totalDoneCount,
  olderDoneCount: olderDoneTotal,
  olderDoneTags,
  tagCounts: storeTagCounts,
  character,
  loading,
  busy,
  error,
  toast,
} = storeToRefs(quest);

const {
  active: focusActive,
  elapsedMs: focusElapsed,
  remainingMs: focusRemaining,
} = storeToRefs(focus);

/** 顶部悬浮条上的专注倒计时/正计时 */
const focusClock = computed(() =>
  focusActive.value?.mode === 'countdown'
    ? formatCountdown(focusRemaining.value)
    : formatClock(focusElapsed.value),
);

const focusPillTitle = computed(() => {
  const timer = focusActive.value;
  if (!timer) return '';
  return timer.phase === 'break'
    ? t('quest.index.breakWith', { title: timer.taskTitle })
    : timer.taskTitle;
});

/** 专注记录写入后刷新今日经验与等级 */
watch(
  () => focus.lastResult,
  (result) => {
    if (result?.recorded) void quest.refresh();
  },
);

/** 与专注页共用同一句励志短句 */
const motto = computed(() => mottoStore.text);

const todayChip = computed(() => {
  const today = character.value.today;
  return ui.showXp
    ? t('quest.index.todayChipXp', {
        count: today.taskCount,
        xp: today.xpGained,
      })
    : t('quest.index.todayChip', { count: today.taskCount });
});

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
  ids: () =>
    filtering.value || dateSort.value !== 'none'
      ? []
      : openTasks.value.map((task) => task.id),
  commit: (orderedIds) => quest.reorder(orderedIds),
});

const {
  releasing,
  heroStyle,
  dimStyle,
  titleStyle,
  fadeStyle,
  navBgStyle,
  navTitleStyle,
  onHeroTouchStart,
  onHeroTouchMove,
  onHeroTouchEnd,
  bindDomScroll,
  unbindDomScroll,
  resetHeroGesture,
  cancelPull,
} = useQuestHeroScroll({
  isDragging: () => Boolean(draggingId.value || armed.value),
});

// 长按确认拖拽后关闭下拉回弹，避免拖动时头图被 pull 放大
watch(armed, (value) => {
  if (value) cancelPull();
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

/** 按截止日期排序（没有截止日的按开始日）；都没有的始终排在最后，同级保持手动顺序。 */
function sortByDue(list: TaskListItem[]): TaskListItem[] {
  if (dateSort.value === 'none') return list;
  const direction = dateSort.value === 'asc' ? 1 : -1;
  const stamp = (task: TaskListItem): number | null =>
    task.due_at ?? task.start_at;
  return [...list].sort((a, b) => {
    const av = stamp(a);
    const bv = stamp(b);
    if (av === null) return bv === null ? 0 : 1;
    if (bv === null) return -1;
    return (av - bv) * direction;
  });
}

const sortTitle = computed(() => {
  if (dateSort.value === 'asc') return t('quest.index.sortDateAsc');
  if (dateSort.value === 'desc') return t('quest.index.sortDateDesc');
  return t('quest.index.sortDate');
});

const sortIcon = computed(() => {
  if (dateSort.value === 'asc') return 'sort-asc';
  if (dateSort.value === 'desc') return 'sort-desc';
  return 'sort';
});

const sortGlyph = computed(() => {
  if (dateSort.value === 'asc') return '↑';
  if (dateSort.value === 'desc') return '↓';
  return '⇅';
});

function cycleDateSort(): void {
  const next: Record<DateSort, DateSort> = {
    none: 'asc',
    asc: 'desc',
    desc: 'none',
  };
  dateSort.value = next[dateSort.value];
}

const filteredOpenTasks = computed(() =>
  filterByTags(sortByDue(displayOpenTasks.value)),
);
const filteredFutureTasks = computed(() =>
  filterByTags(sortByDue(futureTasks.value)),
);

/** 主页已完成只展示最近 7 天，更早的进档案页。 */
const DONE_WINDOW_DAYS = 7;

function completedAt(task: TaskListItem): number {
  return task.completed_at ?? task.updated_at;
}

const recentDoneTasks = computed(() => {
  const today = localDate(Date.now(), getTimeZone());
  const cutoff = localDateToEpoch(
    shiftLocalDate(today, -(DONE_WINDOW_DAYS - 1)),
    0,
    0,
  );
  return doneTasks.value.filter((task) => completedAt(task) >= cutoff);
});
const filteredRecentDone = computed(() => filterByTags(recentDoneTasks.value));

/** 更早完成的数量由 store 的轻量统计提供；筛选时按标签重新算。 */
const olderDoneCount = computed(() => {
  if (!filtering.value) return olderDoneTotal.value;
  return olderDoneTags.value.filter((tags) =>
    parseTaskTags(tags).some((tag) => activeTags.value.includes(tag)),
  ).length;
});

const noTagMatches = computed(
  () =>
    filtering.value &&
    filteredOpenTasks.value.length === 0 &&
    filteredFutureTasks.value.length === 0 &&
    filteredRecentDone.value.length === 0 &&
    olderDoneCount.value === 0,
);

const showDoneSection = computed(
  () => filteredRecentDone.value.length > 0 || olderDoneCount.value > 0,
);

/** 标签清单与数量按全部任务的标签统计，筛选后仍然知道每个标签有多少条。 */
const tagFilters = computed(() => storeTagCounts.value);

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

function openAddDialog(): void {
  uni.navigateTo({ url: '/pages/quest/editor?mode=create' });
}

function showQuadrant(): void {
  quadrantView.value = true;
}

function openCalendar(): void {
  uni.navigateTo({ url: '/pages/quest/calendar' });
}

function openHistory(): void {
  uni.navigateTo({ url: '/pages/quest/calendar?filter=done' });
}

function futureLabel(task: TaskListItem): string {
  if (task.start_at === null) return t('quest.index.future');
  const zone = getTimeZone();
  const date = localDate(task.start_at, zone);
  const today = localDate(Date.now(), zone);
  if (date === today) return t('common.today');
  if (date === shiftLocalDate(today, 1)) return t('common.tomorrow');
  if (date === shiftLocalDate(today, 2)) return t('common.dayAfterTomorrow');
  return date.slice(5);
}

function notYet(): void {
  uni.showToast({ title: t('common.notStarted'), icon: 'none' });
}

/** 筛选时「未来」自动展开，避免结果藏在折叠区里。 */
function toggleFuture(): void {
  if (filtering.value) return;
  showFuture.value = !showFuture.value;
}

const {
  sheetVisible: taskSheetVisible,
  sheetTask,
  open: openTaskActions,
  select: selectTaskAction,
} = useTaskActions({
  remove: (task) => quest.removeTask(task.id),
});

const focusSetupVisible = ref(false);
const focusSetupTask = ref<TaskListItem | null>(null);

/** 只有待完成的任务能置顶；已在最前时打勾提示。 */
const taskSheetItems = computed<ActionSheetItem[]>(() => {
  const task = sheetTask.value;
  const isOpen =
    task !== null && openTasks.value.some((item) => item.id === task.id);
  const items: ActionSheetItem[] = [];
  if (isOpen) {
    const sameTask = focusActive.value?.taskId === task.id;
    items.push({
      key: 'focus',
      label: focusActive.value
        ? sameTask
          ? focusActive.value.phase === 'break'
            ? t('quest.index.viewBreak')
            : t('quest.index.viewFocus')
          : t('quest.index.viewActiveFocus')
        : t('quest.index.startFocus'),
      icon: 'play',
    });
    items.push({ key: 'pin', label: t('quest.index.pinTask') });
  }
  if (isOpen && questView.quadrantEnabled) {
    for (const meta of QUADRANTS) {
      const suffix = meta.key.toUpperCase();
      items.push({
        key: `move:${meta.key}`,
        label: t('quest.index.moveTo', {
          label: t(`domain.quadrant${suffix}`),
        }),
      });
    }
  }
  items.push({ key: 'edit', label: t('quest.index.editTask'), icon: 'edit' });
  items.push({
    key: 'delete',
    label: t('quest.index.deleteTask'),
    icon: 'trash',
    danger: true,
  });
  return items;
});

const taskSheetSelected = computed(() => {
  const task = sheetTask.value;
  if (!task) return '';
  // 开启四象限时优先标出当前象限；置顶状态由 pinTask 的 toast 兜底。
  const quadrant = parseQuadrant(task.quadrant);
  if (questView.quadrantEnabled && quadrant) return `move:${quadrant}`;
  return openTasks.value[0]?.id === task.id ? 'pin' : '';
});

function openFocusPage(): void {
  uni.navigateTo({
    url: '/pages/quest/focus',
    fail: (error) => {
      console.error('[ListDungeon] 打开专注页失败', error);
      uni.showToast({ title: t('quest.index.openFocusFailed'), icon: 'none' });
    },
  });
}

/** 没有进行中的专注时先弹配置面板；已有专注则直接回去看计时 */
function openFocus(task: TaskListItem): void {
  if (focusActive.value) {
    openFocusPage();
    return;
  }
  focusSetupTask.value = task;
  focusSetupVisible.value = true;
}

async function startFocusFromSetup(payload: {
  mode: FocusMode;
  minutes: number;
}): Promise<void> {
  const task = focusSetupTask.value;
  if (!task) return;
  focusSetupVisible.value = false;
  const plannedMs = payload.mode === 'countdown' ? payload.minutes * 60_000 : 0;
  try {
    const started = await focus.start({
      taskId: task.id,
      taskTitle: task.title,
      tags: parseTaskTags(task.tags),
      mode: payload.mode,
      plannedMs,
    });
    if (started || focusActive.value) openFocusPage();
  } catch (errorValue) {
    uni.showToast({ title: messageOf(errorValue), icon: 'none' });
  }
}

function closeFocusSetup(): void {
  focusSetupVisible.value = false;
  focusSetupTask.value = null;
}

function onTaskSheetSelect(key: string): void {
  if (selectTaskAction(key)) return;
  const task = sheetTask.value;
  if (!task) return;
  if (key === 'focus') openFocus(task);
  else if (key === 'pin') void quest.pinTask(task.id);
  else if (key.startsWith('move:')) {
    void quest.setQuadrant(task.id, parseQuadrant(key.slice(5)));
  }
}

onShow(() => {
  const switched = tabNav.show('quest');
  mottoStore.roll();
  void focus.init();
  focus.syncNow();
  void quest.init({ skipIfFresh: switched });
  // #ifdef H5
  bindDomScroll();
  // #endif
});

onHide(() => {
  resetHeroGesture();
  // #ifdef H5
  unbindDomScroll();
  // #endif
});
</script>

<template>
  <view
    class="ld-page quest-page has-tabbar"
    :class="[
      theme.themeClass,
      { 'drag-active': draggingId, 'is-quadrant': quadrantView },
    ]"
    @touchstart="onHeroTouchStart"
    @touchmove="onHeroTouchMove"
    @touchend="onHeroTouchEnd"
    @touchcancel="onHeroTouchEnd"
  >
    <DragScrollLock :active="armed" />
    <view class="quest-nav">
      <view class="quest-nav-bg" :style="navBgStyle" />
      <view class="quest-nav-inner">
        <text class="quest-nav-title" :style="navTitleStyle">{{
          ui.labels.appTitle
        }}</text>
        <view class="quest-nav-actions" :style="navTitleStyle">
          <text v-if="ui.showXp" class="quest-nav-level"
            >Lv.{{ character.level.level }}</text
          >
          <view class="quest-nav-add" @click="openAddDialog"
            ><ThemeIcon name="plus" glyph="+" :size="16"
          /></view>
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
          >{{ t('quest.index.statusPending', { count: openTasks.length })
          }}{{
            futureTasks.length
              ? t('quest.index.statusFuture', { count: futureTasks.length })
              : ''
          }}{{ t('quest.index.statusDone', { count: totalDoneCount }) }}</text
        >
        <view class="quest-add" @click="openAddDialog">
          <view class="quest-add-icon"
            ><ThemeIcon name="plus" glyph="+" :size="16"
          /></view>
          <text class="quest-add-text">{{ ui.labels.addTask }}</text>
        </view>
      </view>
      <text class="hero-title" :style="titleStyle">{{
        ui.labels.appTitle
      }}</text>
      <text class="hero-sub" :style="fadeStyle">{{ motto }}</text>
      <view class="chip-row hero-chips" :style="fadeStyle">
        <text v-if="ui.showXp" class="chip hero-level"
          >Lv.{{ character.level.level }}</text
        >
        <text v-if="character.streak > 0" class="chip">{{
          t('common.streak', { count: character.streak })
        }}</text>
        <text class="chip">{{ todayChip }}</text>
      </view>
    </view>

    <view class="quest-sheet" :class="{ 'is-quadrant': quadrantView }">
      <view class="sheet-grip" />

      <view class="quest-filter-wrap">
        <TagFilterBar
          class="quest-filter"
          :options="tagFilters"
          :active="activeTags"
          @toggle="toggleTag"
        />
      </view>

      <view v-if="error" class="error-box">
        <text class="error-text">{{ error }}</text>
        <PixelButton variant="ghost" @click="quest.init()">{{
          t('common.retry')
        }}</PixelButton>
      </view>

      <view v-if="loading && tasks.length === 0" class="empty">
        {{ t('common.loadingDb') }}
      </view>

      <view v-else class="sections" :key="quadrantView ? 'quadrant' : 'list'">
        <QuadrantBoard
          v-if="quadrantEnabled && quadrantView"
          :active-tags="activeTags"
          @assign="assignQuadrant = $event"
          @menu="openTaskActions"
          @show-list="quadrantView = false"
          @history="openCalendar"
        />

        <template v-else>
          <view class="section">
            <view class="section-head">
              <text class="section-title">{{ t('quest.index.pending') }}</text>
              <view class="section-tail">
                <view
                  class="sort-entry"
                  :class="{ 'is-active': dateSort !== 'none' }"
                  :title="sortTitle"
                  :aria-label="sortTitle"
                  @click="cycleDateSort"
                >
                  <ThemeIcon
                    :name="sortIcon"
                    :glyph="sortGlyph"
                    :size="18"
                    tone="current"
                  />
                </view>
                <view class="history-entry" @click="openCalendar">
                  <view class="history-entry-icon">
                    <view class="history-entry-ring is-left" />
                    <view class="history-entry-ring is-right" />
                    <view class="history-entry-rule" />
                  </view>
                  <PixelIcon
                    class="history-entry-pixel"
                    name="calendar"
                    :size="18"
                  />
                </view>
                <view
                  v-if="quadrantEnabled"
                  class="quadrant-entry"
                  @click="showQuadrant"
                >
                  <view class="quadrant-entry-icon">
                    <view v-for="n in 4" :key="n" class="quadrant-entry-cell" />
                  </view>
                  <PixelIcon
                    class="quadrant-entry-pixel"
                    name="grid"
                    :size="18"
                  />
                </view>
              </view>
            </view>

            <QuestTaskRow
              v-for="task in filteredOpenTasks"
              :key="task.id"
              :task="task"
              variant="open"
              :busy="busy"
              :dragging="draggingId === task.id"
              :show-xp="ui.showXp"
              :show-quadrant="quadrantEnabled"
              :style="rowStyle(task.id)"
              @click="onRowClick(task)"
              @touchstart="onTouchStart(task.id, $event)"
              @touchmove="onTouchMove($event)"
              @touchend="onTouchEnd"
              @touchcancel="onTouchEnd"
              @mousedown="onMouseDown(task.id, $event)"
              @menu="openTaskActions(task)"
              @step-toggle="quest.toggleStep"
            />

            <view v-if="openTasks.length === 0" class="empty-small">
              {{ ui.labels.emptyTasks }}
            </view>
            <view v-else-if="noTagMatches" class="empty-small">
              {{ t('quest.index.noTagTasks') }}
            </view>
          </view>

          <view
            v-if="filteredFutureTasks.length > 0"
            class="section future-section"
          >
            <view class="section-head future-head" @click="toggleFuture">
              <text class="section-title">{{ t('quest.index.future') }}</text>
              <text v-if="!filtering" class="section-hint">{{
                showFuture ? t('quest.index.collapse') : t('quest.index.expand')
              }}</text>
              <text class="section-count">{{
                filteredFutureTasks.length
              }}</text>
            </view>

            <template v-if="filtering || showFuture">
              <QuestTaskRow
                v-for="task in filteredFutureTasks"
                :key="task.id"
                v-memo="[
                  task.updated_at,
                  task.title,
                  task.tags,
                  task.start_at,
                  task.due_at,
                  task.quadrant,
                  quadrantEnabled,
                  tagVersion,
                  futureLabel(task),
                ]"
                :task="task"
                variant="future"
                :future-label="futureLabel(task)"
                :tag-limit="4"
                :show-xp="ui.showXp"
                :show-quadrant="quadrantEnabled"
                @click="notYet"
                @menu="openTaskActions(task)"
              />
            </template>
          </view>

          <view v-if="showDoneSection" class="section">
            <view class="section-head">
              <text class="section-title">{{ t('quest.index.done') }}</text>
              <view class="section-tail">
                <text
                  v-if="filteredRecentDone.length > 0"
                  class="section-count"
                  >{{ filteredRecentDone.length }}</text
                >
                <text class="section-link" @click="openHistory">{{
                  t('quest.index.viewAll')
                }}</text>
              </view>
            </view>

            <QuestTaskRow
              v-for="task in filteredRecentDone"
              :key="task.id"
              v-memo="[
                task.updated_at,
                task.status,
                task.stepDone,
                task.title,
                task.note,
                task.tags,
                task.difficulty,
                task.quadrant,
                quadrantEnabled,
                tagVersion,
              ]"
              :task="task"
              variant="done"
              :show-xp="false"
              :show-quadrant="quadrantEnabled"
              @click="onRowClick(task)"
              @menu="openTaskActions(task)"
              @step-toggle="quest.toggleStep"
            />
          </view>
        </template>
      </view>
    </view>

    <LevelUpDialog
      v-if="ui.showXp"
      :visible="quest.levelUp !== null"
      :from="quest.levelUp?.from ?? 0"
      :to="quest.levelUp?.to ?? 0"
      :source="quest.levelUp?.source"
      :action-text="ui.labels.continueAction"
      :theme="theme.theme"
      @close="quest.dismissLevelUp()"
    />

    <LdToast v-if="toast" :text="toast.text" />

    <ActionSheet
      :visible="taskSheetVisible"
      :items="taskSheetItems"
      :selected-key="taskSheetSelected"
      scroll
      :max-list-height="360"
      @select="onTaskSheetSelect"
      @close="taskSheetVisible = false"
    />

    <FocusSetupSheet
      :visible="focusSetupVisible"
      @close="closeFocusSetup"
      @start="startFocusFromSetup"
    />

    <QuadrantAssignSheet
      :visible="assignQuadrant !== null"
      :quadrant="assignQuadrant"
      :active-tags="activeTags"
      @close="assignQuadrant = null"
    />

    <view v-if="focusActive" class="focus-pill" @click="openFocusPage">
      <view
        class="focus-pill-dot"
        :class="{ 'is-paused': focusActive.segmentStart === null }"
      />
      <text class="focus-pill-title">{{ focusPillTitle }}</text>
      <text class="focus-pill-time">{{ focusClock }}</text>
    </view>

    <TabBar />
  </view>
</template>

<style scoped>
.quest-page {
  position: relative;
  /* 只留 1px 防止 .quest-sheet 的 margin-top 与页面合并；
     头部内容由 .quest-hero-copy 绝对定位，不依赖这段 padding。 */
  padding: 1px 16px 120px;
}

/* 四象限模式：页面底部不再额外留白，白色容器一直铺到底部 */
.quest-page.is-quadrant {
  padding-bottom: 0;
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
  transition: transform 0.24s var(--ld-ease-arrive);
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
  font-size: var(--ld-fs-caption);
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
  font-size: var(--ld-fs-icon-sm);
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
  font-size: var(--ld-fs-bar-title);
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
  font-size: var(--ld-fs-micro);
  letter-spacing: 1px;
  color: rgba(255, 255, 255, 0.85);
}

.hero-title {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-display);
  font-weight: 700;
  line-height: 1.2;
  color: #ffffff;
  transform-origin: left top;
  will-change: transform, opacity;
}

.hero-sub {
  display: block;
  margin-top: 4px;
  font-size: var(--ld-fs-caption);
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

.hero-level {
  font-weight: 600;
  letter-spacing: 0.3px;
}

.quest-sheet {
  position: relative;
  z-index: 2;
  min-height: 68vh;
  /* 固定上边距：紧贴头部标题/标签下方，不再使用 27vh 比例 */
  margin: calc(156px + env(safe-area-inset-top)) -16px 0;
  padding: 18px 16px 0;
  background-color: var(--ld-bg);
  border-radius: 26px 26px 0 0;
  box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.1);
}

/* 四象限模式：顶部与列表模式保持同样的 18px 上边距，四区铺满；容器一直到底部 */
.quest-sheet.is-quadrant {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 156px - env(safe-area-inset-top));
  min-height: 0;
  padding: 18px 0 calc(72px + env(safe-area-inset-bottom));
}

.quest-sheet.is-quadrant .sections {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  margin-top: 4px;
}

.sheet-grip {
  width: 40px;
  height: 4px;
  margin: 0 auto 10px;
  background-color: var(--ld-muted);
  border-radius: 999px;
  opacity: 0.35;
}

/* 标签筛选：四象限模式容器 padding 为 0，这里补左右间距 */
.quest-filter-wrap {
  overflow: hidden;
}

.quest-filter {
  margin: 4px 0 2px;
}

.quest-sheet.is-quadrant .quest-filter-wrap {
  margin: 0 16px;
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
  font-size: var(--ld-fs-icon);
  font-weight: 400;
  line-height: 1;
  color: var(--ld-add-ink);
  background-color: var(--ld-add-circle);
  border: 1px solid var(--ld-muted);
  border-radius: 999px;
}

.quest-add-text {
  margin-left: 8px;
  font-size: var(--ld-fs-caption);
  font-weight: 600;
  color: var(--ld-add-ink);
  white-space: nowrap;
}

.hud-level {
  font-size: var(--ld-fs-number);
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
  font-size: var(--ld-fs-caption);
  color: var(--ld-text-soft);
}

.hud-streak {
  font-size: var(--ld-fs-caption);
  color: var(--ld-accent);
}

.sections {
  margin-top: 4px;
  animation-name: ld-sections-in;
  animation-duration: var(--ld-dur-move);
  animation-timing-function: var(--ld-ease-arrive);
}

@keyframes ld-sections-in {
  from {
    opacity: 0.7;
  }
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sections {
    animation: none;
  }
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
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.section-link {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.section-tail {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

/* 待完成标题栏：三态日期排序 */
.sort-entry {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  color: var(--ld-muted);
}

.sort-entry.is-active {
  color: var(--ld-accent);
}

/* 待完成标题栏：日历图标，进入已完成任务档案 */
.history-entry {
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

.history-entry-pixel {
  display: none;
}

.theme-paper .history-entry-icon {
  display: none;
}

.theme-paper .history-entry-pixel {
  display: block;
}

/* 首页入口：2×2 四格图标，点击进入四象限页 */
.quadrant-entry {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  color: var(--ld-accent);
}

.quadrant-entry-icon {
  display: grid;
  grid-template-columns: 5px 5px;
  grid-template-rows: 5px 5px;
  gap: 2px;
}

.quadrant-entry-cell {
  width: 5px;
  height: 5px;
  background-color: currentColor;
  border-radius: 1px;
}

.quadrant-entry-pixel {
  display: none;
}

.theme-paper .quadrant-entry-icon {
  display: none;
}

.theme-paper .quadrant-entry-pixel {
  display: block;
}

.section-hint {
  flex: 1;
  padding-left: 10px;
  font-size: var(--ld-fs-micro);
  letter-spacing: 1px;
  color: var(--ld-disabled);
}

.section-head + .task-row {
  border-top: none;
}

.future-head {
  cursor: pointer;
}

.future-section .is-future {
  opacity: 0.88;
}

.empty,
.empty-small {
  padding: 18px 0;
  text-align: center;
  font-size: var(--ld-fs-caption);
  color: var(--ld-muted);
}

/* 进行中的专注：悬浮在底栏上方，任何滚动位置都能回到计时页 */
.focus-pill {
  position: fixed;
  bottom: calc(84px + env(safe-area-inset-bottom));
  left: 50%;
  z-index: 55;
  display: flex;
  align-items: center;
  max-width: 340px;
  padding: 8px 14px;
  background-color: var(--ld-ink);
  border-radius: 999px;
  transform: translateX(-50%);
  box-shadow: 0 8px 20px var(--ld-shadow);
}

.focus-pill-dot {
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  margin-right: 8px;
  background-color: var(--ld-accent-strong);
  border-radius: 50%;
}

.focus-pill-dot.is-paused {
  background-color: var(--ld-muted);
}

.focus-pill-title {
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-caption);
  color: var(--ld-on-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.focus-pill-time {
  flex-shrink: 0;
  margin-left: 10px;
  font-size: var(--ld-fs-caption);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--ld-accent-strong);
}
</style>
