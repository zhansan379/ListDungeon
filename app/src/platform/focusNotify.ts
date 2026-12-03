// #ifdef APP-PLUS
import {
  cancel as nativeCancel,
  schedule as nativeSchedule,
  showTimer as nativeShowTimer,
} from '@/uni_modules/listdungeon-notify';
// #endif

import { shortenTitle } from '@/domain/focus';
import { t } from '@/i18n';

interface ScheduledNotification {
  at: number;
  cancel: () => void;
}

const scheduled = new Map<string, ScheduledNotification>();

/** 同一时间只有一个进行中的专注/休息，常驻通知固定 id，方便就地更新 */
const LIVE_ID = 'focus-live';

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

function scheduleEnd(
  kind: 'rest' | 'break',
  timerId: string,
  at: number,
  title: string,
  body: string,
): void {
  const id = `focus-${kind}-${timerId}`;
  cancelScheduled(id);
  const delay = at - Date.now();
  if (delay <= 0) return;

  if (isAppRuntime()) {
    // #ifdef APP-PLUS
    try {
      nativeSchedule({
        id,
        title,
        body,
        timestamp: at,
        taskId: '',
        fail: () => undefined,
      });
      scheduled.set(id, { at, cancel: () => cancelNative(id) });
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
    scheduled.delete(id);
    try {
      new Notification(title, { body, tag: id });
    } catch {
      // 页面隐藏时浏览器可能拒绝
    }
  }, delay);
  scheduled.set(id, { at, cancel: () => clearTimeout(handle) });
}

function cancelScheduled(id: string): void {
  const entry = scheduled.get(id);
  if (!entry) return;
  entry.cancel();
  scheduled.delete(id);
}

/** 25 分钟到点的「可以休息了」提醒；不会撤掉常驻计时卡 */
export function scheduleRestReminder(
  timerId: string,
  at: number,
  taskTitle: string,
): void {
  scheduleEnd(
    'rest',
    timerId,
    at,
    t('focus.notify.canRest'),
    t('focus.notify.restBody', {
      title: shortenTitle(taskTitle, 14),
    }),
  );
}

export function cancelRestReminder(timerId: string): void {
  cancelScheduled(`focus-rest-${timerId}`);
}

/** 休息结束提醒；到点后由原生 receiver 顺手撤掉「休息中」常驻卡 */
export function scheduleBreakEnd(
  timerId: string,
  at: number,
  taskTitle: string,
): void {
  scheduleEnd(
    'break',
    timerId,
    at,
    t('focus.notify.restEnded'),
    t('focus.notify.restEndedBody', {
      title: shortenTitle(taskTitle, 14),
    }),
  );
}

export function cancelBreakEnd(timerId: string): void {
  cancelScheduled(`focus-break-${timerId}`);
}
