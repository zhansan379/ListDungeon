import { TAB_ITEMS } from '@/stores/tabNav';

/**
 * App-vue 的页面预热。
 *
 * `uni.preloadPage` 在 App 端只支持 nvue（运行时直接走 createNVuePage），
 * 项目的 tab 页都是 vue，没法直接用。
 * 这里换一种做法：启动图还盖着的时候，依次 switchTab 一遍其它 tab，
 * 让它们的 WebView 和首帧提前建好；用户真正点击时就是直接显示已有页面。
 *
 * 代价是冷启动多约 1 秒。所有分支都有超时兜底，避免卡在启动图。
 */

/** 启动图最多再等这么久；超时就先关掉，宁可没预热也不能卡死。 */
const SPLASH_MAX_MS = 6000;
/** 等首页真正挂到路由栈上，最多等这么久。 */
const READY_WAIT_MS = 1500;
/** 切到目标 tab 后停留多久，给页面首帧留出渲染时间。 */
const STEP_MS = 240;
/** 确认首页已经挂载后，再等一会，避免和启动路由抢时序。 */
const SETTLE_MS = 300;
/** 单次 switchTab 的保险超时。 */
const SWITCH_TIMEOUT_MS = 700;

let splashTimer: ReturnType<typeof setTimeout> | undefined;
let warming = false;

interface PlusLike {
  navigator?: { closeSplashscreen?: () => void };
}

function plusApi(): PlusLike | undefined {
  return (globalThis as { plus?: PlusLike }).plus;
}

/**
 * 启动图改为手动关闭后，先挂一个兜底定时器，任何异常都能关掉它。
 * 注意：这里的兜底不判断 plus —— 启动图必须由 closeSplash() 手动收，
 * manifest 里 splashscreen.autoclose 必须是 false（true 时启动图会自己关，
 * 预热就会当着用户面切换页面）。
 */
export function holdSplash(): void {
  if (splashTimer) clearTimeout(splashTimer);
  splashTimer = setTimeout(closeSplash, SPLASH_MAX_MS);
}

export function closeSplash(): void {
  if (splashTimer) {
    clearTimeout(splashTimer);
    splashTimer = undefined;
  }
  try {
    plusApi()?.navigator?.closeSplashscreen?.();
  } catch {
    // 非 App 环境或启动图已经关闭时忽略
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 当前栈顶如果是 tab 页，返回它的 url；子页/尚未挂载时返回 null。 */
function currentTabUrl(): string | null {
  try {
    const pages = getCurrentPages();
    const route = pages[pages.length - 1]?.route;
    if (!route) return null;
    const url = `/${route}`;
    return TAB_ITEMS.some((tab) => tab.url === url) ? url : null;
  } catch {
    return null;
  }
}

function switchTo(url: string): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(finish, SWITCH_TIMEOUT_MS);
    try {
      uni.switchTab({
        url,
        complete: () => {
          clearTimeout(timer);
          finish();
        },
        fail: finish,
      });
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

async function waitForTabUrl(deadline: number): Promise<string | null> {
  for (;;) {
    const url = currentTabUrl();
    if (url) return url;
    if (Date.now() >= deadline) return null;
    await sleep(120);
  }
}

async function warmTabs(activeUrl: string): Promise<void> {
  for (const tab of TAB_ITEMS) {
    if (tab.url === activeUrl) continue;
    await switchTo(tab.url);
    await sleep(STEP_MS);
  }
  await switchTo(activeUrl);
}

/**
 * 依次创建其它 tab 页。
 * - 入口是通知/深链落到子页时直接跳过，避免把当前子页关掉。
 * - 只执行一次；结束后无论成败都关闭启动图。
 */
export function preloadTabPages(): void {
  if (warming) return;

  // 非 App 环境没有启动图，也没有 WebView 池，直接结束。
  if (!plusApi()) {
    closeSplash();
    return;
  }

  warming = true;
  void (async () => {
    try {
      const activeUrl = await waitForTabUrl(Date.now() + READY_WAIT_MS);
      if (activeUrl) {
        await sleep(SETTLE_MS);
        await warmTabs(activeUrl);
      }
    } catch {
      // 预热失败不影响启动
    } finally {
      warming = false;
      closeSplash();
    }
  })();
}
