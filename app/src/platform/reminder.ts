import type { AppDatabase } from '@/data/sqlite/appDatabase';
import type { RawSql } from '@/data/driver';
import { t } from '@/i18n';
import { reminderLedgerAction } from './reminderLedger';
import { currentUiText } from './uiPrefs';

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
 * 代理对象存在但调用会抛错，探测失败后不再排程并提示重做基座。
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

function isAppRuntime(): boolean {
  return Boolean((globalThis as { plus?: unknown }).plus);
}

function h5NotificationSupported(): boolean {
  return typeof Notification !== 'undefined';
}

export function reminderSupportText(): string {
  if (nativeUsable) return t('platform.reminderNative');
  if (h5NotificationSupported()) return t('platform.reminderBrowser');
  if (isAppRuntime()) return t('platform.reminderUnavailable');
  return t('platform.reminderUnsupported');
}

/**
 * 探测基座里是否真的编进了原生插件。
 * 插件缺失时 UTS 代理调用会直接抛错，用一次无害的 cancel 来验证。
 */
export function probeNativeReminder(): boolean {
  if (!nativeUsable) return false;
  try {
    nativeNotify?.cancel({
      id: `probe-${Date.now()}`,
      fail: () => {
        nativeUsable = false;
      },
    });
  } catch {
    nativeUsable = false;
  }
  return nativeUsable;
}

export interface AndroidNotifyState {
  notifications: boolean | null;
  exact: boolean | null;
}

/** 读取 Android 通知权限与精确闹钟权限，仅用于诊断展示。 */
export function androidNotifyState(): AndroidNotifyState {
  const plus = (globalThis as { plus?: any }).plus;
  const state: AndroidNotifyState = { notifications: null, exact: null };
  if (!plus?.android) return state;

  try {
    const main = plus.android.runtimeMainActivity();
    const Context = plus.android.importClass('android.content.Context');
    const manager = main.getSystemService(Context.NOTIFICATION_SERVICE);
    plus.android.importClass(manager);
    const enabled = manager.areNotificationsEnabled();
    // plus.android 取不到方法时会给 undefined，别把它当成「已关闭」
    state.notifications = typeof enabled === 'boolean' ? enabled : null;
  } catch {
    state.notifications = null;
  }

  try {
    const Build = plus.android.importClass('android.os.Build');
    if (Number(Build?.VERSION?.SDK_INT ?? 0) >= 31) {
      const main = plus.android.runtimeMainActivity();
      const Context = plus.android.importClass('android.content.Context');
      const alarms = main.getSystemService(Context.ALARM_SERVICE);
      plus.android.importClass(alarms);
      const allowed = alarms.canScheduleExactAlarms();
      state.exact = typeof allowed === 'boolean' ? allowed : null;
    }
  } catch {
    state.exact = null;
  }

  return state;
}

/** 打开系统「通知」设置页；失败时退到应用详情页。 */
export function openNotificationSettings(): boolean {
  const plus = (globalThis as { plus?: any }).plus;
  if (!plus?.android) return false;
  try {
    const main = plus.android.runtimeMainActivity();
    const Intent = plus.android.importClass('android.content.Intent');
    const Settings = plus.android.importClass('android.provider.Settings');
    const intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
    intent.putExtra(
      'android.provider.extra.APP_PACKAGE',
      main.getPackageName(),
    );
    main.startActivity(intent);
    return true;
  } catch {
    return openAppDetailsSettings();
  }
}

/** 打开系统「闹钟和提醒」特殊权限页（Android 12+）。 */
export function openExactAlarmSettings(): boolean {
  const plus = (globalThis as { plus?: any }).plus;
  if (!plus?.android) return false;
  try {
    const main = plus.android.runtimeMainActivity();
    const Intent = plus.android.importClass('android.content.Intent');
    const Settings = plus.android.importClass('android.provider.Settings');
    const Uri = plus.android.importClass('android.net.Uri');
    const action = Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM;
    if (!action) return openNotificationSettings();
    const intent = new Intent(action);
    intent.setData(Uri.parse(`package:${main.getPackageName()}`));
    main.startActivity(intent);
    return true;
  } catch {
    return openNotificationSettings();
  }
}

function openAppDetailsSettings(): boolean {
  const plus = (globalThis as { plus?: any }).plus;
  if (!plus?.android) return false;
  try {
    const main = plus.android.runtimeMainActivity();
    const Intent = plus.android.importClass('android.content.Intent');
    const Settings = plus.android.importClass('android.provider.Settings');
    const Uri = plus.android.importClass('android.net.Uri');
    const intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
    intent.setData(Uri.parse(`package:${main.getPackageName()}`));
    main.startActivity(intent);
    return true;
  } catch {
    return false;
  }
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

export function initReminderChannel(): void {
  if (channelReady) return;
  if (!isAppRuntime()) return;
  channelReady = true;
  if (!nativeUsable) return;
  try {
    nativeNotify?.requestPermission();
  } catch {
    nativeUsable = false;
  }
}

function scheduleAppReminder(task: ReminderTask): Promise<boolean> {
  if (!nativeUsable) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      nativeNotify?.schedule({
        id: task.id,
        title: currentUiText().reminderTitle,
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
      const notification = new Notification(currentUiText().reminderTitle, {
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
  const usingApp = nativeUsable;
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

  // 原生插件支持精确取消：只撤销「还没到点、但任务已删除/改期」的提醒。
  // 已到点触发过的提醒不能再 cancel：原生 cancel 会连通知栏里的通知一起撤掉，
  // 表现为通知闪一下就消失，铃声也被截断。
  if (usingApp) {
    for (const [id, remindAt] of Object.entries(ledger)) {
      const action = reminderLedgerAction(remindAt, active.get(id), now);
      if (action === 'keep') continue;
      if (action === 'cancel' && nativeUsable) {
        try {
          nativeNotify?.cancel({ id });
        } catch {
          nativeUsable = false;
        }
      }
      delete ledger[id];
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
      ? await scheduleAppReminder(task)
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
 * App 使用原生插件（AlarmManager / UNUserNotificationCenter），可按任务精确取消；
 * 原生插件没编进基座时不做任何调度，并在「设置 → 测试提醒」给出明确提示。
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

export interface TestReminderResult {
  ok: boolean;
  message: string;
  /** 需要用户去系统里打开通知权限 */
  needsPermission?: boolean;
  /** 需要用户去系统里打开「闹钟和提醒」权限 */
  needsExactAlarm?: boolean;
}

export async function scheduleTestReminder(): Promise<TestReminderResult> {
  if (nativeUsable) {
    if (!probeNativeReminder()) {
      return {
        ok: false,
        message: t('platform.reminderNotBuilt'),
      };
    }

    // 先申请权限，再读系统状态（首次点击时权限弹窗还没结束）
    initReminderChannel();
    const state = androidNotifyState();

    const ok = await new Promise<boolean>((resolve) => {
      try {
        nativeNotify?.schedule({
          id: 'test-reminder',
          title: 'ListDungeon',
          body: t('platform.reminderTestOk'),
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

    if (!ok) {
      return {
        ok: false,
        message: t('platform.reminderCreateFailed'),
      };
    }

    if (state.notifications === false) {
      return {
        ok: true,
        needsPermission: true,
        message: t('platform.reminderNoPermission'),
      };
    }

    if (state.exact === false) {
      return {
        ok: true,
        needsExactAlarm: true,
        message: t('platform.reminderExactDelayed'),
      };
    }

    return {
      ok: true,
      message: t('platform.reminderScheduled'),
    };
  }

  if (isAppRuntime()) {
    return {
      ok: false,
      message: t('platform.reminderMissingPlugin'),
    };
  }

  if (h5NotificationSupported()) {
    const granted = await ensureH5Permission();
    if (!granted) {
      return { ok: false, message: t('platform.reminderBrowserDenied') };
    }
    setTimeout(() => {
      try {
        new Notification('ListDungeon', { body: t('platform.reminderTestOk') });
      } catch {
        // 忽略
      }
    }, 3000);
    return { ok: true, message: t('platform.reminderBrowserScheduled') };
  }

  return { ok: false, message: t('platform.reminderUnsupported') };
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
