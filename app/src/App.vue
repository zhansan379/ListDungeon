<script setup lang="ts">
import { onHide, onLaunch, onShow } from '@dcloudio/uni-app';
import { getDeviceTimeZone } from '@/domain/time';
import { getDatabase } from '@/platform/db';
import {
  handleReminderClick,
  initReminderChannel,
  probeNativeReminder,
  syncReminders,
} from '@/platform/reminder';
import { useThemeStore } from '@/stores/theme';
import { useFocusStore } from '@/stores/focus';
import { resetSceneryForLaunch } from '@/platform/scenery';
import { closeSplash, holdSplash, preloadTabPages } from '@/platform/warmPages';

/**
 * App 端 app-service 没有 requestAnimationFrame，
 * 但 @vueuse/core 的 useTransition（底部导航指示器）依赖它。
 * 不补这个 polyfill，每次切换 tab 都会抛 ReferenceError。
 */
if (typeof globalThis.requestAnimationFrame !== 'function') {
  const raf = globalThis as unknown as {
    requestAnimationFrame?: (callback: (time: number) => void) => number;
    cancelAnimationFrame?: (handle: number) => void;
  };
  raf.requestAnimationFrame = (callback) =>
    setTimeout(() => callback(Date.now()), 16) as unknown as number;
  raf.cancelAnimationFrame = (handle) => clearTimeout(handle);
}

const themeStore = useThemeStore();
themeStore.syncChrome();
const focusStore = useFocusStore();

/** 冷启动/回到前台时恢复专注计时；倒计时在后台走完会在这里补记 */
function syncFocusTimer(): void {
  void focusStore.init().then(() => focusStore.syncNow());
}

function currentPlus():
  | { sqlite?: unknown; push?: any; android?: any }
  | undefined {
  return (
    globalThis as { plus?: { sqlite?: unknown; push?: any; android?: any } }
  ).plus;
}

function startReminderSync(): void {
  void getDatabase()
    .then((db) => syncReminders(db))
    .catch((error) => {
      console.warn('[ListDungeon] 本地提醒排程失败', error);
    });
}

/**
 * 原生通知点击后，Android 会把 taskId 放进启动 intent。
 * 读出后立刻清理，避免每次前后台切换重复跳转。
 * 注意：项目已不再使用 plus.push，避免基座没打包 Push 模块时弹警告。
 */
function readReminderTaskId(): string | null {
  const plus = currentPlus();
  if (!plus?.android) return null;
  try {
    const activity = plus.android.runtimeMainActivity();
    const intent = activity?.getIntent?.();
    // 专注计时通知也会带 taskId，优先按专注处理，避免跳错页面
    if (intent?.getStringExtra?.('focusTimer') === '1') return null;
    const taskId = intent?.getStringExtra?.('taskId');
    return typeof taskId === 'string' && taskId ? taskId : null;
  } catch {
    return null;
  }
}

function readFocusTimerIntent(): boolean {
  const plus = currentPlus();
  if (!plus?.android) return false;
  try {
    const activity = plus.android.runtimeMainActivity();
    const intent = activity?.getIntent?.();
    return intent?.getStringExtra?.('focusTimer') === '1';
  } catch {
    return false;
  }
}

function consumeNativeReminderIntent(): void {
  const plus = currentPlus();
  if (!plus?.android) return;
  try {
    const activity = plus.android.runtimeMainActivity();
    const intent = activity?.getIntent?.();
    if (intent?.getStringExtra?.('focusTimer') === '1') {
      intent.removeExtra?.('focusTimer');
      const pages = getCurrentPages();
      const current = pages[pages.length - 1]?.route ?? '';
      if (current === 'pages/quest/focus') return;
      uni.navigateTo({
        url: '/pages/quest/focus',
        fail: () => uni.switchTab({ url: '/pages/quest/index' }),
      });
      return;
    }
    const taskId = intent?.getStringExtra?.('taskId');
    if (typeof taskId !== 'string' || !taskId) return;
    intent.removeExtra?.('taskId');
    handleReminderClick({ taskId });
  } catch {
    // 原生 intent 不可用时忽略
  }
}

function appReady(): void {
  holdSplash();
  probeNativeReminder();
  initReminderChannel();
  startReminderSync();
  syncFocusTimer();

  // 通知点进来时先跳任务，不做 tab 预热，避免把子页关掉。
  // 600ms 晚于 onShow 里的消费，避免同一次 intent 被处理两次。
  if (readFocusTimerIntent() || readReminderTaskId()) {
    setTimeout(() => {
      consumeNativeReminderIntent();
      // 等 navigateTo 把编辑页推上来再收启动图，避免闪一下首页。
      setTimeout(closeSplash, 200);
    }, 600);
    return;
  }

  preloadTabPages();
}

/** 隐藏原生 tabBar，底部改用 components/TabBar.vue 的悬浮胶囊。 */
function hideNativeTabBar(): void {
  try {
    uni.hideTabBar({ animation: false, fail: () => undefined });
  } catch {
    // 非 tab 页或平台不支持时忽略
  }
}

onLaunch(() => {
  // 启动图必须在 onLaunch 就挂上兜底：预热没跑完也要能自己收起
  holdSplash();
  hideNativeTabBar();
  resetSceneryForLaunch();
  const plus = currentPlus();
  console.log('[ListDungeon] launch', {
    plus: Boolean(plus),
    sqlite: Boolean(plus?.sqlite),
    intl: typeof Intl,
    tz: getDeviceTimeZone(),
  });

  // App 端不依赖 Push 模块：原生提醒插件可用即可
  if (plus) {
    appReady();
    return;
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('plusready', () => appReady(), { once: true });
  }

  // H5：浏览器通知只在页面打开时生效
  if (typeof Notification !== 'undefined') {
    startReminderSync();
  }
});

onShow(() => {
  hideNativeTabBar();
  syncFocusTimer();
  if (currentPlus()) {
    startReminderSync();
    setTimeout(consumeNativeReminderIntent, 300);
    return;
  }
  if (typeof Notification !== 'undefined') {
    startReminderSync();
  }
});

onHide(() => {
  // 记录最后一次还活着的时间：进程被杀后下次启动按它收尾
  focusStore.flushSeen();
});
</script>

<style>
@import './styles/theme.css';
@import './styles/shared.css';
@import './styles/pixel-icons.css';

/* #ifdef H5 */
/* H5 的隐藏由 hideTabBar 负责，这里兜底避免首帧闪现 */
uni-tabbar {
  display: none !important;
}
/* #endif */

/* 路由切换期间页面容器也铺主题底色，避免透出白底 */
html,
body,
uni-app,
uni-page,
uni-page-wrapper,
uni-page-body {
  background-color: var(--ld-bg);
}

/* 像素字体：Fusion Pixel 12px（OFL），子集包含项目文案 + GB2312 一级常用字。
   像素字形不合成粗体/斜体，避免浏览器加粗后糊成灰边。 */
@font-face {
  font-family: 'Fusion Pixel';
  src: url('./assets/fonts/FusionPixel-12px-subset.woff2') format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}

/* 晴空沿用之前的 Inter + Noto Sans SC */
@font-face {
  font-family: 'Inter';
  src: url('./assets/fonts/Inter-subset.woff2') format('woff2');
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}

@font-face {
  font-family: 'Noto Sans SC';
  src: url('./assets/fonts/NotoSansSC-subset.woff2') format('woff2');
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}

page {
  background-color: var(--ld-bg);
  color: var(--ld-ink);
  font-family:
    'Fusion Pixel', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC',
    sans-serif;
  font-synthesis: none;
  -webkit-font-smoothing: none;
  text-rendering: geometricPrecision;
  /* clip 不会把 page 变成滚动容器：App 端页面才能真正滚动，
     onPageScroll 才会触发（hidden 会让 body/uni-page-body 变成滚动容器）。 */
  overflow-x: hidden;
  overflow-x: clip;
}

html,
body {
  overflow-x: hidden;
  overflow-x: clip;
}

view,
text {
  box-sizing: border-box;
  word-break: break-word;
  overflow-wrap: anywhere;
}

input,
textarea,
button {
  box-sizing: border-box;
  font-family: inherit;
}

.ld-page {
  min-height: 100vh;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 52px 16px 28px;
  background-color: var(--ld-bg);
}

.ld-eyebrow {
  font-size: var(--ld-fs-note);
  letter-spacing: 2px;
  color: var(--ld-muted);
}

.ld-title {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-page-title);
  font-weight: 700;
  color: var(--ld-ink);
}

.ld-sub {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.6;
  color: var(--ld-text-soft);
}

.ld-panel {
  margin-top: 18px;
  padding: 16px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.ld-panel-title {
  display: block;
  margin-bottom: 10px;
  font-size: var(--ld-fs-section);
  font-weight: 700;
  color: var(--ld-ink);
}

.ld-row {
  padding: 9px 0;
  border-top: 1px dashed var(--ld-line);
}

.ld-row:first-of-type {
  border-top: none;
}

.ld-row-text {
  font-size: var(--ld-fs-body-sm);
  line-height: 1.55;
  color: var(--ld-text);
}

.ld-footer {
  margin-top: 24px;
  text-align: center;
  font-size: var(--ld-fs-note);
  letter-spacing: 1px;
  color: var(--ld-muted);
}
</style>
