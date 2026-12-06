import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { useNoteStore } from './note';

export type TabKey = 'quest' | 'skill' | 'growth' | 'profile' | 'note';

export interface TabItem {
  key: TabKey;
  url: string;
}

/** 固定四个主 tab；便签开启后作为第五个入口追加。 */
export const TAB_ITEMS: TabItem[] = [
  { key: 'quest', url: '/pages/quest/index' },
  { key: 'skill', url: '/pages/skill/index' },
  { key: 'growth', url: '/pages/growth/index' },
  { key: 'profile', url: '/pages/profile/index' },
];

export const NOTE_TAB: TabItem = { key: 'note', url: '/pages/note/index' };

const SLIDE_DURATION = 260;
/** 刚点过 tab 的时间窗：页面 onShow 用它判断「这次是切 tab 还是从子页返回」。 */
const SWITCH_WINDOW_MS = 2_000;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * 底部导航只保留一份全局状态：当前 tab 和指示圆位置。
 *
 * 点击后立刻 switchTab，不再等 260ms 动画结束；
 * 指示器动画由新页面 onShow 时从当前位置继续滑到目标。
 * 这里用 rAF 自己驱动，不依赖 watch 作用域，避免页面卸载后动画失效。
 */
export const useTabNavStore = defineStore('tabNav', () => {
  const note = useNoteStore();
  const activeKey = ref<TabKey>('quest');
  const indicatorIndex = ref(0);
  const moving = ref(false);
  let lastSwitchAt = 0;
  let frameId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let snapTimer: ReturnType<typeof setTimeout> | null = null;

  /** 便签关闭时不占底部导航位置；开启后放在卡组和成长之间。 */
  const tabs = computed<TabItem[]>(() =>
    note.enabled
      ? [...TAB_ITEMS.slice(0, 2), NOTE_TAB, ...TAB_ITEMS.slice(2)]
      : TAB_ITEMS,
  );

  function cancelAnimation(): void {
    if (frameId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(frameId);
      }
      frameId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (snapTimer !== null) {
      clearTimeout(snapTimer);
      snapTimer = null;
    }
  }

  function schedule(step: () => void): void {
    if (typeof requestAnimationFrame === 'function') {
      frameId = requestAnimationFrame(step);
    } else {
      // App 逻辑层可能没有 rAF；App.vue 会补，但这里再兜一层。
      timerId = setTimeout(step, 16);
    }
  }

  function animateTo(target: number): void {
    cancelAnimation();
    const from = indicatorIndex.value;
    if (from === target) {
      moving.value = false;
      return;
    }

    moving.value = true;
    // App 切到后台时 rAF 会暂停，补一个定时器保证回前台后不会停在中间。
    snapTimer = setTimeout(() => {
      indicatorIndex.value = target;
      moving.value = false;
      cancelAnimation();
    }, SLIDE_DURATION + 400);

    const startedAt = Date.now();
    const step = (): void => {
      const progress = Math.min(1, (Date.now() - startedAt) / SLIDE_DURATION);
      indicatorIndex.value = from + (target - from) * easeOutCubic(progress);
      if (progress < 1) {
        schedule(step);
      } else {
        indicatorIndex.value = target;
        moving.value = false;
        cancelAnimation();
      }
    };
    schedule(step);
  }

  /** 点击 tab：先导航，指示器动画交给目标页面的 show 继续。 */
  function go(key: TabKey): void {
    if (key === activeKey.value) return;
    const index = tabs.value.findIndex((tab) => tab.key === key);
    if (index < 0) return;

    lastSwitchAt = Date.now();
    activeKey.value = key;

    const url = tabs.value[index]?.url;
    if (!url) return;
    // 所有底部入口（含便签）都是 tabBar 页面，走 switchTab 才没有右进动画。
    uni.switchTab({
      url,
      fail: () => uni.reLaunch({ url }),
    });
  }

  /**
   * 每次页面显示时对齐 tab；返回 true 表示这次显示来自底部 tab 切换。
   * 页面可以据此跳过「刚切过、数据还新」时的全量刷新。
   */
  function show(key: TabKey): boolean {
    const index = Math.max(
      0,
      tabs.value.findIndex((tab) => tab.key === key),
    );
    const switched =
      key !== activeKey.value || Date.now() - lastSwitchAt < SWITCH_WINDOW_MS;

    activeKey.value = key;
    animateTo(index);
    return switched;
  }

  const activeIndex = computed(() =>
    Math.max(
      0,
      tabs.value.findIndex((tab) => tab.key === activeKey.value),
    ),
  );

  // 便签开关改变项数后，当前 tab 的序号会平移，指示器要立刻对齐。
  watch(
    () => tabs.value.map((tab) => tab.key).join('|'),
    () => {
      if (!moving.value) indicatorIndex.value = activeIndex.value;
    },
  );

  return {
    tabs,
    activeKey,
    activeIndex,
    indicatorIndex,
    moving,
    show,
    go,
  };
});
