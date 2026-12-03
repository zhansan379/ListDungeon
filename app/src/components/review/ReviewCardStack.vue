<script setup lang="ts">
import {
  computed,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import DragScrollLock from '@/components/DragScrollLock.vue';
import FlashcardView from '@/components/flash/FlashcardView.vue';
import ImageViewer from '@/components/flash/ImageViewer.vue';
import type { ReviewQueueItem } from '@/data/services/reviewQueue';
import type { Rating } from '@/domain/types';
import { useI18n } from 'vue-i18n';
import { vibrateShort } from '@/platform/feedback';
import { parseFlashcard } from '@/utils/flashcardMarkdown';
import {
  SWIPE_AXIS_SLOP,
  actionForSwipe,
  decideSwipeDirection,
  swipeDistance,
  swipeExitTransform,
  swipePassed,
  swipeProgress,
  swipeRotation,
  type SwipeAction,
  type SwipeDirection,
} from '@/composables/cardSwipe';

const props = defineProps<{
  current: ReviewQueueItem;
  next: ReviewQueueItem | null;
  revealed: boolean;
  busy: boolean;
}>();

const emit = defineEmits<{
  reveal: [];
  rate: [rating: Rating];
  skip: [];
  lock: [boolean];
}>();

const instance = getCurrentInstance();
const { t } = useI18n();

type Phase = 'idle' | 'drag' | 'spring' | 'exit';
const phase = ref<Phase>('idle');
const dragX = ref(0);
const dragY = ref(0);
const exitX = ref(0);
const exitY = ref(0);
const exitRotate = ref(0);
const locked = ref(false);
/** 仅用于判断长按期间内容是否已经开始滚动 */
const scrollTop = ref(0);
const stackWidth = ref(320);
const stackHeight = ref(440);

const viewerVisible = ref(false);
const viewerIndex = ref(0);
const viewerImages = ref<string[]>([]);

interface GestureState {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startAt: number;
  samples: Array<{ x: number; y: number; t: number }>;
  /** 长按成功、可以拖动 */
  armed: boolean;
  /** 长按前就滑动了，这一下交给 scroll-view */
  canceled: boolean;
  scrollTop: number;
}

const TOUCH_PRESS_MS = 350;
const MOUSE_PRESS_MS = 280;

let gesture: GestureState | null = null;
let lastTap = 0;
let lastTouchAt = 0;
let pressTimer: ReturnType<typeof setTimeout> | undefined;
let springTimer: ReturnType<typeof setTimeout> | undefined;
let measureTimer: ReturnType<typeof setTimeout> | undefined;
let exitTimer: ReturnType<typeof setTimeout> | undefined;
let safetyTimer: ReturnType<typeof setTimeout> | undefined;
let busyTimer: ReturnType<typeof setTimeout> | undefined;
let pendingId = '';

const swipeColors: Record<SwipeDirection, string> = {
  right: 'var(--ld-success)',
  left: 'var(--ld-danger)',
  up: 'var(--ld-warn)',
  down: 'var(--ld-muted)',
};

const direction = computed<SwipeDirection | ''>(() =>
  phase.value === 'drag' ? decideSwipeDirection(dragX.value, dragY.value) : '',
);

const progress = computed(() => {
  if (phase.value === 'exit') return 1;
  if (phase.value === 'drag') return swipeProgress(dragX.value, dragY.value);
  return 0;
});

const rotation = computed(() => swipeRotation(dragX.value, stackWidth.value));

/**
 * 补位卡只渲染题目，不碰答案和图片。
 * 评分落库期间 current 还没切，先让用户立刻看到下一张的问题；
 * 等 store advance 后完整卡片会无缝盖上来。
 */
const nextQuestionHtml = computed(() => {
  const front = (props.next?.card.front ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .trim();
  if (!front) return '';
  return parseFlashcard(front, '').questionHtml;
});

const mainStyle = computed(() => {
  if (phase.value === 'exit') {
    return {
      transform: `translate3d(${exitX.value}px, ${exitY.value}px, 0) rotate(${exitRotate.value}deg) scale(1.015)`,
      opacity: '0',
      transition:
        'transform 0.28s var(--ld-ease-feedback), opacity 0.28s ease-in, box-shadow 0.28s var(--ld-ease-feedback)',
    };
  }
  if (phase.value === 'drag') {
    return {
      transform: `translate3d(${dragX.value}px, ${dragY.value}px, 0) rotate(${rotation.value}deg) scale(1.015)`,
      opacity: '1',
      // 跟手阶段不挂 transform 过渡，只让抬起阴影淡入
      transition: 'box-shadow 0.16s var(--ld-ease-feedback)',
    };
  }
  if (phase.value === 'spring') {
    return {
      transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)',
      opacity: '1',
      transition:
        'transform 0.32s var(--ld-ease-arrive), box-shadow 0.32s var(--ld-ease-feedback)',
    };
  }
  // 静止时不挂 transform，避免 position: fixed 的图片查看器被卡片当成包含块
  return {
    transform: 'none',
    opacity: '1',
    transition: 'transform 0s, box-shadow 0.16s var(--ld-ease-feedback)',
  };
});

const behindStyle = computed(() => ({
  transform: `translate3d(0, ${14 * (1 - progress.value)}px, 0) scale(${0.958 + 0.042 * progress.value})`,
  transition:
    phase.value === 'drag'
      ? 'none'
      : 'transform var(--ld-dur-move) var(--ld-ease-arrive)',
}));

const behindSecondStyle = computed(() => ({
  transform: `translate3d(0, ${26 - 12 * progress.value}px, 0) scale(${0.924 + 0.034 * progress.value})`,
  transition:
    phase.value === 'drag'
      ? 'none'
      : 'transform var(--ld-dur-move) var(--ld-ease-arrive)',
}));

const tintStyle = computed<Record<string, string>>(() => {
  const dir = direction.value;
  if (!dir) return { opacity: '0' };
  const allowed = props.revealed || dir === 'down';
  return {
    opacity: String(progress.value * (allowed ? 0.9 : 0.35)),
    boxShadow: `inset 0 0 0 2px ${
      allowed ? swipeColors[dir] : 'var(--ld-muted)'
    }`,
  };
});

const preHintStyle = computed(() => {
  const dir = direction.value;
  const show = !!dir && dir !== 'down' && !props.revealed;
  return { opacity: show ? String(progress.value) : '0' };
});

function stampStyle(dir: SwipeDirection): Record<string, string> {
  const allowed = props.revealed || dir === 'down';
  return {
    opacity: direction.value === dir && allowed ? String(progress.value) : '0',
  };
}

function speedOf(state: GestureState): number {
  const samples = state.samples;
  const latest = samples[samples.length - 1];
  if (!latest || samples.length < 2) return 0;
  let earliest = samples[0] ?? latest;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    const sample = samples[i];
    if (sample && latest.t - sample.t >= 60) {
      earliest = sample;
      break;
    }
  }
  const dt = latest.t - earliest.t;
  if (dt <= 0) return 0;
  return (
    Math.sqrt(
      (latest.x - earliest.x) * (latest.x - earliest.x) +
        (latest.y - earliest.y) * (latest.y - earliest.y),
    ) / dt
  );
}

function measureStack(): void {
  const query = uni.createSelectorQuery().in(instance?.proxy as any);
  query.select('.review-card-stack').boundingClientRect();
  query.exec((result) => {
    const stack = result?.[0] as { width?: number; height?: number } | null;
    if (!stack) return;
    if (Number(stack.width) > 0) stackWidth.value = Number(stack.width);
    if (Number(stack.height) > 0) stackHeight.value = Number(stack.height);
  });
}

function scheduleMeasureStack(): void {
  if (measureTimer) clearTimeout(measureTimer);
  measureTimer = setTimeout(() => {
    void nextTick(() => measureStack());
  }, 60);
}

function clearPressTimer(): void {
  if (pressTimer) {
    clearTimeout(pressTimer);
    pressTimer = undefined;
  }
}

function armGesture(): void {
  pressTimer = undefined;
  const state = gesture;
  if (!state || state.armed || state.canceled) return;
  if (
    swipeDistance(state.lastX - state.startX, state.lastY - state.startY) >
    SWIPE_AXIS_SLOP
  ) {
    return;
  }
  // 原生 scroll-view 可能吞掉 touchmove，用滚动位置兜底判断长按期间是否在滑动
  if (Math.abs(scrollTop.value - state.scrollTop) > 2) {
    state.canceled = true;
    return;
  }
  state.armed = true;
  // 从长按确认的位置开始算位移，避免确认前的小抖动让卡片跳一下
  state.startX = state.lastX;
  state.startY = state.lastY;
  state.samples = [{ x: state.lastX, y: state.lastY, t: Date.now() }];
  lastTap = 0;
  phase.value = 'drag';
  locked.value = true;
  vibrateShort();
}

function startGesture(x: number, y: number, isTouch: boolean): void {
  if (phase.value !== 'idle' || props.busy) return;
  clearPressTimer();
  const now = Date.now();
  if (isTouch) lastTouchAt = now;
  gesture = {
    startX: x,
    startY: y,
    lastX: x,
    lastY: y,
    startAt: now,
    samples: [],
    armed: false,
    canceled: false,
    scrollTop: scrollTop.value,
  };
  pressTimer = setTimeout(
    armGesture,
    isTouch ? TOUCH_PRESS_MS : MOUSE_PRESS_MS,
  );
}

function onScrollTrack(event: any): void {
  const detail = event?.detail;
  if (typeof detail?.scrollTop === 'number') {
    scrollTop.value = detail.scrollTop;
  }
}

/**
 * 捕获阶段拿到 touchmove，避免 scroll-view 先把纵向移动吃掉后
 * 我们收不到事件、长按计时器仍然触发。
 */
function onTouchMoveCapture(event: any): void {
  const state = gesture;
  if (!state || state.armed || state.canceled) return;
  const touch = event?.touches?.[0];
  if (!touch) return;
  state.lastX = Number(touch.clientX ?? touch.pageX ?? 0);
  state.lastY = Number(touch.clientY ?? touch.pageY ?? 0);
  if (
    swipeDistance(state.lastX - state.startX, state.lastY - state.startY) >
    SWIPE_AXIS_SLOP
  ) {
    state.canceled = true;
    clearPressTimer();
  }
}

function moveGesture(x: number, y: number): void {
  const state = gesture;
  if (!state || state.canceled) return;

  state.lastX = x;
  state.lastY = y;

  if (!state.armed) {
    if (swipeDistance(x - state.startX, y - state.startY) > SWIPE_AXIS_SLOP) {
      // 长按还没成立就滑动了：交给 scroll-view 滚动，不抢手势
      state.canceled = true;
      clearPressTimer();
    }
    return;
  }

  const now = Date.now();
  state.samples.push({ x, y, t: now });
  if (state.samples.length > 8) state.samples.shift();

  dragX.value = x - state.startX;
  dragY.value = y - state.startY;
}

function finishGesture(): void {
  clearPressTimer();
  const state = gesture;
  if (!state) return;
  gesture = null;
  if (state.canceled) return;

  if (!state.armed) {
    const moved = swipeDistance(
      state.lastX - state.startX,
      state.lastY - state.startY,
    );
    if (moved < SWIPE_AXIS_SLOP && Date.now() - state.startAt < 340) {
      handleTap();
    }
    return;
  }

  const dx = state.lastX - state.startX;
  const dy = state.lastY - state.startY;
  const speed = speedOf(state);
  const dir = decideSwipeDirection(dx, dy);
  const action = actionForSwipe(dir, props.revealed);

  if (!dir || !swipePassed(dx, dy, speed) || !action) {
    springBack();
    return;
  }
  flyOut(dir, dx, speed, action);
}

function handleTap(): void {
  const now = Date.now();
  if (now - lastTap < 300) {
    lastTap = 0;
    emit('reveal');
    return;
  }
  lastTap = now;
}

function clearSpringTimer(): void {
  if (springTimer) {
    clearTimeout(springTimer);
    springTimer = undefined;
  }
}

function springBack(): void {
  clearSpringTimer();
  phase.value = 'spring';
  dragX.value = 0;
  dragY.value = 0;
  springTimer = setTimeout(() => {
    springTimer = undefined;
    if (phase.value !== 'spring') return;
    phase.value = 'idle';
    locked.value = false;
  }, 330);
}

function clearExitTimers(): void {
  if (exitTimer) {
    clearTimeout(exitTimer);
    exitTimer = undefined;
  }
  if (safetyTimer) {
    clearTimeout(safetyTimer);
    safetyTimer = undefined;
  }
}

function resetAfterAdvance(): void {
  clearPressTimer();
  gesture = null;
  clearExitTimers();
  phase.value = 'idle';
  dragX.value = 0;
  dragY.value = 0;
  exitX.value = 0;
  exitY.value = 0;
  exitRotate.value = 0;
  locked.value = false;
  scrollTop.value = 0;
  viewerVisible.value = false;
  pendingId = '';
  scheduleMeasureStack();
}

function flyOut(
  dir: SwipeDirection,
  dx: number,
  speed: number,
  action: SwipeAction,
): void {
  const target = swipeExitTransform(
    dir,
    dx,
    speed,
    stackWidth.value,
    stackHeight.value,
  );
  exitX.value = target.x;
  exitY.value = target.y;
  exitRotate.value = target.rotate;
  phase.value = 'exit';
  pendingId = props.current.card.id;

  // 等飞出动画结束再落库：store 的 current 一旦提前变化会把飞行中的卡片换掉
  exitTimer = setTimeout(() => {
    exitTimer = undefined;
    if (action === 'skip') emit('skip');
    else emit('rate', action);
  }, 280);

  safetyTimer = setTimeout(() => {
    safetyTimer = undefined;
    if (phase.value === 'exit' && props.current.card.id === pendingId) {
      resetAfterAdvance();
    }
  }, 2600);
}

function onTouchStart(event: any): void {
  const touch = event?.touches?.[0];
  if (!touch) return;
  startGesture(
    Number(touch.clientX ?? touch.pageX ?? 0),
    Number(touch.clientY ?? touch.pageY ?? 0),
    true,
  );
}

function onTouchMove(event: any): void {
  const touch = event?.touches?.[0];
  if (!touch) return;
  moveGesture(
    Number(touch.clientX ?? touch.pageX ?? 0),
    Number(touch.clientY ?? touch.pageY ?? 0),
  );
  if (gesture?.armed && event?.cancelable !== false) {
    event?.preventDefault?.();
  }
}

function onTouchEnd(): void {
  finishGesture();
}

function onTouchCancel(): void {
  clearPressTimer();
  if (gesture?.armed) springBack();
  gesture = null;
}

/**
 * 页面隐藏/切后台时取消尚未成立的拖拽：
 * 长按定时器会在后台把卡片切到 drag 并锁死滚动，返回时就成了幽灵拖拽态。
 * 已经在飞出的卡片（exit）不打断，等评分定时器照常落库。
 */
function cancelPendingGesture(): void {
  clearPressTimer();
  gesture = null;
  if (phase.value === 'spring') clearSpringTimer();
  if (phase.value === 'drag' || phase.value === 'spring') {
    phase.value = 'idle';
    dragX.value = 0;
    dragY.value = 0;
    locked.value = false;
  }
  // #ifdef H5
  window.removeEventListener('mousemove', onWindowMouseMove);
  window.removeEventListener('mouseup', onWindowMouseUp);
  // #endif
}

defineExpose({ cancelGesture: cancelPendingGesture });

function onMouseDown(event: MouseEvent): void {
  // #ifdef H5
  if (Date.now() - lastTouchAt < 800) return;
  startGesture(event.clientX, event.clientY, false);
  if (!gesture) return;
  window.addEventListener('mousemove', onWindowMouseMove);
  window.addEventListener('mouseup', onWindowMouseUp);
  // #endif
}

function onWindowMouseMove(event: MouseEvent): void {
  if (!gesture) return;
  moveGesture(event.clientX, event.clientY);
  if (gesture.armed) event.preventDefault();
}

function onWindowMouseUp(): void {
  window.removeEventListener('mousemove', onWindowMouseMove);
  window.removeEventListener('mouseup', onWindowMouseUp);
  finishGesture();
}

function onPreview(payload: { images: string[]; index: number }): void {
  viewerImages.value = payload.images;
  viewerIndex.value = payload.index;
  viewerVisible.value = true;
}

watch(
  () => props.current.card.id,
  () => {
    resetAfterAdvance();
  },
);

watch(phase, (value) => {
  emit('lock', value !== 'idle');
});

watch(
  () => props.busy,
  (value) => {
    if (value || phase.value !== 'exit') return;
    // 落库结束但 current 没变：评分失败，把飞出去的卡片收回来
    if (busyTimer) clearTimeout(busyTimer);
    busyTimer = setTimeout(() => {
      busyTimer = undefined;
      if (phase.value === 'exit' && props.current.card.id === pendingId) {
        resetAfterAdvance();
      }
    }, 80);
  },
);

onBeforeUnmount(() => {
  clearPressTimer();
  clearSpringTimer();
  clearExitTimers();
  if (measureTimer) clearTimeout(measureTimer);
  if (busyTimer) clearTimeout(busyTimer);
  gesture = null;
  // #ifdef H5
  window.removeEventListener('mousemove', onWindowMouseMove);
  window.removeEventListener('mouseup', onWindowMouseUp);
  // #endif
});

onMounted(() => {
  emit('lock', false);
  scheduleMeasureStack();
});
</script>

<template>
  <view class="review-card-stack">
    <DragScrollLock :active="locked" />

    <view class="review-card review-card-third" :style="behindSecondStyle" />
    <view class="review-card review-card-next" :style="behindStyle">
      <view v-if="next && nextQuestionHtml" class="review-card-next-body">
        <rich-text
          class="review-card-next-question"
          :nodes="nextQuestionHtml"
        />
      </view>
    </view>

    <view
      class="review-card review-card-main"
      :class="{ 'is-dragging': phase === 'drag' }"
      :style="mainStyle"
    >
      <view class="review-card-tint" :style="tintStyle" />
      <text class="review-stamp stamp-good" :style="stampStyle('right')">{{
        t('review.good')
      }}</text>
      <text class="review-stamp stamp-again" :style="stampStyle('left')">{{
        t('review.again')
      }}</text>
      <text class="review-stamp stamp-hard" :style="stampStyle('up')">{{
        t('review.hard')
      }}</text>
      <text class="review-stamp stamp-skip" :style="stampStyle('down')">{{
        t('review.skip')
      }}</text>
      <text class="review-pre-hint" :style="preHintStyle">{{
        t('review.preHint')
      }}</text>

      <scroll-view
        :key="current.card.id"
        class="review-card-scroll"
        :scroll-y="phase !== 'drag'"
        :show-scrollbar="false"
        @scroll="onScrollTrack"
        @touchstart="onTouchStart"
        @touchmove.capture="onTouchMoveCapture"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        @touchcancel="onTouchCancel"
        @mousedown="onMouseDown"
      >
        <view class="review-card-content">
          <FlashcardView
            :front="current.card.front"
            :back="current.card.back"
            :revealed="revealed"
            hide-choice-footer
            external-viewer
            @reveal="emit('reveal')"
            @preview="onPreview"
          />
        </view>
      </scroll-view>
    </view>

    <ImageViewer
      v-model:visible="viewerVisible"
      v-model:index="viewerIndex"
      :images="viewerImages"
    />
  </view>
</template>

<style scoped>
.review-card-stack {
  position: relative;
  flex: 1 1 auto;
  height: 56vh;
  min-height: 300px;
  margin-top: 6px;
}

.review-card {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light),
    0 8px 22px var(--ld-shadow);
}

.review-card-third {
  background-color: var(--ld-bg-alt);
  pointer-events: none;
}

.review-card-next {
  pointer-events: none;
}

.review-card-next-body {
  height: 100%;
  padding: 18px;
  overflow: hidden;
}

.review-card-next-question {
  display: block;
  overflow: hidden;
  font-size: var(--ld-fs-section);
  font-weight: 400;
  line-height: 1.7;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.review-card-main {
  z-index: 3;
  user-select: none;
  -webkit-user-select: none;
}

.review-card-main.is-dragging {
  will-change: transform;
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light),
    0 20px 40px var(--ld-shadow);
}

.review-card-scroll {
  height: 100%;
  /* 原生 scroll-view 首次挂载时透明，显式底色避免露出补位卡 */
  background-color: var(--ld-panel);
}

.review-card-content {
  padding: 18px 18px 26px;
}

.review-card-tint {
  position: absolute;
  inset: 0;
  z-index: 4;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.1s linear;
}

.review-stamp {
  position: absolute;
  z-index: 5;
  padding: 5px 11px;
  font-size: var(--ld-fs-section);
  font-weight: 800;
  letter-spacing: 2px;
  background-color: var(--ld-panel);
  border: 2px solid currentColor;
  border-radius: calc(var(--ld-radius) + 4px);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.1s linear;
}

.stamp-good {
  top: 28px;
  left: 14px;
  color: var(--ld-success);
  transform: rotate(-11deg);
}

.stamp-again {
  top: 28px;
  right: 14px;
  color: var(--ld-danger);
  transform: rotate(11deg);
}

.stamp-hard {
  bottom: 18px;
  left: 50%;
  color: var(--ld-warn);
  transform: translateX(-50%) rotate(-5deg);
}

.stamp-skip {
  top: 14px;
  left: 50%;
  color: var(--ld-muted);
  transform: translateX(-50%) rotate(4deg);
}

.review-pre-hint {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 6;
  padding: 8px 14px;
  font-size: var(--ld-fs-caption);
  font-weight: 600;
  color: var(--ld-on-ink);
  white-space: nowrap;
  background-color: var(--ld-ink);
  border-radius: 999px;
  opacity: 0;
  pointer-events: none;
  transform: translate(-50%, -50%);
  transition: opacity 0.1s linear;
}
</style>
