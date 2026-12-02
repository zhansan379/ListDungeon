import { computed, ref } from 'vue';
import { defineStore } from 'pinia';

export type ThemeId = 'paper' | 'adaptly';

export interface ThemeOption {
  id: ThemeId;
  name: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'paper',
    name: '像素风',
  },
  {
    id: 'adaptly',
    name: '现代风',
  },
];

const STORAGE_KEY = 'listdungeon.theme';

const PAGE_BACKGROUND: Record<ThemeId, string> = {
  paper: '#F5F0E6',
  adaptly: '#F5F8F7',
};

const TAB_BAR: Record<
  ThemeId,
  {
    color: string;
    selectedColor: string;
    backgroundColor: string;
    borderStyle: 'black' | 'white';
  }
> = {
  paper: {
    color: '#8A8175',
    selectedColor: '#5F7355',
    backgroundColor: '#F5F0E6',
    borderStyle: 'black',
  },
  adaptly: {
    color: '#7E82AB',
    selectedColor: '#4357F8',
    backgroundColor: '#FFFFFF',
    borderStyle: 'black',
  },
};

function isThemeId(value: unknown): value is ThemeId {
  return value === 'paper' || value === 'adaptly';
}

function readStoredTheme(): ThemeId {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY);
    return isThemeId(raw) ? raw : 'paper';
  } catch {
    return 'paper';
  }
}

export const useThemeStore = defineStore('theme', () => {
  const theme = ref<ThemeId>(readStoredTheme());
  const themeClass = computed(() => `theme-${theme.value}`);

  /** 主题类只挂在 body 上：body 全局唯一，避免页面栈里残留旧类。 */
  function applyDocumentTheme(): void {
    if (typeof document === 'undefined' || !document.body) return;
    const body = document.body;
    body.classList.remove('theme-paper', 'theme-adaptly');
    body.classList.add(`theme-${theme.value}`);
    // html 不在 body 的变量作用域内，单独同步底色，避免 H5 首帧/回弹露白。
    const root = document.documentElement;
    if (root) {
      root.style.backgroundColor = PAGE_BACKGROUND[theme.value];
    }
  }

  /** 同步原生 tabBar 与页面底色；非 tab 页调用失败时静默忽略。 */
  function syncChrome(): void {
    applyDocumentTheme();
    const bar = TAB_BAR[theme.value];
    try {
      uni.setTabBarStyle?.({
        ...bar,
        fail: () => undefined,
      });
    } catch {
      // 当前页面没有 tabBar
    }
    try {
      uni.setBackgroundColor?.({
        backgroundColor: PAGE_BACKGROUND[theme.value],
        backgroundColorTop: PAGE_BACKGROUND[theme.value],
        backgroundColorBottom: PAGE_BACKGROUND[theme.value],
        fail: () => undefined,
      });
    } catch {
      // 平台不支持时由 .ld-page 自身背景兜底
    }
    const plus = (globalThis as { plus?: any }).plus;
    try {
      // 两套主题都是浅色底，状态栏统一用深色文字
      plus?.navigator?.setStatusBarStyle('dark');
    } catch {
      // 非 App 环境或 navigator 不可用
    }
  }

  function setTheme(next: ThemeId): void {
    if (!isThemeId(next) || next === theme.value) return;
    theme.value = next;
    try {
      uni.setStorageSync(STORAGE_KEY, next);
    } catch {
      // 存储失败不影响本次会话
    }
    syncChrome();
  }

  return {
    theme,
    themeClass,
    setTheme,
    syncChrome,
  };
});
