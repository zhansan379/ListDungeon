import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onPageScroll } from '@dcloudio/uni-app';

export interface QuestHeroScrollOptions {
  /** 拖拽任务时暂停下拉回弹 */
  isDragging: () => boolean;
  collapsePx?: number;
}

/**
 * 冒险任务页头图折叠/下拉/吸顶逻辑。
 * 页面只消费样式与手势，不再维护 rAF、定时器和 H5 原生滚动监听。
 */
export function useQuestHeroScroll(options: QuestHeroScrollOptions) {
  const collapsePx = options.collapsePx ?? 104;

  const scrollTop = ref(0);
  const pull = ref(0);
  const pulling = ref(false);
  const releasing = ref(false);
  const snapping = ref(false);
  let touchStartY = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  let touchActive = false;
  let rawScrollTop = 0;
  let pendingScrollTop = 0;
  let scrollFrame: number | null = null;

  const progress = computed(() =>
    Math.min(1, Math.max(0, scrollTop.value / collapsePx)),
  );

  const heroStyle = computed(() => {
    const shift = Math.min(scrollTop.value, collapsePx) * 0.5;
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
    if (p <= 0) return { opacity: '0' };
    const blur = `blur(${p * 14}px)`;
    return {
      opacity: String(p),
      backdropFilter: blur,
      WebkitBackdropFilter: blur,
    };
  });

  const navTitleStyle = computed(() => ({
    opacity: String(Math.max(0, (progress.value - 0.55) / 0.45)),
  }));

  function cancelScrollFrame(): void {
    if (scrollFrame === null) return;
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scrollFrame);
    }
    scrollFrame = null;
  }

  function settle(target: number): void {
    if (snapping.value) return;
    snapping.value = true;
    cancelScrollFrame();
    pendingScrollTop = target;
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
    rawScrollTop = target;
    scrollTop.value = target;
    if (idleTimer) clearTimeout(idleTimer);
    snapTimer = setTimeout(() => {
      snapping.value = false;
    }, 400);
  }

  function maybeSettle(): void {
    if (snapping.value || pulling.value) return;
    const top = rawScrollTop;
    if (top <= 0 || top >= collapsePx) return;
    if (top < 2) {
      settle(0);
    } else if (top > collapsePx - 2) {
      settle(collapsePx);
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
    if (options.isDragging()) return;
    touchStartY = event.touches?.[0]?.clientY ?? 0;
    pulling.value = scrollTop.value <= 0;
    if (!pulling.value) return;
    pull.value = 0;
  }

  function onHeroTouchMove(event: {
    touches?: Array<{ clientY?: number }>;
  }): void {
    if (options.isDragging() || !pulling.value) return;
    const y = event.touches?.[0]?.clientY ?? touchStartY;
    pull.value = Math.max(0, y - touchStartY);
    if (releaseTimer) clearTimeout(releaseTimer);
    releasing.value = false;
  }

  function onHeroTouchEnd(): void {
    touchActive = false;
    if (options.isDragging()) return;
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

  function flushScroll(): void {
    scrollFrame = null;
    rawScrollTop = pendingScrollTop;
    const next = Math.max(0, Math.min(rawScrollTop, collapsePx));
    if (next !== scrollTop.value) scrollTop.value = next;
    if (pulling.value || snapping.value || touchActive) return;
    if (rawScrollTop <= 0 || rawScrollTop >= collapsePx) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      maybeSettle();
    }, 240);
  }

  function applyScroll(top: number): void {
    pendingScrollTop = top;
    if (scrollFrame !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      scrollFrame = requestAnimationFrame(flushScroll);
    } else {
      flushScroll();
    }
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

  // H5 原生滚动监听。函数在所有端都保留定义（App 端未注入 document 时自动跳过），
  // 避免条件编译把函数体删掉后，setup 返回对象里仍引用这些标识符而报 ReferenceError。
  let domScrollBound = false;
  let heroVisible = false;
  let syncScrollFrame: number | null = null;

  function bindDomScroll(): void {
    heroVisible = true;
    if (!domScrollBound && typeof document !== 'undefined') {
      document.addEventListener('scroll', onDomScroll, true);
      domScrollBound = true;
    }
    if (
      syncScrollFrame !== null &&
      typeof cancelAnimationFrame === 'function'
    ) {
      cancelAnimationFrame(syncScrollFrame);
    }
    if (typeof requestAnimationFrame === 'function') {
      syncScrollFrame = requestAnimationFrame(() => {
        syncScrollFrame = null;
        if (heroVisible) onDomScroll();
      });
    } else {
      onDomScroll();
    }
  }

  function unbindDomScroll(): void {
    heroVisible = false;
    if (
      syncScrollFrame !== null &&
      typeof cancelAnimationFrame === 'function'
    ) {
      cancelAnimationFrame(syncScrollFrame);
    }
    syncScrollFrame = null;
    if (!domScrollBound || typeof document === 'undefined') return;
    document.removeEventListener('scroll', onDomScroll, true);
    domScrollBound = false;
  }

  onMounted(() => {
    // #ifdef H5
    bindDomScroll();
    // #endif
  });

  function cancelPull(): void {
    pulling.value = false;
    pull.value = 0;
    releasing.value = false;
    if (releaseTimer) clearTimeout(releaseTimer);
  }

  /** 隐藏页面时收起下拉/吸附与所有滚动定时器。 */
  function resetHeroGesture(): void {
    touchActive = false;
    pulling.value = false;
    releasing.value = false;
    pull.value = 0;
    snapping.value = false;
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
    if (releaseTimer) {
      clearTimeout(releaseTimer);
      releaseTimer = undefined;
    }
    if (snapTimer) {
      clearTimeout(snapTimer);
      snapTimer = undefined;
    }
    cancelScrollFrame();
    rawScrollTop = scrollTop.value;
    pendingScrollTop = rawScrollTop;
  }

  onUnmounted(() => {
    // #ifdef H5
    unbindDomScroll();
    // #endif
    resetHeroGesture();
  });

  return {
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
  };
}
