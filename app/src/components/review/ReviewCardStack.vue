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
import {
  SWIPE_AXIS_SLOP,
  actionForSwipe,
  decideSwipeDirection,
  swipeDistance,
  swipeExitTransform,
  swipePassed,
  swipeProgress,
  swipeRotation,
  verticalSwipeAllowed,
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

type Phase = 'idle' | 'drag' | 'spring' | 'exit';
const phase = ref<Phase>('idle');
const dragX = ref(0);
const dragY = ref(0);
const exitX = ref(0);
const exitY = ref(0);
const exitRotate = ref(0);
const locked = ref(false);
const scrollTop = ref(0);
/** -1 表示内容高度还没测出来，纵向手势先不接管 */
const maxScroll = ref(-1);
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
  dragging: boolean;
  canceled: boolean;
  isTouch: boolean;
  scrollTop: number;
  maxScroll: number;
}

let gesture: GestureState | null = null;
let lastTap = 0;
let lastTouchAt = 0;
let springTimer: ReturnType<typeof setTimeout> | undefined;
let measureTimer: ReturnType<typeof setTimeout> | undefined;
let measureTimerLate: ReturnType<typeof setTimeout> | undefined;
let exitTimer: ReturnType<typeof setTimeout> | undefined;
let safetyTimer: ReturnType<typeof setTimeout> | undefined;
let busyTimer: ReturnType<typeof setTimeout> | undefined;
let pendingId = '';
let measured = false;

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

const mainStyle = computed(() => {
  if (phase.value === 'exit') {
    return {
      transform: `translate3d(${exitX.value}px, ${exitY.value}px, 0) rotate(${exitRotate.value}deg)`,
      opacity: '0.35',
      transition:
        'transform 0.28s cubic-bezier(0.2, 0.7, 0.3, 1), opacity 0.28s ease-out',
    };
  }
  if (phase.value === 'drag') {
    return {
      transform: `translate3d(${dragX.value}px, ${dragY.value}px, 0) rotate(${rotation.value}deg)`,
      opacity: '1',
      transition: 'none',
    };
  }
  if (phase.value === 'spring') {
    return {
      transform: 'translate3d(0, 0, 0) rotate(0deg)',
      opacity: '1',
      transition: 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
    };
  }
  // 静止时不挂 transform，避免 position: fixed 的图片查看器被卡片当成包含块
  return { transform: 'none', opacity: '1', transition: 'none' };
});

const behindStyle = computed(() => ({
  transform: `translate3d(0, ${14 * (1 - progress.value)}px, 0) scale(${0.958 + 0.042 * progress.value})`,
  transition:
    phase.value === 'drag'
      ? 'none'
      : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
}));

const behindSecondStyle = computed(() => ({
  transform: `translate3d(0, ${26 - 12 * progress.value}px, 0) scale(${0.924 + 0.034 * progress.value})`,
  transition:
    phase.value === 'drag'
      ? 'none'
      : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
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

function measure(): void {
  const query = uni.createSelectorQuery().in(instance?.proxy as any);
  query.select('.review-card-scroll').boundingClientRect();
  query.select('.review-card-content').boundingClientRect();
  query.select('.review-card-stack').boundingClientRect();
  query.exec((result) => {
    const scroller = result?.[0] as { height?: number } | null;
    const content = result?.[1] as { height?: number } | null;
    const stack = result?.[2] as { width?: number; height?: number } | null;
    if (stack) {
      if (Number(stack.width) > 0) stackWidth.value = Number(stack.width);
      if (Number(stack.height) > 0) stackHeight.value = Number(stack.height);
    }
    if (scroller && content) {
      maxScroll.value = Math.max(
        0,
        Number(content.height ?? 0) - Number(scroller.height ?? 0),
      );
      measured = true;
    }
  });
}

function scheduleMeasure(): void {
  if (measureTimer) clearTimeout(measureTimer);
  if (measureTimerLate) clearTimeout(measureTimerLate);
  measured = false;
  measureTimer = setTimeout(() => {
    void nextTick(() => measure());
  }, 60);
  measureTimerLate = setTimeout(() => {
    measure();
    // 尺寸查询失败时兜底放开纵向手势，避免下滑跳过完全失效
    measureTimerLate = setTimeout(() => {
      if (!measured && maxScroll.value < 0) maxScroll.value = 0;
    }, 160);
  }, 460);
}

function onScroll(event: any): void {
  const detail = event?.detail;
  if (!detail) return;
  if (typeof detail.scrollTop === 'number') scrollTop.value = detail.scrollTop;
  const scrollHeight = Number(detail.scrollHeight);
  const clientHeight = Number(detail.clientHeight);
  if (scrollHeight > 0 && clientHeight > 0) {
    maxScroll.value = Math.max(0, scrollHeight - clientHeight);
  }
}

function startGesture(x: number, y: number, isTouch: boolean): void {
  if (phase.value !== 'idle' || props.busy) return;
  const now = Date.now();
  if (isTouch) lastTouchAt = now;
  gesture = {
    startX: x,
    startY: y,
    lastX: x,
    lastY: y,
    startAt: now,
    samples: [{ x, y, t: now }],
    dragging: false,
    canceled: false,
    isTouch,
    scrollTop: scrollTop.value,
    maxScroll: maxScroll.value,
  };
}

function moveGesture(x: number, y: number): void {
  const state = gesture;
  if (!state || state.canceled) return;

  const now = Date.now();
  state.lastX = x;
  state.lastY = y;
  state.samples.push({ x, y, t: now });
  if (state.samples.length > 8) state.samples.shift();

  const dx = x - state.startX;
  const dy = y - state.startY;

  if (!state.dragging) {
    if (Math.abs(dx) < SWIPE_AXIS_SLOP && Math.abs(dy) < SWIPE_AXIS_SLOP) {
      return;
    }
    const dir = decideSwipeDirection(dx, dy);
    if (!dir) return;
    if (
      state.isTouch &&
      !verticalSwipeAllowed(dir, state.scrollTop, state.maxScroll)
    ) {
      // 纵向还能滚，这一下交给 scroll-view，不要抢
      state.canceled = true;
      return;
    }
    state.dragging = true;
    lastTap = 0;
    phase.value = 'drag';
    locked.value = true;
  }

  dragX.value = dx;
  dragY.value = dy;
}

function finishGesture(): void {
  const state = gesture;
  if (!state) return;
  gesture = null;
  if (state.canceled) return;

  if (!state.dragging) {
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
  clearExitTimers();
  phase.value = 'idle';
  dragX.value = 0;
  dragY.value = 0;
  exitX.value = 0;
  exitY.value = 0;
  exitRotate.value = 0;
  locked.value = false;
  scrollTop.value = 0;
  maxScroll.value = -1;
  viewerVisible.value = false;
  pendingId = '';
  void nextTick(() => measure());
  scheduleMeasure();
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
  if (gesture?.dragging && event?.cancelable !== false) {
    event?.preventDefault?.();
  }
}

function onTouchEnd(): void {
  finishGesture();
}

function onTouchCancel(): void {
  if (gesture?.dragging) springBack();
  gesture = null;
}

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
  if (gesture.dragging) event.preventDefault();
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

watch(
  () => props.revealed,
  () => {
    // 答案展开/收起都会改变内容高度，先同步测一次再允许纵向评分
    maxScroll.value = -1;
    void nextTick(() => measure());
    scheduleMeasure();
  },
);

watch(phase, (value) => {
  emit('lock', value !== 'idle');
});

watch(
  () => [props.current.card.front, props.current.card.back],
  () => {
    scheduleMeasure();
  },
);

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
  clearSpringTimer();
  clearExitTimers();
  if (measureTimer) clearTimeout(measureTimer);
  if (measureTimerLate) clearTimeout(measureTimerLate);
  if (busyTimer) clearTimeout(busyTimer);
  gesture = null;
  // #ifdef H5
  window.removeEventListener('mousemove', onWindowMouseMove);
  window.removeEventListener('mouseup', onWindowMouseUp);
  // #endif
});

onMounted(() => {
  emit('lock', false);
  scheduleMeasure();
});
</script>

<template>
  <view class="review-card-stack">
    <DragScrollLock :active="locked" />

    <view class="review-card review-card-third" :style="behindSecondStyle" />
    <view class="review-card review-card-next" :style="behindStyle">
      <view class="review-card-next-body">
        <FlashcardView
          v-if="next"
          :front="next.card.front"
          :back="next.card.back"
          :revealed="false"
          hide-choice-footer
        />
      </view>
    </view>

    <view
      class="review-card review-card-main"
      :class="{ 'is-dragging': phase === 'drag' }"
      :style="mainStyle"
    >
      <view class="review-card-tint" :style="tintStyle" />
      <text class="review-stamp stamp-good" :style="stampStyle('right')"
        >认识</text
      >
      <text class="review-stamp stamp-again" :style="stampStyle('left')"
        >忘记</text
      >
      <text class="review-stamp stamp-hard" :style="stampStyle('up')"
        >模糊</text
      >
      <text class="review-stamp stamp-skip" :style="stampStyle('down')"
        >跳过</text
      >
      <text class="review-pre-hint" :style="preHintStyle">先双击查看答案</text>

      <scroll-view
        :key="current.card.id"
        class="review-card-scroll"
        scroll-y
        :show-scrollbar="false"
        @scroll="onScroll"
        @touchstart="onTouchStart"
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
  height: 56vh;
  min-height: 340px;
  max-height: 500px;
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

.review-card-main {
  z-index: 3;
  touch-action: pan-y;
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
  touch-action: pan-y;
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
