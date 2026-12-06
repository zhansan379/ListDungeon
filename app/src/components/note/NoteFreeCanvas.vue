<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { NoteRow } from '@/data/rows';
import { noteColorSpec } from '@/domain/note';
import ThemeIcon from '@/components/ThemeIcon.vue';

export interface FreeCanvasCard {
  note: NoteRow;
  text: string;
  thumb: string | null;
  images: number;
  time: string;
}

const props = defineProps<{
  cards: FreeCanvasCard[];
  activeNoteId: string | null;
}>();

const emit = defineEmits<{
  select: [noteId: string | null];
  edit: [noteId: string];
  menu: [note: NoteRow];
  place: [items: Array<{ id: string; x: number; y: number }>];
  create: [];
}>();

const { t } = useI18n();

/** 卡片尺寸固定，画布位置才能在两端保持一致的边界。 */
const CARD_W = 236;
const CARD_H = 170;
const PAD = 24;
const GAP = 20;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2;
const DRAG_SLOP = 4;

const zoom = ref(1);
const panX = ref(0);
const panY = ref(0);
const draggingId = ref<string | null>(null);
const dragPositions = reactive<Record<string, { x: number; y: number }>>({});

let pan: {
  x: number;
  y: number;
  panX: number;
  panY: number;
  moved: boolean;
} | null = null;
let drag: {
  id: string;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
} | null = null;
let lastTapAt = 0;
let lastCardTouchAt = 0;
let lastMenuAt = 0;

const systemWidth = ref(375);
try {
  systemWidth.value = uni.getSystemInfoSync().windowWidth || 375;
} catch {
  // H5 首帧拿不到窗口宽度时用手机默认宽度
}

const viewportWidth = computed(() => Math.max(280, systemWidth.value - 32));
const columnCount = computed(() => {
  const fit = Math.floor(
    (viewportWidth.value - PAD * 2 + GAP) / (CARD_W + GAP),
  );
  return Math.max(1, Math.min(3, fit));
});

function hasPosition(note: NoteRow): boolean {
  return note.pos_x !== null && note.pos_y !== null;
}

function positionOf(
  card: FreeCanvasCard,
  index: number,
): { x: number; y: number } {
  const dragged = dragPositions[card.note.id];
  if (dragged) return dragged;
  if (hasPosition(card.note)) {
    return { x: card.note.pos_x ?? PAD, y: card.note.pos_y ?? PAD };
  }
  const column = index % columnCount.value;
  const row = Math.floor(index / columnCount.value);
  return { x: PAD + column * (CARD_W + GAP), y: PAD + row * (CARD_H + GAP) };
}

const stageWidth = computed(() => {
  let max = Math.max(280, viewportWidth.value);
  props.cards.forEach((card, index) => {
    max = Math.max(max, positionOf(card, index).x + CARD_W + PAD);
  });
  return Math.round(max);
});

const stageHeight = computed(() => {
  let max = 360;
  props.cards.forEach((card, index) => {
    max = Math.max(max, positionOf(card, index).y + CARD_H + PAD);
  });
  return Math.round(max);
});

const stageStyle = computed(() => ({
  width: `${stageWidth.value}px`,
  height: `${stageHeight.value}px`,
  transform: `translate(${-panX.value}px, ${-panY.value}px) scale(${zoom.value})`,
}));

const zoomLabel = computed(() => `${Math.round(zoom.value * 100)}%`);

function cardStyle(card: FreeCanvasCard, index: number): string {
  const spec = noteColorSpec(card.note.color);
  const position = positionOf(card, index);
  return [
    `left:${Math.round(position.x)}px`,
    `top:${Math.round(position.y)}px`,
    `width:${CARD_W}px`,
    `height:${CARD_H}px`,
    `z-index:${draggingId.value === card.note.id ? 9999 : card.note.z_index}`,
    `background-color:${spec.bg}`,
    `color:${spec.ink}`,
  ].join(';');
}

/** 没有坐标的旧便签按列自动排到已有卡片下方。 */
function runAutoPlace(): void {
  const missing = props.cards.filter(
    (card) => !hasPosition(card.note) && !dragPositions[card.note.id],
  );
  if (missing.length === 0) return;
  let baseY = PAD;
  for (const card of props.cards) {
    if (!hasPosition(card.note)) continue;
    baseY = Math.max(baseY, (card.note.pos_y ?? PAD) + CARD_H + GAP);
  }
  const columns = Array.from(
    { length: columnCount.value },
    (_, index) => PAD + index * (CARD_W + GAP),
  );
  const bottoms = columns.map(() => baseY);
  const items: Array<{ id: string; x: number; y: number }> = [];
  for (const card of missing) {
    let column = 0;
    for (let index = 1; index < bottoms.length; index += 1) {
      if ((bottoms[index] ?? 0) < (bottoms[column] ?? 0)) column = index;
    }
    const y = bottoms[column] ?? PAD;
    items.push({ id: card.note.id, x: columns[column] ?? PAD, y });
    bottoms[column] = y + CARD_H + GAP;
  }
  if (items.length > 0) emit('place', items);
}

watch(
  () =>
    props.cards
      .map(
        (card) =>
          `${card.note.id}:${card.note.pos_x ?? ''}:${card.note.pos_y ?? ''}`,
      )
      .join('|'),
  () => {
    // 位置写回后清掉拖拽临时坐标，避免旧位置闪一帧。
    for (const [id, position] of Object.entries(dragPositions)) {
      const card = props.cards.find((item) => item.note.id === id);
      if (
        !card ||
        (card.note.pos_x === Math.round(position.x) &&
          card.note.pos_y === Math.round(position.y))
      ) {
        delete dragPositions[id];
      }
    }
    setTimeout(runAutoPlace, 0);
  },
  { immediate: true },
);

function touchOf(event: TouchEvent, index = 0) {
  return event.touches[index] ?? event.changedTouches[index];
}

function onViewportTouchStart(event: TouchEvent): void {
  const touch = touchOf(event);
  if (!touch) return;
  pan = {
    x: touch.clientX,
    y: touch.clientY,
    panX: panX.value,
    panY: panY.value,
    moved: false,
  };
  lastTapAt = Date.now();
}

function onViewportTouchMove(event: TouchEvent): void {
  if (!pan || drag) return;
  const touch = touchOf(event);
  if (!touch) return;
  const dx = touch.clientX - pan.x;
  const dy = touch.clientY - pan.y;
  if (Math.hypot(dx, dy) > DRAG_SLOP) pan.moved = true;
  panX.value = Math.max(0, pan.panX - dx);
  panY.value = Math.max(0, pan.panY - dy);
}

function onViewportTouchEnd(): void {
  if (pan && !pan.moved && Date.now() - lastTapAt < 600) {
    emit('select', null);
  }
  pan = null;
}

function onCardTouchStart(
  card: FreeCanvasCard,
  index: number,
  event: TouchEvent,
): void {
  event.stopPropagation();
  const touch = touchOf(event);
  if (!touch) return;
  const position = positionOf(card, index);
  drag = {
    id: card.note.id,
    startX: touch.clientX,
    startY: touch.clientY,
    originX: position.x,
    originY: position.y,
    moved: false,
  };
  emit('select', card.note.id);
}

function onCardTouchMove(event: TouchEvent): void {
  if (!drag) return;
  const touch = touchOf(event);
  if (!touch) return;
  const dx = (touch.clientX - drag.startX) / zoom.value;
  const dy = (touch.clientY - drag.startY) / zoom.value;
  if (!drag.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
  if (!drag.moved) {
    drag.moved = true;
    draggingId.value = drag.id;
  }
  dragPositions[drag.id] = {
    x: Math.max(4, drag.originX + dx),
    y: Math.max(4, drag.originY + dy),
  };
}

function onCardTouchEnd(): void {
  const state = drag;
  drag = null;
  draggingId.value = null;
  if (!state) return;
  lastCardTouchAt = Date.now();
  const position = dragPositions[state.id];
  if (state.moved && position) {
    lastTapAt = Date.now();
    emit('place', [
      { id: state.id, x: Math.round(position.x), y: Math.round(position.y) },
    ]);
    return;
  }
  emit('edit', state.id);
}

function onCardLongPress(card: FreeCanvasCard): void {
  drag = null;
  draggingId.value = null;
  lastMenuAt = Date.now();
  emit('menu', card.note);
}

function onCardTap(card: FreeCanvasCard): void {
  // 触摸设备已经由 touchend 打开，click 只服务于 H5 鼠标操作。
  if (Date.now() - lastMenuAt < 400) return;
  if (Date.now() - lastCardTouchAt < 500) return;
  if (Date.now() - lastTapAt < 280) return;
  emit('edit', card.note.id);
}

function zoomAtCenter(next: number): void {
  const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next));
  if (Math.abs(target - zoom.value) < 0.001) return;
  const centerX = viewportWidth.value / 2;
  const centerY = 320;
  const stageX = (panX.value + centerX) / zoom.value;
  const stageY = (panY.value + centerY) / zoom.value;
  zoom.value = target;
  panX.value = Math.max(0, stageX * target - centerX);
  panY.value = Math.max(0, stageY * target - centerY);
}

function zoomBy(factor: number): void {
  zoomAtCenter(zoom.value * factor);
}
</script>

<template>
  <view
    class="note-free"
    @touchstart="onViewportTouchStart"
    @touchmove.stop.prevent="onViewportTouchMove"
    @touchend="onViewportTouchEnd"
    @touchcancel="onViewportTouchEnd"
  >
    <view class="note-free-stage" :style="stageStyle">
      <view
        v-for="(card, index) in cards"
        :key="card.note.id"
        class="note-free-card"
        :class="{
          'is-active': card.note.id === activeNoteId,
          'is-dragging': draggingId === card.note.id,
        }"
        :style="cardStyle(card, index)"
        @touchstart.stop="onCardTouchStart(card, index, $event)"
        @touchmove.stop.prevent="onCardTouchMove"
        @touchend.stop="onCardTouchEnd"
        @touchcancel.stop="onCardTouchEnd"
        @longpress.stop="onCardLongPress(card)"
        @tap.stop="onCardTap(card)"
      >
        <text v-if="card.text" class="note-free-text">{{ card.text }}</text>
        <image
          v-else-if="card.thumb"
          class="note-free-thumb"
          :src="card.thumb"
          mode="aspectFill"
        />
        <view v-else class="note-free-empty-body">
          <ThemeIcon name="edit" glyph="✎" :size="18" tone="muted" />
        </view>
        <text class="note-free-time">{{ card.time }}</text>
      </view>
    </view>

    <view v-if="cards.length === 0" class="note-free-empty">
      <view class="note-free-empty-btn" @click.stop="emit('create')">
        <ThemeIcon name="plus" glyph="＋" :size="16" tone="current" />
        <text class="note-free-empty-text">{{ t('note.new') }}</text>
      </view>
    </view>

    <view class="note-free-zoom" @touchstart.stop @touchend.stop>
      <view class="note-free-zoom-btn" @click.stop="zoomBy(1 / 1.2)">
        <ThemeIcon name="minus" glyph="−" :size="14" tone="soft" />
      </view>
      <view class="note-free-zoom-value" @click.stop="zoomAtCenter(1)">
        {{ zoomLabel }}
      </view>
      <view class="note-free-zoom-btn" @click.stop="zoomBy(1.2)">
        <ThemeIcon name="plus" glyph="＋" :size="14" tone="soft" />
      </view>
    </view>
  </view>
</template>

<style scoped>
.note-free {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background-color: var(--ld-bg-alt);
  border: 2px solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.note-free-stage {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: top left;
}

.note-free-card {
  position: absolute;
  display: flex;
  flex-direction: column;
  padding: 12px;
  overflow: hidden;
  border: 2px solid rgba(59, 58, 54, 0.18);
  border-radius: 2px;
  box-shadow: 0 6px 14px rgba(59, 58, 54, 0.12);
}

.note-free-card.is-active {
  border-color: var(--ld-accent-dark);
  box-shadow: 0 0 0 2px var(--ld-accent-soft);
}

.note-free-card.is-dragging {
  box-shadow: var(--ld-drag-shadow);
  opacity: 0.96;
}

.note-free-text {
  flex: 1;
  overflow: hidden;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.55;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.note-free-thumb {
  flex: 1;
  width: 100%;
  min-height: 0;
  border-radius: 2px;
}

.note-free-empty-body {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
}

.note-free-time {
  flex: none;
  margin-top: 6px;
  font-size: var(--ld-fs-micro);
  opacity: 0.62;
}

.note-free-empty {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.note-free-empty-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 18px;
  color: var(--ld-accent-deep);
  background-color: var(--ld-panel);
  border: 2px solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  pointer-events: auto;
}

.note-free-empty-text {
  font-size: var(--ld-fs-body-sm);
}

.note-free-zoom {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: flex;
  align-items: center;
  overflow: hidden;
  background-color: var(--ld-panel);
  border: 2px solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.note-free-zoom-btn,
.note-free-zoom-value {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 34px;
  padding: 0 6px;
}

.note-free-zoom-value {
  min-width: 54px;
  font-size: var(--ld-fs-note);
  color: var(--ld-text-soft);
  border-right: 1px solid var(--ld-line);
  border-left: 1px solid var(--ld-line);
}
</style>
