// #ifdef APP-PLUS
import {
  cancel as nativeCancel,
  schedule as nativeSchedule,
  showTimer as nativeShowTimer,
} from '@/uni_modules/listdungeon-notify';
// #endif

interface ScheduledFocusNotification {
  at: number;
  cancel: () => void;
}

const scheduled = new Map<string, ScheduledFocusNotification>();

/** 同一时间只有一个进行中的专注，常驻通知固定 id，方便开始/暂停/结束就地更新 */
const LIVE_ID = 'focus-live';

function notificationId(timerId: string): string {
  return `focus-${timerId}`;
}

function isAppRuntime(): boolean {
  return Boolean((globalThis as { plus?: unknown }).plus);
}

function cancelNative(id: string): void {
  // #ifdef APP-PLUS
  try {
    nativeCancel({ id });
  } catch {
    // 标准基座没有打包插件时忽略：计时本身仍然可用
  }
  // #endif
}

interface FocusLiveOptions {
  title: string;
  body: string;
  mode: 'countdown' | 'stopwatch';
  /** countdown 传结束时间，stopwatch 传起算时间 */
  timestamp: number;
  taskId: string | null;
}

/** 常驻计时通知：时间由 Android 系统 chronometer 刷新，不依赖 JS 每秒改通知 */
export function showFocusLive(options: FocusLiveOptions): void {
  if (!isAppRuntime()) return;
  // #ifdef APP-PLUS
  try {
    nativeShowTimer({
      id: LIVE_ID,
      title: options.title.slice(0, 60),
      body: options.body.slice(0, 60),
      mode: options.mode,
      timestamp: options.timestamp,
      taskId: options.taskId ?? '',
      fail: () => undefined,
    });
  } catch {
    // 插件缺失/权限被拒时静默降级
  }
  // #endif
}

/** 暂停态没有系统计时器，改成静态常驻通知 */
export function showFocusPaused(options: {
  title: string;
  body: string;
  taskId: string | null;
}): void {
  if (!isAppRuntime()) return;
  // #ifdef APP-PLUS
  try {
    nativeShowTimer({
      id: LIVE_ID,
      title: options.title.slice(0, 60),
      body: options.body.slice(0, 60),
      mode: 'paused',
      timestamp: 0,
      taskId: options.taskId ?? '',
      fail: () => undefined,
    });
  } catch {
    // 忽略
  }
  // #endif
}

export function cancelFocusLive(): void {
  cancelNative(LIVE_ID);
}

/**
 * 倒计时结束通知：只在用户离开计时页/切后台时帮忙提醒。
 * 与任务提醒共用原生插件，但使用独立 id，不会互相取消。
 */
export function scheduleFocusEnd(
  timerId: string,
  at: number,
  title: string,
): void {
  cancelFocusEnd(timerId);
  const id = notificationId(timerId);
  const delay = at - Date.now();
  if (delay <= 0) return;

  if (isAppRuntime()) {
    // #ifdef APP-PLUS
    try {
      nativeSchedule({
        id,
        title: '专注完成',
        body: `《${title.slice(0, 40)}》这一轮结束了`,
        timestamp: at,
        taskId: '',
        fail: () => undefined,
      });
      scheduled.set(timerId, { at, cancel: () => cancelNative(id) });
    } catch {
      // 插件缺失时静默降级
    }
    // #endif
    return;
  }

  if (
    typeof Notification === 'undefined' ||
    Notification.permission !== 'granted'
  ) {
    return;
  }
  if (delay > 2_147_483_647) return;

  const handle = setTimeout(() => {
    scheduled.delete(timerId);
    try {
      new Notification('专注完成', {
        body: `《${title.slice(0, 40)}》这一轮结束了`,
        tag: id,
      });
    } catch {
      // 页面隐藏时浏览器可能拒绝
    }
  }, delay);
  scheduled.set(timerId, {
    at,
    cancel: () => clearTimeout(handle),
  });
}

export function cancelFocusEnd(timerId: string): void {
  const entry = scheduled.get(timerId);
  if (!entry) return;
  entry.cancel();
  scheduled.delete(timerId);
}
