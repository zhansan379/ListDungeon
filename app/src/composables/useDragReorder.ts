import { computed, getCurrentInstance, ref } from 'vue';

export interface DragReorderOptions {
  /** 参与拖拽的行选择器，DOM 顺序必须与 ids() 一致 */
  rowSelector: string;
  /** 当前有序 id 列表 */
  ids: () => string[];
  /** 拖拽结束后提交新顺序 */
  commit: (orderedIds: string[]) => void | Promise<void>;
  /** 行间距，默认 0 */
  gap?: number;
  /** 桌面端长按触发时长（毫秒） */
  pressMs?: number;
}

interface RowRect {
  top: number;
  height: number;
}

function pointY(event: any): number {
  const touch = event?.touches?.[0] ?? event?.changedTouches?.[0];
  if (touch) return Number(touch.clientY ?? touch.pageY ?? 0);
  if (typeof event?.clientY === 'number') return event.clientY;
  return 0;
}

/**
 * 长按拖拽排序（触摸 + 桌面鼠标），适合高度不固定的列表。
 * 行高在拖拽开始时测量，拖拽过程中数组顺序实时变化，提交时再落库。
 */
export function useDragReorder(options: DragReorderOptions) {
  const instance = getCurrentInstance();

  const draggingId = ref('');
  const order = ref<string[] | null>(null);
  const shiftY = ref(0);
  const lastDragAt = ref(0);

  const dragging = computed(() => draggingId.value !== '');

  let layout = new Map<string, RowRect>();
  let listTop = 0;
  let gap = options.gap ?? 0;
  let grabOffset = 0;
  let initialOrder: string[] = [];
  let session = 0;

  let mouseTimer: ReturnType<typeof setTimeout> | undefined;
  let mouseStart = { x: 0, y: 0 };
  let pendingMouseId = '';

  function measure(): Promise<any[] | null> {
    return new Promise((resolve) => {
      const query = uni.createSelectorQuery();
      const scoped = instance?.proxy ? query.in(instance.proxy as any) : query;
      scoped
        .selectAll(options.rowSelector)
        .boundingClientRect((result) => {
          resolve(Array.isArray(result) ? (result as any[]) : null);
        })
        .exec();
    });
  }

  function topOf(targetId: string): number {
    const list = order.value ?? [];
    let top = listTop;
    for (const rowId of list) {
      if (rowId === targetId) return top;
      top += (layout.get(rowId)?.height ?? 0) + gap;
    }
    return top;
  }

  async function start(id: string, clientY: number): Promise<void> {
    if (draggingId.value) return;
    const ids = options.ids();
    if (ids.length < 2 || !ids.includes(id)) return;

    const current = ++session;
    const rects = await measure();
    if (current !== session) return;
    if (!rects || rects.length !== ids.length) return;

    const nextLayout = new Map<string, RowRect>();
    ids.forEach((rowId, index) => {
      const rect = rects[index];
      if (rect)
        nextLayout.set(rowId, {
          top: Number(rect.top),
          height: Number(rect.height),
        });
    });

    const own = nextLayout.get(id);
    if (!own) return;

    layout = nextLayout;
    gap = options.gap ?? 0;
    listTop = Number(rects[0]?.top ?? own.top);
    initialOrder = ids.slice();
    order.value = ids.slice();
    grabOffset = clientY - own.top;
    draggingId.value = id;
    shiftY.value = 0;
  }

  function move(clientY: number): void {
    const list = order.value;
    if (!draggingId.value || !list) return;

    const dragId = draggingId.value;
    const ownHeight = layout.get(dragId)?.height ?? 0;
    const desiredCenter = clientY - grabOffset + ownHeight / 2;

    let target = 0;
    for (const rowId of list) {
      if (rowId === dragId) continue;
      const rect = layout.get(rowId);
      if (!rect) continue;
      if (desiredCenter > topOf(rowId) + rect.height / 2) target += 1;
    }

    const from = list.indexOf(dragId);
    if (target !== from && target >= 0 && target < list.length) {
      const next = list.slice();
      next.splice(from, 1);
      next.splice(target, 0, dragId);
      order.value = next;
    }

    shiftY.value = clientY - grabOffset - topOf(dragId);
  }

  function end(): void {
    session += 1;
    const finalOrder = order.value;
    const didDrag = Boolean(draggingId.value);
    if (didDrag) lastDragAt.value = Date.now();
    draggingId.value = '';
    order.value = null;
    shiftY.value = 0;

    if (!didDrag || !finalOrder) return;
    const changed =
      finalOrder.length !== initialOrder.length ||
      finalOrder.some((id, index) => id !== initialOrder[index]);
    if (changed) void options.commit(finalOrder);
  }

  /** 拖拽后短时间内拦截点击，避免误触完成/打开。 */
  function suppressClick(): boolean {
    return draggingId.value !== '' || Date.now() - lastDragAt.value < 500;
  }

  function rowStyle(id: string): Record<string, string> {
    if (id !== draggingId.value) return {};
    return { transform: `translateY(${Math.round(shiftY.value)}px)` };
  }

  function onLongPress(id: string, event: any): void {
    void start(id, pointY(event));
  }

  function onTouchMove(event: any): void {
    if (!draggingId.value) return;
    event?.preventDefault?.();
    event?.stopPropagation?.();
    move(pointY(event));
  }

  function onTouchEnd(): void {
    if (!draggingId.value) return;
    end();
  }

  function removeMouseListeners(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('mousemove', onWindowMouseMove);
    window.removeEventListener('mouseup', onWindowMouseUp);
  }

  function cancelMouse(): void {
    if (mouseTimer) {
      clearTimeout(mouseTimer);
      mouseTimer = undefined;
    }
    pendingMouseId = '';
    removeMouseListeners();
  }

  function onWindowMouseMove(event: MouseEvent): void {
    if (!draggingId.value) {
      const dx = event.clientX - mouseStart.x;
      const dy = event.clientY - mouseStart.y;
      if (dx * dx + dy * dy > 64) cancelMouse();
      return;
    }
    event.preventDefault();
    move(event.clientY);
  }

  function onWindowMouseUp(): void {
    const wasDragging = Boolean(draggingId.value);
    cancelMouse();
    if (wasDragging) end();
  }

  function onMouseDown(id: string, event: MouseEvent): void {
    // #ifdef H5
    if (draggingId.value || typeof window === 'undefined') return;
    cancelMouse();
    pendingMouseId = id;
    mouseStart = { x: event.clientX, y: event.clientY };
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    mouseTimer = setTimeout(() => {
      mouseTimer = undefined;
      const target = pendingMouseId;
      if (target) void start(target, mouseStart.y);
    }, options.pressMs ?? 280);
    // #endif
  }

  return {
    draggingId,
    order,
    dragging,
    suppressClick,
    rowStyle,
    onLongPress,
    onTouchMove,
    onTouchEnd,
    onMouseDown,
  };
}
