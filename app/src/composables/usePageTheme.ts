import { onShow } from '@dcloudio/uni-app';
import { useThemeStore } from '@/stores/theme';

/**
 * 页面接入配色：
 * 1. 根节点绑定 :class="theme.themeClass"；
 * 2. setup 里调用 usePageTheme()。
 * 每次显示时同步原生 tabBar / 页面底色，保证切换后所有页面一致。
 */
export function usePageTheme() {
  const theme = useThemeStore();
  onShow(() => {
    theme.syncChrome();
  });
  return theme;
}
