import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { t } from '@/i18n';
import {
  abandonedFocusEndAt,
  activeElapsedMs,
  activeRemainingMs,
  closeTimer,
  countdownEndAt,
  formatClock,
  isFlowState,
  shortenTitle,
  splitTaskSpans,
  suggestBreakMs,
  trimFocusSegments,
  workOvertimeMs,
  BREAK_MAX_MS,
  BREAK_MIN_MS,
  FOCUS_MAX_OVERTIME_MS,
  type ActiveFocusTimer,
  type FocusMode,
  type FocusTaskSpan,
} from '@/domain/focus';
import { ulid } from '@/domain/ids';
import {
  recordFocusBreak,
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
import { currentUiText } from '@/platform/uiPrefs';
import {
  cancelBreakEnd,
  cancelFocusLive,
  cancelRestReminder,
  scheduleBreakEnd,
  scheduleRestReminder,
  showFocusLive,
  showFocusPaused,
} from '@/platform/focusNotify';
import { focusSceneFor } from '@/platform/focusScene';
import {
  pauseMusic,
  playChime,
  playMusic,
  setSoundEnabled,
  stopMusic,
} from '@/platform/focusAudio';

const TICK_MS = 500;
const SOUND_KEY = 'listdungeon.focusSound';
const OVERTIME_NOTICE_MS = 60 * 60 * 1000;
/** 运行中每隔一段时间把「最后活着的时间」落库，App 被杀后按它收尾 */
const SEEN_PERSIST_MS = 15000;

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
  /** 本轮出现过的任务标题（换过任务时可能有多个） */
  taskTitles: string[];
  tags: string[];
  mode: FocusMode;
  plannedMs: number;
  durationMs: number;
  overtimeMs: number;
  suggestedBreakMs: number;
  xp: number;
  recorded: boolean;
  /** 本轮背景图路径，结束页沿用同一张 */
  scene: string;
}

export interface SwitchFocusInput {
  taskId: string | null;
  taskTitle: string;
  tags: string[];
}

export interface FocusBreakInfo {
  taskId: string | null;
  taskTitle: string;
  tags: string[];
  suggestedMs: number;
  plannedMs: number;
  durationMs: number;
  completed: boolean;
  scene: string;
}

function readSoundPreference(): boolean {
  try {
    const value = uni.getStorageSync(SOUND_KEY);
    return value !== '0';
  } catch {
    return true;
  }
}

export const useFocusStore = defineStore('focus', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const active = ref<ActiveFocusTimer | null>(null);
  const now = ref(Date.now());
  const ready = ref(false);
  const lastResult = ref<FocusFinishInfo | null>(null);
  const lastBreak = ref<FocusBreakInfo | null>(null);
  const lastRaw = shallowRef<FocusRecordResult | null>(null);
  const soundOn = ref(readSoundPreference());

  let ticker: ReturnType<typeof setInterval> | null = null;
  let initPromise: Promise<void> | null = null;
  let finishing = false;
  let lastSeenPersistedAt = 0;
  /** App 退到后台后不再刷新最后活跃时间，避免把后台停留算进专注 */
  let appHidden = false;
  let flowNotifiedId: string | null = null;
  let overtime60NotifiedId: string | null = null;
  /** 把 active 的持久化串成队列，避免暂停后立刻结束时旧状态后写覆盖 */
  let persistQueue: Promise<void> = Promise.resolve();

  const running = computed(
    () => active.value !== null && active.value.segmentStart !== null,
  );
  const phase = computed(() => active.value?.phase ?? null);
  const elapsedMs = computed(() =>
    active.value ? activeElapsedMs(active.value, now.value) : 0,
  );
  const remainingMs = computed(() =>
    active.value ? activeRemainingMs(active.value, now.value) : 0,
  );
  const isFlow = computed(
    () => active.value !== null && isFlowState(active.value, now.value),
  );
  const overtimeMs = computed(() => {
    const timer = active.value;
    if (!timer) return 0;
    return workOvertimeMs(elapsedMs.value, timer.mode, timer.plannedMs);
  });
  const suggestedBreak = computed(() => {
    if (lastResult.value) {
      return (
        lastResult.value.suggestedBreakMs ||
        suggestBreakMs(lastResult.value.durationMs)
      );
    }
    const timer = active.value;
    if (timer?.phase === 'break') {
      return timer.sourceFocusMs
        ? suggestBreakMs(timer.sourceFocusMs)
        : timer.plannedMs;
    }
    if (timer && timer.phase === 'work') {
      return elapsedMs.value >= BREAK_MIN_MS
        ? suggestBreakMs(elapsedMs.value)
        : 0;
    }
    return 0;
  });

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) db.value = await getDatabase();
    return db.value;
  }

  function startTicker(): void {
    if (ticker !== null) return;
    ticker = setInterval(() => {
      now.value = Date.now();
      const timer = active.value;
      if (!timer || timer.segmentStart === null) return;
      touchSeen();

      if (timer.phase === 'break') {
        if (activeRemainingMs(timer, now.value) <= 0) {
          void finishBreak(true);
        }
        return;
      }

      if (timer.mode !== 'countdown' || timer.plannedMs <= 0) return;
      const elapsed = activeElapsedMs(timer, now.value);
      if (elapsed >= timer.plannedMs && flowNotifiedId !== timer.id) {
        enterFlow(timer);
      }
      const overtime = workOvertimeMs(elapsed, timer.mode, timer.plannedMs);
      if (overtime >= OVERTIME_NOTICE_MS && overtime60NotifiedId !== timer.id) {
        overtime60NotifiedId = timer.id;
        notifyOvertime60(timer);
      }
      if (overtime >= FOCUS_MAX_OVERTIME_MS) {
        void finishWork('cap');
      }
    }, TICK_MS);
  }

  function stopTicker(): void {
    if (ticker === null) return;
    clearInterval(ticker);
    ticker = null;
  }

  /** 记录「App 还活着」的时间；按间隔落库，App 被杀后据此收尾 */
  function touchSeen(): void {
    if (appHidden) return;
    const timer = active.value;
    if (!timer || timer.segmentStart === null) return;
    const at = Date.now();
    timer.lastSeenAt = at;
    if (at - lastSeenPersistedAt < SEEN_PERSIST_MS) return;
    lastSeenPersistedAt = at;
    void persist();
  }

  /** App 退到后台/关闭前调用：钉住最后活跃时间并立即写入 */
  function flushSeen(): void {
    appHidden = true;
    const timer = active.value;
    if (!timer || timer.segmentStart === null) return;
    const at = Date.now();
    timer.lastSeenAt = at;
    lastSeenPersistedAt = at;
    void persist();
  }

  function persist(): Promise<void> {
    const snapshot = active.value
      ? {
          ...active.value,
          tags: [...active.value.tags],
          segments: active.value.segments.map((segment) => ({ ...segment })),
          taskSpans: active.value.taskSpans?.map((span) => ({
            ...span,
            tags: [...span.tags],
          })),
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

  function scheduleNotifications(timer: ActiveFocusTimer): void {
    if (timer.segmentStart === null) return;
    const at = Date.now();
    if (timer.phase === 'break') {
      const remaining = activeRemainingMs(timer, at);
      if (remaining > 0)
        scheduleBreakEnd(timer.id, at + remaining, timer.taskTitle);
      return;
    }
    if (timer.mode !== 'countdown' || timer.plannedMs <= 0) return;
    const remaining = activeRemainingMs(timer, at);
    if (remaining > 0)
      scheduleRestReminder(timer.id, at + remaining, timer.taskTitle);
  }

  /** 系统通知栏里的常驻计时；时间交给 Android chronometer，不在 JS 里每秒改 */
  function syncLiveNotification(
    timer: ActiveFocusTimer,
    at = Date.now(),
  ): void {
    const title = shortenTitle(timer.taskTitle || t('focus.notify.focus'), 12);
    const elapsed = activeElapsedMs(timer, at);

    if (timer.segmentStart === null) {
      showFocusPaused({
        title: t('focus.notify.paused', { title }),
        body:
          timer.phase === 'break'
            ? t('focus.notify.pausedBreak', { time: formatClock(elapsed) })
            : t('focus.notify.pausedFocus', { time: formatClock(elapsed) }),
        taskId: timer.taskId,
      });
      return;
    }

    if (timer.phase === 'break') {
      showFocusLive({
        title: t('focus.notify.breakTitle', { title }),
        body: t('focus.notify.breakBody'),
        mode: 'countdown',
        timestamp: at + activeRemainingMs(timer, at),
        taskId: timer.taskId,
      });
      return;
    }

    if (isFlowState(timer, at)) {
      const overtime = workOvertimeMs(elapsed, timer.mode, timer.plannedMs);
      const flowing = currentUiText().flowing;
      showFocusLive({
        title: `${title} · ${flowing}`,
        body: t('focus.notify.flowBody', { flow: flowing }),
        mode: 'stopwatch',
        timestamp: at - overtime,
        taskId: timer.taskId,
      });
      return;
    }

    const timestamp =
      timer.mode === 'countdown'
        ? at + activeRemainingMs(timer, at)
        : at - elapsed;
    const body =
      timer.mode === 'countdown'
        ? t('focus.notify.focusing')
        : t('focus.notify.stopwatch');
    showFocusLive({
      title: t('focus.notify.inProgress', { title }),
      body,
      mode: timer.mode,
      timestamp,
      taskId: timer.taskId,
    });
  }

  function enterFlow(timer: ActiveFocusTimer): void {
    flowNotifiedId = timer.id;
    syncLiveNotification(timer, Date.now());
    playChime('flow');
    try {
      uni.vibrateShort({ fail: () => undefined });
      uni.showToast({ title: currentUiText().flowEntered, icon: 'none' });
    } catch {
      // H5 或不支持震动时忽略
    }
  }

  function notifyOvertime60(timer: ActiveFocusTimer): void {
    syncLiveNotification(timer, Date.now());
    playChime('flow');
    try {
      uni.vibrateShort({ fail: () => undefined });
      uni.showToast({ title: currentUiText().flow60, icon: 'none' });
    } catch {
      // 忽略
    }
  }

  /**
   * 进程重启后读到上一次的计时：说明 App 已被杀掉，不再续跑。
   * 按最后一次活跃时间把这一轮结束并记录，只保留到关闭前的时长。
   */
  async function finalizeAbandoned(timer: ActiveFocusTimer): Promise<void> {
    const endAt = abandonedFocusEndAt(timer, Date.now());
    cancelRestReminder(timer.id);
    cancelBreakEnd(timer.id);
    cancelFocusLive();

    if (timer.phase === 'break') {
      // 休息不补记时长，直接清掉
      stopMusic();
      active.value = null;
      lastBreak.value = null;
      await persist();
      return;
    }

    active.value = timer;
    now.value = endAt;
    await finishWork('app_close', endAt);
  }

  async function doInit(): Promise<void> {
    setSoundEnabled(soundOn.value);
    const database = await ensureDb();
    const restored = await readActiveFocus(database);
    if (!restored) {
      cancelFocusLive();
      ready.value = true;
      return;
    }

    await finalizeAbandoned(restored);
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

    appHidden = false;
    const startedAt = Date.now();
    const timer: ActiveFocusTimer = {
      id: ulid(startedAt),
      phase: 'work',
      taskId: input.taskId,
      taskTitle: input.taskTitle,
      tags: [...input.tags],
      mode: input.mode,
      plannedMs: input.mode === 'countdown' ? input.plannedMs : 0,
      startedAt,
      segments: [],
      segmentStart: startedAt,
      lastSeenAt: startedAt,
      taskSpans: [
        {
          at: startedAt,
          taskId: input.taskId,
          taskTitle: input.taskTitle,
          tags: [...input.tags],
        },
      ],
    };
    active.value = timer;
    lastResult.value = null;
    lastBreak.value = null;
    lastRaw.value = null;
    flowNotifiedId = null;
    overtime60NotifiedId = null;
    lastSeenPersistedAt = startedAt;
    now.value = startedAt;
    startTicker();
    scheduleNotifications(timer);
    syncLiveNotification(timer, startedAt);
    playMusic('work');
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
    timer.lastSeenAt = at;
    now.value = at;
    stopTicker();
    cancelRestReminder(timer.id);
    cancelBreakEnd(timer.id);
    syncLiveNotification(timer, at);
    pauseMusic();
    lastSeenPersistedAt = at;
    void persist();
  }

  function resume(): void {
    const timer = active.value;
    if (!timer || timer.segmentStart !== null) return;
    appHidden = false;
    const at = Date.now();
    timer.segmentStart = at;
    timer.lastSeenAt = at;
    now.value = at;
    startTicker();
    scheduleNotifications(timer);
    syncLiveNotification(timer, at);
    if (soundOn.value) playMusic(timer.phase === 'break' ? 'break' : 'work');
    lastSeenPersistedAt = at;
    void persist();
  }

  function syncNow(): void {
    appHidden = false;
    now.value = Date.now();
    const timer = active.value;
    if (!timer || timer.segmentStart === null) return;

    if (timer.phase === 'break') {
      if (activeRemainingMs(timer, now.value) <= 0) void finishBreak(true);
      return;
    }
    if (timer.mode !== 'countdown' || timer.plannedMs <= 0) return;
    const elapsed = activeElapsedMs(timer, now.value);
    const overtime = workOvertimeMs(elapsed, timer.mode, timer.plannedMs);
    if (overtime >= FOCUS_MAX_OVERTIME_MS && !finishing) {
      void finishWork('cap');
      return;
    }
    if (elapsed >= timer.plannedMs && flowNotifiedId !== timer.id) {
      enterFlow(timer);
    }
    if (overtime >= OVERTIME_NOTICE_MS && overtime60NotifiedId !== timer.id) {
      overtime60NotifiedId = timer.id;
      notifyOvertime60(timer);
    }
  }

  async function finishWork(
    reason: 'manual' | 'break' | 'cap' | 'app_close' = 'manual',
    endAt?: number,
  ): Promise<FocusFinishInfo | null> {
    const timer = active.value;
    if (!timer || timer.phase !== 'work' || finishing) return null;
    finishing = true;

    const finishAt = endAt ?? Date.now();
    const closed = closeTimer(timer, finishAt);
    let segments = closed.segments;
    let durationMs = closed.durationMs;
    const maxDuration =
      timer.mode === 'countdown' && timer.plannedMs > 0
        ? timer.plannedMs + FOCUS_MAX_OVERTIME_MS
        : Number.POSITIVE_INFINITY;
    if (durationMs > maxDuration) {
      segments = trimFocusSegments(segments, maxDuration);
      durationMs = segments.reduce(
        (sum, segment) => sum + Math.max(0, segment.end - segment.start),
        0,
      );
    }

    active.value = null;
    stopTicker();
    cancelRestReminder(timer.id);
    cancelBreakEnd(timer.id);
    cancelFocusLive();
    stopMusic();
    now.value = finishAt;

    const overtimeMs = workOvertimeMs(durationMs, timer.mode, timer.plannedMs);
    const spans: FocusTaskSpan[] =
      timer.taskSpans && timer.taskSpans.length > 0
        ? timer.taskSpans
        : [
            {
              at: timer.startedAt,
              taskId: timer.taskId,
              taskTitle: timer.taskTitle,
              tags: timer.tags,
            },
          ];
    const slices = splitTaskSpans(segments, spans, finishAt, overtimeMs);
    const taskTitles = [
      ...new Set(
        slices.map((slice) => slice.span.taskTitle || t('focus.page.focus')),
      ),
    ];
    const info: FocusFinishInfo = {
      taskId: timer.taskId,
      taskTitle: timer.taskTitle,
      taskTitles: taskTitles.length > 0 ? taskTitles : [timer.taskTitle],
      tags: [...timer.tags],
      mode: timer.mode,
      plannedMs: timer.plannedMs,
      durationMs,
      overtimeMs,
      suggestedBreakMs:
        durationMs >= BREAK_MIN_MS ? suggestBreakMs(durationMs) : 0,
      xp: 0,
      recorded: false,
      scene: focusSceneFor(timer.id),
    };

    try {
      await persist();
      const database = await ensureDb();
      let recorded = false;
      let xp = 0;
      for (const slice of slices) {
        const result = await recordFocusSession(
          database,
          makeCommandContext(finishAt),
          {
            taskId: slice.span.taskId,
            taskTitle: slice.span.taskTitle,
            tags: slice.span.tags,
            mode: timer.mode,
            plannedMs: slice.plannedMs,
            startedAt: slice.startedAt,
            endedAt: slice.endedAt,
            segments: slice.segments,
            suggestedBreakMs:
              slice.durationMs >= BREAK_MIN_MS
                ? suggestBreakMs(slice.durationMs)
                : 0,
          },
        );
        recorded = recorded || result.recorded;
        xp += result.xp;
        lastRaw.value = result;
      }
      info.recorded = recorded;
      info.xp = xp;
    } catch {
      // 数据库写入失败时保留本轮时长用于展示，不阻断退出计时页
      info.recorded = false;
    } finally {
      lastResult.value = info;
      finishing = false;
      flowNotifiedId = null;
      overtime60NotifiedId = null;
      if (reason === 'cap') {
        playChime('return');
        try {
          uni.vibrateLong({ fail: () => undefined });
          uni.showToast({ title: t('focus.notify.cap'), icon: 'none' });
        } catch {
          // 忽略
        }
      }
    }

    return info;
  }

  async function startBreak(breakMs?: number): Promise<boolean> {
    if (active.value?.phase === 'break') return false;
    let info = lastResult.value;
    if (active.value?.phase === 'work') {
      info = await finishWork('break');
    }
    if (!info) return false;

    const plannedMs = Math.min(
      BREAK_MAX_MS,
      Math.max(
        BREAK_MIN_MS,
        Math.round(
          breakMs ?? info.suggestedBreakMs ?? suggestBreakMs(info.durationMs),
        ),
      ),
    );
    const startedAt = Date.now();
    const timer: ActiveFocusTimer = {
      id: ulid(startedAt),
      phase: 'break',
      taskId: info.taskId,
      taskTitle: info.taskTitle,
      tags: [...info.tags],
      mode: 'countdown',
      plannedMs,
      startedAt,
      segments: [],
      segmentStart: startedAt,
      lastSeenAt: startedAt,
      sourceFocusMs: info.durationMs,
    };
    active.value = timer;
    lastResult.value = null;
    lastBreak.value = null;
    now.value = startedAt;
    lastSeenPersistedAt = startedAt;
    startTicker();
    scheduleBreakEnd(timer.id, startedAt + plannedMs, timer.taskTitle);
    syncLiveNotification(timer, startedAt);
    playChime('break');
    playMusic('break');
    await persist();
    return true;
  }

  async function finishBreak(auto = false): Promise<FocusBreakInfo | null> {
    const timer = active.value;
    if (!timer || timer.phase !== 'break' || finishing) return null;
    finishing = true;

    const finishAt = Date.now();
    const endAt = auto ? countdownEndAt(timer, finishAt) : finishAt;
    const { segments, durationMs } = closeTimer(timer, endAt);
    const suggestedMs = timer.sourceFocusMs
      ? suggestBreakMs(timer.sourceFocusMs)
      : timer.plannedMs;

    active.value = null;
    stopTicker();
    cancelFocusLive();
    // 自然结束保留系统提醒；手动跳过才撤销
    if (!auto) cancelBreakEnd(timer.id);
    if (!auto) playChime('return');
    stopMusic();
    now.value = finishAt;

    const info: FocusBreakInfo = {
      taskId: timer.taskId,
      taskTitle: timer.taskTitle,
      tags: [...timer.tags],
      suggestedMs,
      plannedMs: timer.plannedMs,
      durationMs,
      completed: durationMs >= timer.plannedMs,
      scene: focusSceneFor(timer.id),
    };

    try {
      await persist();
      const database = await ensureDb();
      await recordFocusBreak(database, makeCommandContext(finishAt), {
        taskId: timer.taskId,
        taskTitle: timer.taskTitle,
        suggestedMs,
        plannedMs: timer.plannedMs,
        startedAt: timer.startedAt,
        endedAt: endAt,
        segments,
      });
    } catch {
      // 休息统计失败不影响继续专注
    } finally {
      lastBreak.value = info;
      finishing = false;
      if (auto) {
        try {
          uni.vibrateLong({ fail: () => undefined });
        } catch {
          // 忽略
        }
      }
    }

    return info;
  }

  /**
   * 本轮没结束就换任务：只追加一段任务归属并改标题，
   * 计时、计划时长和心流状态都保持不变；结束时再按任务分段入库。
   */
  async function switchTask(input: SwitchFocusInput): Promise<boolean> {
    const timer = active.value;
    if (!timer || timer.phase !== 'work' || finishing) return false;

    const at = Date.now();
    const spans: FocusTaskSpan[] =
      timer.taskSpans && timer.taskSpans.length > 0
        ? timer.taskSpans
        : [
            {
              at: timer.startedAt,
              taskId: timer.taskId,
              taskTitle: timer.taskTitle,
              tags: timer.tags,
            },
          ];
    timer.taskSpans = [
      ...spans,
      {
        at,
        taskId: input.taskId,
        taskTitle: input.taskTitle,
        tags: [...input.tags],
      },
    ];
    timer.taskId = input.taskId;
    timer.taskTitle = input.taskTitle;
    timer.tags = [...input.tags];
    timer.lastSeenAt = at;
    now.value = at;
    // 通知文案跟着新任务走；计时本身不重置
    scheduleNotifications(timer);
    syncLiveNotification(timer, at);
    lastSeenPersistedAt = at;
    await persist();
    return true;
  }

  /** 兼容旧调用：手动结束当前专注 */
  function finish(): Promise<FocusFinishInfo | null> {
    return finishWork('manual');
  }

  function skipBreak(): Promise<FocusBreakInfo | null> {
    return finishBreak(false);
  }

  function toggleSound(): boolean {
    soundOn.value = !soundOn.value;
    try {
      uni.setStorageSync(SOUND_KEY, soundOn.value ? '1' : '0');
    } catch {
      // 存不上只影响下次启动
    }
    setSoundEnabled(soundOn.value);
    if (soundOn.value) {
      playChime('break');
      if (active.value && active.value.segmentStart !== null) {
        playMusic(active.value.phase === 'break' ? 'break' : 'work');
      }
    }
    return soundOn.value;
  }

  function dismissResult(): void {
    lastResult.value = null;
    lastRaw.value = null;
  }

  function dismissBreak(): void {
    lastBreak.value = null;
  }

  return {
    active,
    now,
    ready,
    running,
    phase,
    isFlow,
    elapsedMs,
    remainingMs,
    overtimeMs,
    suggestedBreak,
    soundOn,
    lastResult,
    lastBreak,
    lastRaw,
    init,
    start,
    pause,
    resume,
    finish,
    finishWork,
    switchTask,
    startBreak,
    finishBreak,
    skipBreak,
    syncNow,
    toggleSound,
    flushSeen,
    dismissResult,
    dismissBreak,
  };
});
