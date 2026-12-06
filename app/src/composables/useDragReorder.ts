import { computed, getCurrentInstance, onUnmounted, ref } from 'vue';
import { onHide, onShow } from '@dcloudio/uni-app';
import { vibrateShort } from '@/platform/feedback';

export interface DragReorderOptions {
  /** 参与拖拽的行选择器；也可以按被拖行返回对应分组的选择器 */
  rowSelector: string | ((draggedId: string) => string);
  /** 当前有序 id 列表；传入被拖 id 时返回该分组内的 id */
  ids: (draggedId?: string) => string[];
  /** 拖拽结束后提交新顺序 */
  commit: (orderedIds: string[]) => void | Promise<void>;
  /** 行间距，默认 0 */
  gap?: number;
  /** 桌面端长按触发时长（毫秒） */
  pressMs?: number;
  /** 触摸端长按触发时长（毫秒），默认 350 */
  touchPressMs?: number;
  /** 触摸端允许的手指抖动范围（像素），超过则取消长按，默认 10 */
  touchSlopPx?: number;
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
  /** 长按已确认、准备/正在拖拽；用于立刻锁页面滚动 */
  const armed = ref(false);

  const dragging = computed(() => draggingId.value !== '');

  /** 让位中的行：先停在旧位置，下一帧再滑到新位置 */
  const rowOffsets = ref<Record<string, number>>({});
  /** 让位补间进行中：行上才挂 transition */
  const offsetTweening = ref(false);
  /** 松手后浮起的行正在落回槽位 */
  const settling = ref(false);

  /** 邻行让位补间时长，跟手指移动的速度匹配，不拖泥带水 */
  const OFFSET_MS = 190;
  /** 松手落位时长 */
  const SETTLE_MS = 170;

  let layout = new Map<string, RowRect>();
  /** 每行的槽位间距（含外边距），顺序变化后用它推算新的 top */
  let pitchOf = new Map<string, number>();
  /** 每行在拖拽开始时、它上方所有行的间距之和 */
  let initialCumTops = new Map<string, number>();
  let listTop = 0;
  let gap = options.gap ?? 0;
  let grabOffset = 0;
  let initialOrder: string[] = [];
  let session = 0;
  let commitToken = 0;

  let flipFrom: Record<string, number> = {};
  let flipStartedAt = 0;
  let flipTimer: ReturnType<typeof setTimeout> | undefined;
  let flipEndTimer: ReturnType<typeof setTimeout> | undefined;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  let mouseTimer: ReturnType<typeof setTimeout> | undefined;
  let mouseStart = { x: 0, y: 0 };
  let pendingMouseId = '';

  let touchTimer: ReturnType<typeof setTimeout> | undefined;
  let touchStart = { x: 0, y: 0 };
  let lastTouchAt = 0;
  /** 页面切走后禁止再启动拖拽，避免点击跳转时 touchend 丢失留下幽灵拖拽 */
  let pageHidden = false;

  function cancelTouchTimer(): void {
    if (touchTimer) {
      clearTimeout(touchTimer);
      touchTimer = undefined;
    }
  }

  /** 离开页面/卸载时清空待触发的长按与正在进行的拖拽 */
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
    shiftY.value = 0;
    order.value = null;
    rowOffsets.value = {};
    offsetTweening.value = false;
    settling.value = false;
    flipFrom = {};
  }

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

  function easeOutCubic(t: number): number {
    return 1 - Math.pow(1 - t, 3);
  }

  /** list 里排在 index 之前的行共占多少间距 */
  function cumulativeTopOf(list: string[], index: number): number {
    let top = 0;
    for (let i = 0; i < index; i += 1) {
      const rowId = list[i];
      if (rowId) top += pitchOf.get(rowId) ?? 0;
    }
    return top;
  }

  /**
   * 行在 list 这个顺序里的 top。
   * 测量值只在拖拽开始时有效；顺序一变就用间距增量推算，
   * 否则拖动的行会随着槽位搬家被弹到别处。
   */
  function slotTopOf(targetId: string, list: string[]): number {
    const rect = layout.get(targetId);
    if (!rect) return listTop;
    const index = list.indexOf(targetId);
    if (index < 0) return rect.top;
    return (
      rect.top +
      cumulativeTopOf(list, index) -
      (initialCumTops.get(targetId) ?? 0)
    );
  }

  /** 行此刻的位移：补间中按进度插值，否则用已经挂上去的偏移 */
  function currentOffset(targetId: string, now: number): number {
    if (!offsetTweening.value) return rowOffsets.value[targetId] ?? 0;
    const progress = Math.min(1, (now - flipStartedAt) / OFFSET_MS);
    return (flipFrom[targetId] ?? 0) * (1 - easeOutCubic(progress));
  }

  /**
   * 邻行让位：顺序变化的那一帧，把移动过的行留在旧位置（反向位移、不挂过渡），
   * 下一帧再挂过渡滑回 0。拖动中连续换位时从当前插值位置接着算，不会跳。
   */
  function animateNeighbors(prevOrder: string[], nextOrder: string[]): void {
    const now = Date.now();
    const offsets: Record<string, number> = {};
    for (const rowId of nextOrder) {
      if (rowId === draggingId.value) continue;
      const delta =
        currentOffset(rowId, now) +
        slotTopOf(rowId, prevOrder) -
        slotTopOf(rowId, nextOrder);
      if (Math.abs(delta) >= 0.5) offsets[rowId] = Math.round(delta);
    }

    clearFlipTimers();
    offsetTweening.value = false;
    flipFrom = offsets;
    rowOffsets.value = offsets;

    if (!Object.keys(offsets).length) return;

    // 等这一帧真的画出来，再挂 transition 让行滑向新位置。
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
      const scoped = instance?.proxy ? query.in(instance.proxy as any) : query;
      scoped
        .selectAll(selector)
        .boundingClientRect((result) => {
          resolve(Array.isArray(result) ? (result as any[]) : null);
        })
        .exec();
    });
  }

  function topOf(targetId: string): number {
    return slotTopOf(targetId, order.value ?? []);
  }

  async function start(id: string, clientY: number): Promise<void> {
    if (draggingId.value || pageHidden) return;
    const ids = options.ids(id);
    if (ids.length < 2 || !ids.includes(id)) return;

    armed.value = true;
    vibrateShort();

    const current = ++session;
    const selector =
      typeof options.rowSelector === 'function'
        ? options.rowSelector(id)
        : options.rowSelector;
    const rects = selector ? await measure(selector) : null;
    if (current !== session) return;
    if (!rects || rects.length !== ids.length) {
      armed.value = false;
      return;
    }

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
    if (!own) {
      armed.value = false;
      return;
    }

    layout = nextLayout;
    gap = options.gap ?? 0;
    listTop = Number(rects[0]?.top ?? own.top);
    initialOrder = ids.slice();
    commitToken += 1;

    // 相邻两行测量 top 的差就是这一行的槽位间距，自动带上外边距。
    // 最后一行没有下一行可量，用行高 + 平均间距兜底。
    pitchOf = new Map();
    let marginSum = 0;
    let marginCount = 0;
    ids.forEach((rowId, index) => {
      const rect = nextLayout.get(rowId);
      const nextRect = nextLayout.get(ids[index + 1] ?? '');
      if (!rect || !nextRect) return;
      const pitch = nextRect.top - rect.top;
      pitchOf.set(rowId, pitch);
      marginSum += pitch - rect.height;
      marginCount += 1;
    });
    const marginGuess =
      marginCount > 0 ? Math.max(0, marginSum / marginCount) : 0;
    ids.forEach((rowId) => {
      const rect = nextLayout.get(rowId);
      if (!rect || pitchOf.has(rowId)) return;
      pitchOf.set(rowId, rect.height + gap + marginGuess);
    });
    initialCumTops = new Map();
    let initialAcc = 0;
    ids.forEach((rowId) => {
      initialCumTops.set(rowId, initialAcc);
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
      animateNeighbors(list, next);
    }

    shiftY.value = clientY - grabOffset - topOf(dragId);
  }

  function end(): void {
    // 落位动画期间再次收到 touchend/mouseup（触摸开始被忽略但结束仍会冒泡）时直接忽略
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
      shiftY.value = 0;
      order.value = null;
      rowOffsets.value = {};
      offsetTweening.value = false;
      settling.value = false;
      return;
    }

    // 松手：浮起的行落回槽位后再撤掉抬起态，避免一帧跳回。
    settling.value = true;
    shiftY.value = 0;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = undefined;
      settling.value = false;
      draggingId.value = '';
      shiftY.value = 0;
    }, SETTLE_MS);

    const changed =
      finalOrder.length !== initialOrder.length ||
      finalOrder.some((id, index) => id !== initialOrder[index]);
    if (!changed) {
      order.value = null;
      return;
    }
    // 保持临时顺序直到落库并刷新完成，避免松手瞬间先弹回旧顺序再跳回来
    void Promise.resolve()
      .then(() => options.commit(finalOrder))
      .catch(() => undefined)
      .finally(() => {
        if (commitToken === token) order.value = null;
      });
  }

  /** 拖拽后短时间内拦截点击，避免误触完成/打开。 */
  function suppressClick(): boolean {
    return draggingId.value !== '' || Date.now() - lastDragAt.value < 500;
  }

  function rowStyle(id: string): Record<string, string> {
    if (id === draggingId.value) {
      return {
        transform: `translate3d(0, ${Math.round(shiftY.value)}px, 0)`,
        transition: settling.value
          ? `transform ${SETTLE_MS}ms var(--ld-ease-arrive), box-shadow ${SETTLE_MS}ms var(--ld-ease-feedback)`
          : 'transform 0s, box-shadow 160ms var(--ld-ease-feedback)',
      };
    }
    if (!offsetTweening.value && rowOffsets.value[id] === undefined) return {};
    return {
      transform: `translate3d(0, ${Math.round(rowOffsets.value[id] ?? 0)}px, 0)`,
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
    // 必须原地按住超过 touchPressMs 才进入拖拽；手指移动超过抖动范围就取消，
    // 保证「滑动页面」不会误触发排序。
    touchTimer = setTimeout(() => {
      touchTimer = undefined;
      void start(id, touchStart.y);
    }, options.touchPressMs ?? 350);
  }

  function onTouchMove(event: any): void {
    if (draggingId.value) {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      move(pointY(event));
      return;
    }
    if (!touchTimer) return;
    const point = pointXY(event);
    const dx = point.x - touchStart.x;
    const dy = point.y - touchStart.y;
    const slop = options.touchSlopPx ?? 10;
    if (dx * dx + dy * dy > slop * slop) cancelTouchTimer();
  }

  function onTouchEnd(): void {
    cancelTouchTimer();
    if (draggingId.value) {
      end();
      return;
    }
    if (armed.value) {
      // 长按已确认、行高还没测量完就松手：取消这次拖拽
      session += 1;
      armed.value = false;
    }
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
      if (armed.value) return;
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
    if (wasDragging) {
      end();
      return;
    }
    // 长按已确认、还没测量完就松手：取消这次拖拽
    if (armed.value) {
      session += 1;
      armed.value = false;
    }
  }

  function onMouseDown(id: string, event: MouseEvent): void {
    // #ifdef H5
    if (pageHidden || draggingId.value || typeof window === 'undefined') return;
    // 触摸后浏览器合成的 mouse 事件不要再次触发长按
    if (Date.now() - lastTouchAt < 800) return;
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

  // 点击行跳转时 WebView 可能收不到 touchend，长按定时器会在页面隐藏后触发；
  // 页面隐藏/卸载时必须主动清掉，否则返回时列表会停在幽灵拖拽态。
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
    armed,
    order,
    dragging,
    suppressClick,
    rowStyle,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onMouseDown,
  };
}
