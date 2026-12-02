import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  activeElapsedMs,
  activeRemainingMs,
  closeTimer,
  countdownEndAt,
  formatClock,
  type ActiveFocusTimer,
  type FocusMode,
} from '@/domain/focus';
import { ulid } from '@/domain/ids';
import {
  recordFocusSession,
  type FocusRecordResult,
} from '@/data/commands/focusCommands';
import {
  readActiveFocus,
  writeActiveFocus,
} from '@/data/services/focusService';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { getDatabase } from '@/platform/db';
import { makeCommandContext } from '@/platform/appContext';
import {
  cancelFocusEnd,
  cancelFocusLive,
  scheduleFocusEnd,
  showFocusLive,
  showFocusPaused,
} from '@/platform/focusNotify';
import { focusSceneFor } from '@/platform/focusScene';

const TICK_MS = 500;

export interface StartFocusInput {
  taskId: string | null;
  taskTitle: string;
  tags: string[];
  mode: FocusMode;
  plannedMs: number;
}

export interface FocusFinishInfo {
  taskId: string | null;
  taskTitle: string;
  tags: string[];
  mode: FocusMode;
  plannedMs: number;
  durationMs: number;
  xp: number;
  recorded: boolean;
  /** 本轮背景图路径，结束页沿用同一张 */
  scene: string;
}

export const useFocusStore = defineStore('focus', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const active = ref<ActiveFocusTimer | null>(null);
  const now = ref(Date.now());
  const ready = ref(false);
  const lastResult = ref<FocusFinishInfo | null>(null);
  const lastRaw = shallowRef<FocusRecordResult | null>(null);

  let ticker: ReturnType<typeof setInterval> | null = null;
  let initPromise: Promise<void> | null = null;
  let finishing = false;
  /** 把 active 的持久化串成队列，避免暂停后立刻结束时旧状态后写覆盖 */
  let persistQueue: Promise<void> = Promise.resolve();

  const running = computed(
    () => active.value !== null && active.value.segmentStart !== null,
  );
  const elapsedMs = computed(() =>
    active.value ? activeElapsedMs(active.value, now.value) : 0,
  );
  const remainingMs = computed(() =>
    active.value ? activeRemainingMs(active.value, now.value) : 0,
  );

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) db.value = await getDatabase();
    return db.value;
  }

  function startTicker(): void {
    if (ticker !== null) return;
    ticker = setInterval(() => {
      now.value = Date.now();
      const timer = active.value;
      if (
        timer &&
        timer.mode === 'countdown' &&
        timer.segmentStart !== null &&
        activeRemainingMs(timer, now.value) <= 0
      ) {
        void finish(true);
      }
    }, TICK_MS);
  }

  function stopTicker(): void {
    if (ticker === null) return;
    clearInterval(ticker);
    ticker = null;
  }

  function persist(): Promise<void> {
    const snapshot = active.value
      ? {
          ...active.value,
          tags: [...active.value.tags],
          segments: active.value.segments.map((segment) => ({ ...segment })),
        }
      : null;
    persistQueue = persistQueue
      .then(async () => {
        const database = await ensureDb();
        await writeActiveFocus(database, snapshot);
      })
      .catch(() => undefined);
    return persistQueue;
  }

  function scheduleNotification(timer: ActiveFocusTimer): void {
    if (timer.mode !== 'countdown' || timer.segmentStart === null) return;
    const remaining = activeRemainingMs(timer, Date.now());
    if (remaining <= 0) return;
    scheduleFocusEnd(timer.id, Date.now() + remaining, timer.taskTitle);
  }

  /** 系统通知栏里的常驻计时；时间交给 Android chronometer，不在 JS 里每秒改 */
  function syncLiveNotification(
    timer: ActiveFocusTimer,
    at = Date.now(),
  ): void {
    const title = timer.taskTitle || '专注';
    if (timer.segmentStart === null) {
      showFocusPaused({
        title: `${title} 已暂停`,
        body: `已专注 ${formatClock(activeElapsedMs(timer, at))}`,
        taskId: timer.taskId,
      });
      return;
    }

    const timestamp =
      timer.mode === 'countdown'
        ? at + activeRemainingMs(timer, at)
        : at - activeElapsedMs(timer, at);
    const body =
      timer.mode === 'countdown'
        ? `倒计时 · ${Math.max(1, Math.round(timer.plannedMs / 60_000))} 分钟`
        : '正向计时';
    showFocusLive({
      title: `${title} 进行中`,
      body,
      mode: timer.mode,
      timestamp,
      taskId: timer.taskId,
    });
  }

  async function doInit(): Promise<void> {
    const database = await ensureDb();
    const restored = await readActiveFocus(database);
    if (restored) {
      active.value = restored;
      now.value = Date.now();
      if (restored.segmentStart !== null) startTicker();
      if (
        restored.mode === 'countdown' &&
        restored.segmentStart !== null &&
        activeRemainingMs(restored, now.value) <= 0
      ) {
        // App 被关闭/后台时倒计时已经走完：按自然结束点补记，不把离开时间算进去
        await finish(true);
      } else {
        syncLiveNotification(restored);
        scheduleNotification(restored);
      }
    } else {
      cancelFocusLive();
    }
    ready.value = true;
  }

  async function init(): Promise<void> {
    if (ready.value) return;
    if (!initPromise) {
      initPromise = doInit()
        .catch((error) => {
          console.warn('[ListDungeon] 恢复专注计时失败', error);
        })
        .finally(() => {
          initPromise = null;
        });
    }
    await initPromise;
  }

  async function start(input: StartFocusInput): Promise<boolean> {
    await init();
    if (active.value) return false;

    const startedAt = Date.now();
    const timer: ActiveFocusTimer = {
      id: ulid(startedAt),
      taskId: input.taskId,
      taskTitle: input.taskTitle,
      tags: [...input.tags],
      mode: input.mode,
      plannedMs: input.mode === 'countdown' ? input.plannedMs : 0,
      startedAt,
      segments: [],
      segmentStart: startedAt,
    };
    active.value = timer;
    lastResult.value = null;
    lastRaw.value = null;
    now.value = startedAt;
    startTicker();
    scheduleNotification(timer);
    syncLiveNotification(timer, startedAt);
    await persist();
    return true;
  }

  function pause(): void {
    const timer = active.value;
    if (!timer || timer.segmentStart === null) return;
    const at = Date.now();
    timer.segments = [
      ...timer.segments,
      { start: timer.segmentStart, end: at },
    ];
    timer.segmentStart = null;
    now.value = at;
    stopTicker();
    cancelFocusEnd(timer.id);
    syncLiveNotification(timer, at);
    void persist();
  }

  function resume(): void {
    const timer = active.value;
    if (!timer || timer.segmentStart !== null) return;
    const at = Date.now();
    timer.segmentStart = at;
    now.value = at;
    startTicker();
    scheduleNotification(timer);
    syncLiveNotification(timer, at);
    void persist();
  }

  function syncNow(): void {
    now.value = Date.now();
    const timer = active.value;
    if (
      timer &&
      timer.mode === 'countdown' &&
      timer.segmentStart !== null &&
      activeRemainingMs(timer, now.value) <= 0
    ) {
      void finish(true);
    }
  }

  async function finish(auto = false): Promise<FocusFinishInfo | null> {
    const timer = active.value;
    if (!timer || finishing) return null;
    finishing = true;

    const finishAt = Date.now();
    const endAt = auto ? countdownEndAt(timer, finishAt) : finishAt;
    const { segments, durationMs } = closeTimer(timer, endAt);

    active.value = null;
    stopTicker();
    // 自然结束时保留已排好的「专注完成」提醒；手动结束才撤掉
    if (!auto) cancelFocusEnd(timer.id);
    cancelFocusLive();
    now.value = finishAt;

    const info: FocusFinishInfo = {
      taskId: timer.taskId,
      taskTitle: timer.taskTitle,
      tags: [...timer.tags],
      mode: timer.mode,
      plannedMs: timer.plannedMs,
      durationMs,
      xp: 0,
      recorded: false,
      scene: focusSceneFor(timer.id),
    };

    try {
      await persist();
      const database = await ensureDb();
      const result = await recordFocusSession(
        database,
        makeCommandContext(finishAt),
        {
          taskId: timer.taskId,
          taskTitle: timer.taskTitle,
          tags: timer.tags,
          mode: timer.mode,
          plannedMs: timer.plannedMs,
          startedAt: timer.startedAt,
          endedAt: endAt,
          segments,
        },
      );
      info.recorded = result.recorded;
      info.xp = result.xp;
      info.durationMs = result.recorded ? result.durationMs : durationMs;
      lastRaw.value = result;
    } catch {
      // 数据库写入失败时保留本轮时长用于展示，不阻断退出计时页
      info.recorded = false;
    } finally {
      lastResult.value = info;
      finishing = false;
      if (auto) {
        try {
          uni.vibrateLong({ fail: () => undefined });
        } catch {
          // H5 或不支持震动时忽略
        }
      }
    }

    return info;
  }

  function dismissResult(): void {
    lastResult.value = null;
    lastRaw.value = null;
  }

  return {
    active,
    now,
    ready,
    running,
    elapsedMs,
    remainingMs,
    lastResult,
    lastRaw,
    init,
    start,
    pause,
    resume,
    finish,
    syncNow,
    dismissResult,
  };
});
