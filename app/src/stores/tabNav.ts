import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { useTransition } from '@vueuse/core';

export type TabKey = 'quest' | 'skill' | 'growth' | 'profile';

export interface TabItem {
  key: TabKey;
  url: string;
}

export const TAB_ITEMS: TabItem[] = [
  { key: 'quest', url: '/pages/quest/index' },
  { key: 'skill', url: '/pages/skill/index' },
  { key: 'growth', url: '/pages/growth/index' },
  { key: 'profile', url: '/pages/profile/index' },
];

const SLIDE_DURATION = 260;
const FALLBACK_MS = 420;

/**
 * 底部导航只保留一份全局状态：
 * 当前 tab、指示圆位置、切换锁。页面实例再多也共用同一套数值，不会再各算各的。
 */
export const useTabNavStore = defineStore('tabNav', () => {
  const activeKey = ref<TabKey>('quest');
  const targetIndex = ref(0);
  const moving = ref(false);
  const pendingUrl = ref<string | null>(null);
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

  const activeIndex = computed(() =>
    Math.max(
      0,
      TAB_ITEMS.findIndex((tab) => tab.key === activeKey.value),
    ),
  );

  function clearFallback(): void {
    if (!fallbackTimer) return;
    clearTimeout(fallbackTimer);
    fallbackTimer = undefined;
  }

  function commit(): void {
    const url = pendingUrl.value;
    if (!url) return;

    const index = targetIndex.value;
    pendingUrl.value = null;
    moving.value = false;
    activeKey.value = TAB_ITEMS[index]?.key ?? activeKey.value;
    clearFallback();

    uni.switchTab({
      url,
      fail: () => uni.reLaunch({ url }),
    });
  }

  const slide = useTransition(targetIndex, {
    duration: SLIDE_DURATION,
    transition: [0.22, 0.61, 0.36, 1],
    onFinished: commit,
  });

  const indicatorIndex = computed(() =>
    moving.value ? slide.value : activeIndex.value,
  );

  /** 每次页面显示时对齐到该页 tab；不动画，避免来回切时数值漂移。 */
  function show(key: TabKey): void {
    clearFallback();
    moving.value = false;
    pendingUrl.value = null;
    activeKey.value = key;
    targetIndex.value = Math.max(
      0,
      TAB_ITEMS.findIndex((tab) => tab.key === key),
    );
  }

  function go(key: TabKey): void {
    if (moving.value || key === activeKey.value) return;
    const index = TAB_ITEMS.findIndex((tab) => tab.key === key);
    if (index < 0) return;

    moving.value = true;
    pendingUrl.value = TAB_ITEMS[index]?.url ?? null;
    targetIndex.value = index;
    clearFallback();
    fallbackTimer = setTimeout(commit, FALLBACK_MS);
  }

  return {
    activeKey,
    indicatorIndex,
    moving,
    show,
    go,
  };
});
