<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { readImageFileAsDataUrl } from '@/platform/image';
import { buildDrawSegments } from './drawSegments';

const props = defineProps<{ visible: boolean }>();
const emit = defineEmits<{
  close: [];
  insert: [payload: { dataUrl: string; width: number; height: number }];
}>();

const { t } = useI18n();
const instance = getCurrentInstance();
const colors = ['#3b3a36', '#b96a5b', '#5b7fa6', '#5d7355'];
const penColor = ref(colors[0] as string);
const penWidth = ref(4);
const drawing = ref(false);
const buttonBusy = ref(false);

interface Stroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

const strokes = ref<Stroke[]>([]);
let paperRect = { left: 0, top: 0, width: 0, height: 0 };

const segments = computed(() => buildDrawSegments(strokes.value));

/** 笔迹的最小包围盒，四周留 12px 空白后作为插入图片的尺寸。 */
const contentBounds = computed(() => {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const stroke of strokes.value) {
    for (const point of stroke.points) {
      minX = Math.min(minX, point.x - stroke.width / 2);
      minY = Math.min(minY, point.y - stroke.width / 2);
      maxX = Math.max(maxX, point.x + stroke.width / 2);
      maxY = Math.max(maxY, point.y + stroke.width / 2);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const pad = 12;
  const left = Math.max(0, Math.floor(minX - pad));
  const top = Math.max(0, Math.floor(minY - pad));
  const right = Math.min(paperRect.width || maxX + pad, Math.ceil(maxX + pad));
  const bottom = Math.min(
    paperRect.height || maxY + pad,
    Math.ceil(maxY + pad),
  );
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
});

const exportSize = computed(() => {
  const bounds = contentBounds.value;
  const width = Math.max(1, bounds?.width ?? (paperRect.width || 320));
  const height = Math.max(1, bounds?.height ?? (paperRect.height || 480));
  const maxEdge = 1600;
  // 新画布按 DPR 输出，同时限制单边不超过 1600，避免整屏涂鸦体积过大。
  const scale = Math.min(2, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
    x: bounds?.x ?? 0,
    y: bounds?.y ?? 0,
  };
});

function measurePaper(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof uni === 'undefined') {
      resolve(false);
      return;
    }
    uni
      .createSelectorQuery()
      .in(instance?.proxy as never)
      .select('#note-draw-paper')
      .boundingClientRect((rect: any) => {
        if (!rect?.width) {
          resolve(false);
          return;
        }
        paperRect = {
          left: Number(rect.left) || 0,
          top: Number(rect.top) || 0,
          width: Number(rect.width) || 0,
          height: Number(rect.height) || 0,
        };
        resolve(true);
      })
      .exec();
  });
}

async function setupPaper(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    if (await measurePaper()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function pointOf(event: TouchEvent): { x: number; y: number } | null {
  const touch = event.touches[0] ?? event.changedTouches[0];
  if (!touch) return null;
  const clientX = Number(touch.clientX);
  const clientY = Number(touch.clientY);
  if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
    return {
      x: clientX - paperRect.left,
      y: clientY - paperRect.top,
    };
  }
  const x = Number((touch as unknown as { x?: number }).x);
  const y = Number((touch as unknown as { y?: number }).y);
  if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  return null;
}

function onTouchStart(event: TouchEvent): void {
  const point = pointOf(event);
  if (!point) return;
  drawing.value = true;
  strokes.value.push({
    color: penColor.value,
    width: penWidth.value,
    points: [point],
  });
}

function onTouchMove(event: TouchEvent): void {
  if (!drawing.value) return;
  const current = strokes.value[strokes.value.length - 1];
  const point = pointOf(event);
  if (!current || !point) return;
  const prev = current.points[current.points.length - 1];
  if (prev && Math.hypot(point.x - prev.x, point.y - prev.y) < 0.8) return;
  current.points.push(point);
}

function onTouchEnd(): void {
  drawing.value = false;
}

function undo(): void {
  strokes.value.pop();
}

function clear(): void {
  strokes.value = [];
}

function cancel(): void {
  emit('close');
}

function drawSegments(
  ctx: any,
  scale: number,
  offsetX: number,
  offsetY: number,
): void {
  for (const stroke of strokes.value) {
    if (stroke.points.length === 0) continue;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (stroke.points.length === 1) {
      const point = stroke.points[0];
      if (!point) continue;
      ctx.beginPath();
      ctx.arc(
        (point.x - offsetX) * scale,
        (point.y - offsetY) * scale,
        (stroke.width * scale) / 2,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    stroke.points.forEach((point, index) => {
      const x = (point.x - offsetX) * scale;
      const y = (point.y - offsetY) * scale;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}

function drawLegacy(
  ctx: any,
  scale: number,
  offsetX: number,
  offsetY: number,
): void {
  for (const stroke of strokes.value) {
    if (stroke.points.length === 0) continue;
    ctx.setStrokeStyle(stroke.color);
    ctx.setFillStyle(stroke.color);
    ctx.setLineWidth(stroke.width * scale);
    ctx.setLineCap('round');
    ctx.setLineJoin('round');
    if (stroke.points.length === 1) {
      const point = stroke.points[0];
      if (!point) continue;
      ctx.beginPath();
      ctx.arc(
        (point.x - offsetX) * scale,
        (point.y - offsetY) * scale,
        (stroke.width * scale) / 2,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    stroke.points.forEach((point, index) => {
      const x = (point.x - offsetX) * scale;
      const y = (point.y - offsetY) * scale;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}

function exportH5(): string | null {
  // #ifdef H5
  const canvas = document.createElement('canvas');
  canvas.width = exportSize.value.width;
  canvas.height = exportSize.value.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  drawSegments(
    ctx,
    exportSize.value.scale,
    exportSize.value.x,
    exportSize.value.y,
  );
  return canvas.toDataURL('image/png');
  // #endif
  return null;
}

function exportApp(): Promise<string> {
  return new Promise((resolve, reject) => {
    const ctx = uni.createCanvasContext(
      'note-draw-export',
      instance?.proxy as never,
    );
    drawLegacy(
      ctx,
      exportSize.value.scale,
      exportSize.value.x,
      exportSize.value.y,
    );
    ctx.draw(false, () => {
      uni.canvasToTempFilePath({
        canvasId: 'note-draw-export',
        fileType: 'png',
        success: async (result) => {
          try {
            resolve(await readImageFileAsDataUrl(result.tempFilePath));
          } catch (error) {
            reject(error);
          }
        },
        fail: reject,
      });
    });
  });
}

async function exportDrawing(): Promise<string> {
  const h5 = exportH5();
  if (h5) return h5;
  return exportApp();
}

async function insert(): Promise<void> {
  if (buttonBusy.value) return;
  const bounds = contentBounds.value;
  if (strokes.value.length === 0 || !bounds) {
    emit('close');
    return;
  }
  buttonBusy.value = true;
  try {
    const dataUrl = await exportDrawing();
    if (!dataUrl) return;
    emit('insert', {
      dataUrl,
      width: bounds.width,
      height: bounds.height,
    });
    emit('close');
  } catch {
    uni.showToast({ title: t('note.drawFailed'), icon: 'none' });
  } finally {
    buttonBusy.value = false;
  }
}

watch(
  () => props.visible,
  async (visible) => {
    if (!visible) return;
    strokes.value = [];
    await nextTick();
    await setupPaper();
  },
);
</script>

<template>
  <view v-if="visible" class="draw-screen">
    <view
      id="note-draw-paper"
      class="draw-paper"
      @touchstart.stop.prevent="onTouchStart"
      @touchmove.stop.prevent="onTouchMove"
      @touchend.stop.prevent="onTouchEnd"
      @touchcancel.stop.prevent="onTouchEnd"
    >
      <view
        v-for="(segment, index) in segments"
        :key="index"
        class="draw-segment"
        :style="{
          left: `${segment.left}px`,
          top: `${segment.top}px`,
          width: `${segment.length}px`,
          height: `${segment.width}px`,
          backgroundColor: segment.color,
          borderRadius: `${segment.width / 2}px`,
          transform: `rotate(${segment.angle}deg)`,
        }"
      />
    </view>

    <view class="draw-top">
      <view class="draw-close" :aria-label="t('common.cancel')" @click="cancel">
        <ThemeIcon name="close" glyph="×" :size="20" tone="soft" />
      </view>
      <view class="draw-top-actions">
        <view class="draw-text-btn" @click="undo">{{ t('note.undo') }}</view>
        <view class="draw-text-btn" @click="clear">{{ t('note.clear') }}</view>
        <view
          class="draw-text-btn is-primary"
          :class="{ 'is-busy': buttonBusy }"
          @click="insert"
        >
          {{ t('note.drawInsert') }}
        </view>
      </view>
    </view>

    <view class="draw-bottom">
      <view
        v-for="color in colors"
        :key="color"
        class="draw-swatch"
        :class="{ 'is-active': penColor === color }"
        :style="{ backgroundColor: color }"
        @click="penColor = color"
      />
    </view>

    <!-- #ifdef APP-PLUS -->
    <canvas
      id="note-draw-export"
      canvas-id="note-draw-export"
      class="draw-export"
      :style="{
        width: `${exportSize.width}px`,
        height: `${exportSize.height}px`,
      }"
    />
    <!-- #endif -->
  </view>
</template>

<style scoped>
.draw-screen {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 200;
  background-color: transparent;
}

.draw-paper {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: transparent;
}

.draw-segment {
  position: absolute;
  transform-origin: 0 50%;
  pointer-events: none;
}

.draw-export {
  position: fixed;
  top: 0;
  left: -99999px;
  opacity: 0;
  pointer-events: none;
}

.draw-top {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(10px + env(safe-area-inset-top)) 16px 10px;
  background-color: var(--ld-panel);
  border-bottom: 1px solid var(--ld-line);
}

.draw-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
}

.draw-top-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.draw-text-btn {
  padding: 8px 12px;
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
  background-color: rgba(255, 253, 247, 0.68);
  border: 1px solid rgba(59, 58, 54, 0.18);
  border-radius: 2px;
}

.draw-text-btn.is-primary {
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-color: var(--ld-accent-dark);
}

.draw-text-btn.is-busy {
  opacity: 0.55;
}

.draw-bottom {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  padding: 12px 16px calc(18px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: 1px solid var(--ld-line);
}

.draw-swatch {
  width: 30px;
  height: 30px;
  border: 2px solid rgba(255, 253, 247, 0.9);
  border-radius: 50%;
  box-shadow: 0 0 0 1px rgba(59, 58, 54, 0.22);
}

.draw-swatch.is-active {
  box-shadow: 0 0 0 2px var(--ld-ink);
  transform: scale(1.08);
}
</style>
