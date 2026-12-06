import { computed, getCurrentInstance, onUnmounted, ref } from 'vue';
import { onHide, onShow } from '@dcloudio/uni-app';
import { vibrateShort } from '@/platform/feedback';

export interface NoteDragReorderOptions {
  /** 当前分组里的便签 id，顺序必须与 DOM 一致 */
  ids: (draggedId: string) => string[];
  /** 当前分组卡片的 DOM 选择器 */
  selector: (draggedId: string) => string;
  /** 拖拽结束后提交新顺序 */
  commit: (orderedIds: string[]) => void | Promise<void>;
}

interface CardRect {
  left: number;
  width: number;
}

function pointX(event: any): number {
  const touch = event?.touches?.[0] ?? event?.changedTouches?.[0];
  if (touch) return Number(touch.clientX ?? touch.pageX ?? 0);
  return Number(event?.clientX ?? 0);
}

function pointXY(event: any): { x: number; y: number } {
  const touch = event?.touches?.[0] ?? event?.changedTouches?.[0];
  if (touch) {
    return {
      x: Number(touch.clientX ?? touch.pageX ?? 0),
      y: Number(touch.clientY ?? touch.pageY ?? 0),
    };
  }
  return { x: Number(event?.clientX ?? 0), y: Number(event?.clientY ?? 0) };
}

/** 分组横排卡片的横向长按排序；交互与任务列表的 useDragReorder 一致。 */
export function useNoteDragReorder(options: NoteDragReorderOptions) {
  const instance = getCurrentInstance();

  const draggingId = ref('');
  const armed = ref(false);
  const order = ref<string[] | null>(null);
  const shiftX = ref(0);
  const lastDragAt = ref(0);
  const rowOffsets = ref<Record<string, number>>({});
  const offsetTweening = ref(false);
  const settling = ref(false);

  const dragging = computed(() => draggingId.value !== '');

  const OFFSET_MS = 190;
  const SETTLE_MS = 170;

  let layout = new Map<string, CardRect>();
  let pitchOf = new Map<string, number>();
  let initialCumLefts = new Map<string, number>();
  let laneLeft = 0;
  let grabOffset = 0;
  let initialOrder: string[] = [];
  let session = 0;
  let commitToken = 0;

  let flipFrom: Record<string, number> = {};
  let flipStartedAt = 0;
  let flipTimer: ReturnType<typeof setTimeout> | undefined;
  let flipEndTimer: ReturnType<typeof setTimeout> | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  let touchTimer: ReturnType<typeof setTimeout> | undefined;
  let touchStart = { x: 0, y: 0 };
  let lastTouchAt = 0;
  let pageHidden = false;

  let mouseTimer: ReturnType<typeof setTimeout> | undefined;
  let mouseStart = { x: 0, y: 0 };
  let pendingMouseId = '';

  function clearFlipTimers(): void {
    if (flipTimer) {
      clearTimeout(flipTimer);
      flipTimer = undefined;
    }
    if (flipEndTimer) {
      clearTimeout(flipEndTimer);
      flipEndTimer = undefined;
    }
  }

  function cancelTouchTimer(): void {
    if (touchTimer) {
      clearTimeout(touchTimer);
      touchTimer = undefined;
    }
  }

  function cancelMouse(): void {
    if (mouseTimer) {
      clearTimeout(mouseTimer);
      mouseTimer = undefined;
    }
    pendingMouseId = '';
    removeMouseListeners();
  }

  function cancelGesture(): void {
    session += 1;
    cancelTouchTimer();
    cancelMouse();
    clearFlipTimers();
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = undefined;
    }
    armed.value = false;
    draggingId.value = '';
    shiftX.value = 0;
    order.value = null;
    rowOffsets.value = {};
    offsetTweening.value = false;
    settling.value = false;
    flipFrom = {};
  }

  function easeOutCubic(t: number): number {
    return 1 - Math.pow(1 - t, 3);
  }

  function cumulativeLeftOf(list: string[], index: number): number {
    let left = 0;
    for (let i = 0; i < index; i += 1) {
      const rowId = list[i];
      if (rowId) left += pitchOf.get(rowId) ?? 0;
    }
    return left;
  }

  function slotLeftOf(targetId: string, list: string[]): number {
    const rect = layout.get(targetId);
    if (!rect) return laneLeft;
    const index = list.indexOf(targetId);
    if (index < 0) return rect.left;
    return (
      rect.left +
      cumulativeLeftOf(list, index) -
      (initialCumLefts.get(targetId) ?? 0)
    );
  }

  function currentOffset(targetId: string, now: number): number {
    if (!offsetTweening.value) return rowOffsets.value[targetId] ?? 0;
    const progress = Math.min(1, (now - flipStartedAt) / OFFSET_MS);
    return (flipFrom[targetId] ?? 0) * (1 - easeOutCubic(progress));
  }

  function animateNeighbors(prevOrder: string[], nextOrder: string[]): void {
    const now = Date.now();
    const offsets: Record<string, number> = {};
    for (const rowId of nextOrder) {
      if (rowId === draggingId.value) continue;
      const delta =
        currentOffset(rowId, now) +
        slotLeftOf(rowId, prevOrder) -
        slotLeftOf(rowId, nextOrder);
      if (Math.abs(delta) >= 0.5) offsets[rowId] = Math.round(delta);
    }

    clearFlipTimers();
    offsetTweening.value = false;
    flipFrom = offsets;
    rowOffsets.value = offsets;
    if (!Object.keys(offsets).length) return;

    flipTimer = setTimeout(() => {
      flipTimer = undefined;
      flipStartedAt = Date.now();
      offsetTweening.value = true;
      rowOffsets.value = {};
      flipEndTimer = setTimeout(() => {
        flipEndTimer = undefined;
        offsetTweening.value = false;
        flipFrom = {};
      }, OFFSET_MS + 24);
    }, 16);
  }

  function measure(selector: string): Promise<any[] | null> {
    return new Promise((resolve) => {
      const query = uni.createSelectorQuery();
      const scoped = instance?.proxy
        ? query.in(instance.proxy as never)
        : query;
      scoped
        .selectAll(selector)
        .boundingClientRect((result) => {
          resolve(Array.isArray(result) ? (result as any[]) : null);
        })
        .exec();
    });
  }

  async function start(id: string, clientX: number): Promise<void> {
    if (draggingId.value || pageHidden) return;
    const ids = options.ids(id);
    if (ids.length < 2 || !ids.includes(id)) return;

    armed.value = true;
    vibrateShort();

    const current = ++session;
    const rects = await measure(options.selector(id));
    if (current !== session) return;
    if (!rects || rects.length !== ids.length) {
      armed.value = false;
      return;
    }

    const nextLayout = new Map<string, CardRect>();
    ids.forEach((rowId, index) => {
      const rect = rects[index];
      if (rect) {
        nextLayout.set(rowId, {
          left: Number(rect.left),
          width: Number(rect.width),
        });
      }
    });

    const own = nextLayout.get(id);
    if (!own) {
      armed.value = false;
      return;
    }

    layout = nextLayout;
    laneLeft = Number(rects[0]?.left ?? own.left);
    initialOrder = ids.slice();
    commitToken += 1;

    pitchOf = new Map();
    let gapSum = 0;
    let gapCount = 0;
    ids.forEach((rowId, index) => {
      const rect = nextLayout.get(rowId);
      const nextRect = nextLayout.get(ids[index + 1] ?? '');
      if (!rect || !nextRect) return;
      const pitch = nextRect.left - rect.left;
      pitchOf.set(rowId, pitch);
      gapSum += pitch - rect.width;
      gapCount += 1;
    });
    const gapGuess = gapCount > 0 ? Math.max(0, gapSum / gapCount) : 0;
    ids.forEach((rowId) => {
      const rect = nextLayout.get(rowId);
      if (!rect || pitchOf.has(rowId)) return;
      pitchOf.set(rowId, rect.width + gapGuess);
    });

    initialCumLefts = new Map();
    let initialAcc = 0;
    ids.forEach((rowId) => {
      initialCumLefts.set(rowId, initialAcc);
      initialAcc += pitchOf.get(rowId) ?? 0;
    });

    clearFlipTimers();
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = undefined;
    }
    rowOffsets.value = {};
    offsetTweening.value = false;
    settling.value = false;
    grabOffset = clientX - own.left;
    draggingId.value = id;
    order.value = ids.slice();
    shiftX.value = 0;
  }

  function move(clientX: number): void {
    const list = order.value;
    if (!draggingId.value || !list) return;

    const dragId = draggingId.value;
    const ownWidth = layout.get(dragId)?.width ?? 0;
    const desiredCenter = clientX - grabOffset + ownWidth / 2;

    let target = 0;
    for (const rowId of list) {
      if (rowId === dragId) continue;
      const rect = layout.get(rowId);
      if (!rect) continue;
      if (desiredCenter > slotLeftOf(rowId, list) + rect.width / 2) target += 1;
    }

    const from = list.indexOf(dragId);
    if (target !== from && target >= 0 && target < list.length) {
      const next = list.slice();
      next.splice(from, 1);
      next.splice(target, 0, dragId);
      order.value = next;
      animateNeighbors(list, next);
    }

    shiftX.value =
      clientX - grabOffset - slotLeftOf(dragId, order.value ?? list);
  }

  function end(): void {
    if (settling.value) return;
    session += 1;
    const token = ++commitToken;
    const finalOrder = order.value;
    const didDrag = Boolean(draggingId.value);
    if (didDrag) lastDragAt.value = Date.now();
    cancelTouchTimer();
    armed.value = false;

    if (!didDrag || !finalOrder) {
      draggingId.value = '';
      shiftX.value = 0;
      order.value = null;
      rowOffsets.value = {};
      offsetTweening.value = false;
      settling.value = false;
      return;
    }

    settling.value = true;
    shiftX.value = 0;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = undefined;
      settling.value = false;
      draggingId.value = '';
      shiftX.value = 0;
    }, SETTLE_MS);

    const changed =
      finalOrder.length !== initialOrder.length ||
      finalOrder.some((id, index) => id !== initialOrder[index]);
    if (!changed) {
      order.value = null;
      return;
    }
    void Promise.resolve()
      .then(() => options.commit(finalOrder))
      .catch(() => undefined)
      .finally(() => {
        if (commitToken === token) order.value = null;
      });
  }

  function suppressClick(): boolean {
    return draggingId.value !== '' || Date.now() - lastDragAt.value < 500;
  }

  function cardStyle(id: string): Record<string, string | number> {
    if (id === draggingId.value) {
      return {
        zIndex: 60,
        transform: `translate3d(${Math.round(shiftX.value)}px, 0, 0)`,
        transition: settling.value
          ? `transform ${SETTLE_MS}ms var(--ld-ease-arrive), box-shadow ${SETTLE_MS}ms var(--ld-ease-feedback)`
          : 'transform 0s, box-shadow 160ms var(--ld-ease-feedback)',
      };
    }
    if (!offsetTweening.value && rowOffsets.value[id] === undefined) return {};
    return {
      transform: `translate3d(${Math.round(rowOffsets.value[id] ?? 0)}px, 0, 0)`,
      transition: offsetTweening.value
        ? `transform ${OFFSET_MS}ms var(--ld-ease-travel)`
        : 'none',
    };
  }

  function onTouchStart(id: string, event: any): void {
    lastTouchAt = Date.now();
    if (pageHidden || draggingId.value || armed.value || touchTimer) return;
    const point = pointXY(event);
    touchStart = point;
    touchTimer = setTimeout(() => {
      touchTimer = undefined;
      void start(id, touchStart.x);
    }, 350);
  }

  function onTouchMove(event: any): void {
    if (draggingId.value) {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      move(pointX(event));
      return;
    }
    if (!touchTimer) return;
    const point = pointXY(event);
    const dx = point.x - touchStart.x;
    const dy = point.y - touchStart.y;
    if (dx * dx + dy * dy > 100) cancelTouchTimer();
  }

  function onTouchEnd(): void {
    cancelTouchTimer();
    if (draggingId.value) {
      end();
      return;
    }
    if (armed.value) {
      session += 1;
      armed.value = false;
    }
  }

  function removeMouseListeners(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('mousemove', onWindowMouseMove);
    window.removeEventListener('mouseup', onWindowMouseUp);
  }

  function onWindowMouseMove(event: MouseEvent): void {
    if (!draggingId.value) {
      if (armed.value) return;
      const dx = event.clientX - mouseStart.x;
      const dy = event.clientY - mouseStart.y;
      if (dx * dx + dy * dy > 64) cancelMouse();
      return;
    }
    event.preventDefault();
    move(event.clientX);
  }

  function onWindowMouseUp(): void {
    const wasDragging = Boolean(draggingId.value);
    cancelMouse();
    if (wasDragging) {
      end();
      return;
    }
    if (armed.value) {
      session += 1;
      armed.value = false;
    }
  }

  function onMouseDown(id: string, event: MouseEvent): void {
    // #ifdef H5
    if (pageHidden || draggingId.value || typeof window === 'undefined') return;
    if (Date.now() - lastTouchAt < 800) return;
    cancelMouse();
    pendingMouseId = id;
    mouseStart = { x: event.clientX, y: event.clientY };
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    mouseTimer = setTimeout(() => {
      mouseTimer = undefined;
      const target = pendingMouseId;
      if (target) void start(target, mouseStart.x);
    }, 280);
    // #endif
  }

  onShow(() => {
    pageHidden = false;
  });
  onHide(() => {
    pageHidden = true;
    cancelGesture();
  });
  onUnmounted(cancelGesture);

  return {
    draggingId,
    dragging,
    armed,
    order,
    cardStyle,
    suppressClick,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onMouseDown,
  };
}
