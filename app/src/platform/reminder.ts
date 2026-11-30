import type { AppDatabase } from '@/data/sqlite/appDatabase';
import type { RawSql } from '@/data/driver';

// #ifdef APP-PLUS
import {
  cancel as nativeCancel,
  requestPermission as nativeRequestPermission,
  schedule as nativeSchedule,
} from '@/uni_modules/listdungeon-notify';
// #endif

interface NativeNotifyBridge {
  schedule: (options: {
    id: string;
    title: string;
    body: string;
    timestamp: number;
    taskId: string;
    success?: () => void;
    fail?: (message: string) => void;
  }) => void;
  cancel: (options: {
    id: string;
    success?: () => void;
    fail?: (message: string) => void;
  }) => void;
  requestPermission: () => void;
}

let nativeNotify: NativeNotifyBridge | null = null;
// #ifdef APP-PLUS
nativeNotify = {
  schedule: nativeSchedule,
  cancel: nativeCancel,
  requestPermission: nativeRequestPermission,
};
// #endif

/**
 * 原生插件调用成功前不信任它：标准基座里没有原生实现，
 * 代理对象存在但调用会抛错，此时要降级到 uni.createPushMessage。
 */
let nativeUsable = nativeNotify !== null;

export interface ReminderTask {
  id: string;
  title: string;
  remindAt: number;
}

export interface ReminderSyncResult {
  scheduled: number;
  skipped: number;
  failed: number;
  supported: boolean;
}

const LEDGER_KEY = 'reminder_schedule_v1';
let syncPromise: Promise<ReminderSyncResult> | null = null;
let channelReady = false;

const h5Timers = new Map<
  string,
  {
    remindAt: number;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function plusPush():
  | { createMessage?: any; addEventListener?: any }
  | undefined {
  return (globalThis as { plus?: { push?: any } }).plus?.push;
}

function h5NotificationSupported(): boolean {
  return typeof Notification !== 'undefined';
}

export function reminderSupportText(): string {
  if (nativeUsable)
    return 'App 原生通知（AlarmManager / UNUserNotificationCenter）';
  if (plusPush()) return 'App 本地通知（uni.createPushMessage）';
  if (h5NotificationSupported()) return '浏览器通知（需页面保持打开）';
  return '当前环境不支持本地通知';
}

async function readLedger(db: AppDatabase): Promise<Record<string, number>> {
  return db.read(async (tx) => {
    const row = await tx.get<{ value: string }>(
      'SELECT value FROM meta WHERE key = ?',
      [LEDGER_KEY],
    );
    if (!row?.value) return {};
    try {
      const parsed = JSON.parse(row.value) as Record<string, number>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
}

async function writeLedger(
  db: AppDatabase,
  ledger: Record<string, number>,
): Promise<void> {
  await db.write(async (tx: RawSql) => {
    await tx.exec(
      `INSERT INTO meta(key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [LEDGER_KEY, JSON.stringify(ledger)],
    );
  });
}

async function listReminderTasks(
  db: AppDatabase,
  now: number,
  limit = 50,
): Promise<ReminderTask[]> {
  return db.read(async (tx) => {
    const rows = await tx.all<{
      id: string;
      title: string;
      remind_at: number;
    }>(
      `SELECT id, title, remind_at FROM task
       WHERE deleted_at IS NULL
         AND status = 'open'
         AND remind_at IS NOT NULL
         AND remind_at > ?
       ORDER BY remind_at ASC
       LIMIT ?`,
      [now, limit],
    );

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      remindAt: Number(row.remind_at),
    }));
  });
}

function requestAndroidNotificationPermission(): void {
  const plus = (globalThis as { plus?: any }).plus;
  if (!plus?.android) return;
  try {
    const Build = plus.android.importClass('android.os.Build');
    if (Number(Build?.VERSION?.SDK_INT ?? 0) < 33) return;
    plus.android.requestPermissions(
      ['android.permission.POST_NOTIFICATIONS'],
      () => undefined,
      () => undefined,
    );
  } catch {
    // 旧系统或权限 API 不可用时忽略
  }
}

export function initReminderChannel(): void {
  if (channelReady) return;
  if (nativeUsable) {
    try {
      nativeNotify?.requestPermission();
      channelReady = true;
      return;
    } catch {
      nativeUsable = false;
    }
  }
  if (!plusPush()) return;
  channelReady = true;
  requestAndroidNotificationPermission();
  try {
    const manager = (
      uni as unknown as { getChannelManager?: () => any }
    ).getChannelManager?.();
    manager?.setPushChannel?.({
      channelId: 'task_reminder',
      channelDesc: '任务提醒',
      importance: 4,
      enableVibration: true,
      enableLights: true,
    });
  } catch {
    // 渠道失败不阻塞提醒
  }
}

function scheduleAppReminder(
  task: ReminderTask,
  now: number,
): Promise<boolean> {
  if (nativeUsable) {
    return new Promise((resolve) => {
      try {
        nativeNotify?.schedule({
          id: task.id,
          title: '讨伐提醒',
          body: task.title.slice(0, 60),
          timestamp: task.remindAt,
          taskId: task.id,
          success: () => resolve(true),
          fail: () => {
            nativeUsable = false;
            resolve(false);
          },
        });
      } catch {
        nativeUsable = false;
        resolve(false);
      }
    });
  }

  const createMessage = plusPush()?.createMessage;
  if (!createMessage) return Promise.resolve(false);

  const delaySeconds = Math.max(1, Math.round((task.remindAt - now) / 1000));
  return new Promise((resolve) => {
    try {
      createMessage({
        title: '讨伐提醒',
        content: task.title.slice(0, 60),
        payload: { type: 'task_reminder', taskId: task.id },
        delay: delaySeconds,
        cover: false,
        sound: 'system',
        when: new Date(task.remindAt),
        channelId: 'task_reminder',
        success: () => resolve(true),
        fail: () => resolve(false),
      });
    } catch {
      resolve(false);
    }
  });
}

async function ensureH5Permission(): Promise<boolean> {
  if (!h5NotificationSupported()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

async function scheduleH5Reminder(
  task: ReminderTask,
  now: number,
): Promise<boolean> {
  // 不在页面加载时主动申请权限，只有用户点“测试提醒”才申请
  if (!h5NotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const delay = task.remindAt - now;
  if (delay <= 0 || delay > 2_147_483_647) return false;

  const existing = h5Timers.get(task.id);
  if (existing?.remindAt === task.remindAt) return true;
  if (existing) clearTimeout(existing.timer);

  const timer = setTimeout(() => {
    h5Timers.delete(task.id);
    try {
      const notification = new Notification('讨伐提醒', {
        body: task.title.slice(0, 60),
        tag: task.id,
      });
      notification.onclick = () => {
        (globalThis as { uni?: any }).uni?.navigateTo({
          url: `/pages/quest/editor?mode=edit&id=${task.id}`,
        });
      };
    } catch {
      // 浏览器可能在页面隐藏时拒绝
    }
  }, delay);

  h5Timers.set(task.id, { remindAt: task.remindAt, timer });
  return true;
}

async function runSync(
  db: AppDatabase,
  now: number,
): Promise<ReminderSyncResult> {
  const tasks = await listReminderTasks(db, now);
  const usingApp = nativeUsable || Boolean(plusPush());
  const supported = usingApp || h5NotificationSupported();
  if (!supported) {
    return { scheduled: 0, skipped: 0, failed: tasks.length, supported: false };
  }

  if (usingApp) initReminderChannel();

  const active = new Map(tasks.map((task) => [task.id, task.remindAt]));

  if (!usingApp) {
    for (const [id, entry] of h5Timers) {
      const next = active.get(id);
      if (next === undefined || next !== entry.remindAt) {
        clearTimeout(entry.timer);
        h5Timers.delete(id);
      }
    }
  }

  const ledger = usingApp ? await readLedger(db) : {};

  // 原生插件支持精确取消：改时间或删任务时，先撤掉旧通知
  if (usingApp) {
    for (const [id, remindAt] of Object.entries(ledger)) {
      const next = active.get(id);
      if (next === undefined || next !== remindAt) {
        if (nativeUsable) {
          try {
            nativeNotify?.cancel({ id });
          } catch {
            nativeUsable = false;
          }
        }
        delete ledger[id];
      }
    }
  }

  let scheduled = 0;
  let skipped = 0;
  let failed = 0;

  for (const task of tasks) {
    if (usingApp && ledger[task.id] === task.remindAt) {
      skipped += 1;
      continue;
    }

    const ok = usingApp
      ? await scheduleAppReminder(task, now)
      : await scheduleH5Reminder(task, now);

    if (ok) {
      scheduled += 1;
      if (usingApp) ledger[task.id] = task.remindAt;
    } else {
      failed += 1;
    }
  }

  if (usingApp) {
    try {
      await writeLedger(db, ledger);
    } catch {
      // 通知已创建，账本失败只影响下次去重
    }
  }

  return { scheduled, skipped, failed, supported: true };
}

/**
 * 把未来任务的提醒排入系统通知。
 * App 优先使用原生插件（AlarmManager / UNUserNotificationCenter），可按任务精确取消；
 * 原生插件不可用时回退到 uni.createPushMessage 的 delay（无法取消已排入的旧通知）。
 * H5 使用页面内定时器 + Notification，页面关闭即失效。
 */
export function syncReminders(
  db: AppDatabase,
  now = Date.now(),
): Promise<ReminderSyncResult> {
  if (syncPromise) return syncPromise;
  syncPromise = runSync(db, now).finally(() => {
    syncPromise = null;
  });
  return syncPromise;
}

export async function scheduleTestReminder(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (nativeUsable) {
    initReminderChannel();
    const ok = await new Promise<boolean>((resolve) => {
      try {
        nativeNotify?.schedule({
          id: 'test-reminder',
          title: 'ListDungeon',
          body: '本地提醒测试成功',
          timestamp: Date.now() + 3000,
          taskId: '',
          success: () => resolve(true),
          fail: () => {
            nativeUsable = false;
            resolve(false);
          },
        });
      } catch {
        nativeUsable = false;
        resolve(false);
      }
    });
    return {
      ok,
      message: ok
        ? '已安排 3 秒后提醒（若未收到请检查通知权限）'
        : '创建提醒失败，请检查通知权限',
    };
  }

  if (plusPush()) {
    initReminderChannel();
    const ok = await new Promise<boolean>((resolve) => {
      try {
        plusPush()?.createMessage?.({
          title: 'ListDungeon',
          content: '本地提醒测试成功',
          payload: { type: 'test' },
          delay: 3,
          sound: 'system',
          channelId: 'task_reminder',
          success: () => resolve(true),
          fail: () => resolve(false),
        });
      } catch {
        resolve(false);
      }
    });
    return {
      ok,
      message: ok ? '已安排 3 秒后提醒' : '创建提醒失败，请检查通知权限',
    };
  }

  if (h5NotificationSupported()) {
    const granted = await ensureH5Permission();
    if (!granted) {
      return { ok: false, message: '浏览器通知权限未开启' };
    }
    setTimeout(() => {
      try {
        new Notification('ListDungeon', { body: '本地提醒测试成功' });
      } catch {
        // 忽略
      }
    }, 3000);
    return { ok: true, message: '已安排 3 秒后提醒（页面需保持打开）' };
  }

  return { ok: false, message: '当前环境不支持本地通知' };
}

export function handleReminderClick(payload: unknown): void {
  let data: any = payload;
  if (typeof payload === 'string') {
    try {
      data = JSON.parse(payload);
    } catch {
      data = null;
    }
  }
  const taskId = data?.taskId;
  if (typeof taskId !== 'string' || !taskId) return;
  uni.navigateTo({
    url: `/pages/quest/editor?mode=edit&id=${taskId}`,
    fail: () => uni.switchTab({ url: '/pages/quest/index' }),
  });
}
