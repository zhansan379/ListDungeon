import { describe, expect, it } from 'vitest';
import {
  abandonedFocusEndAt,
  buildFocusStats,
  focusRange,
  focusXpForDuration,
  formatFocusDuration,
  splitFocusHours,
  splitTaskSpans,
  suggestBreakMs,
  type ActiveFocusTimer,
} from '../src/domain/focus';
import {
  recordFocusBreak,
  recordFocusSession,
} from '../src/data/commands/focusCommands';
import {
  readActiveFocus,
  readFocusStats,
  writeActiveFocus,
} from '../src/data/services/focusService';
import { exportBundle, importBundle } from '../src/data/transfer/exportImport';
import { readTodaySummary } from '../src/data/services/statsService';
import { MINUTE, T0, ctxAt, openTestDb } from './helpers/testDb';

describe('focus domain', () => {
  it('converts duration to XP with a session and daily cap', () => {
    expect(focusXpForDuration(4 * MINUTE)).toBe(0);
    expect(focusXpForDuration(5 * MINUTE)).toBe(0);
    expect(focusXpForDuration(10 * MINUTE)).toBe(1);
    expect(focusXpForDuration(59 * MINUTE)).toBe(5);
    expect(focusXpForDuration(300 * MINUTE)).toBe(20);
    expect(focusXpForDuration(300 * MINUTE, 35)).toBe(5);
    expect(focusXpForDuration(300 * MINUTE, 40)).toBe(0);
  });

  it('builds natural day, week and month ranges', () => {
    // 2026-12-02 是周三
    expect(focusRange('day', '2026-12-02')).toMatchObject({
      fromDate: '2026-12-02',
      toDate: '2026-12-02',
    });
    expect(focusRange('week', '2026-12-02')).toMatchObject({
      fromDate: '2026-11-30',
      toDate: '2026-12-06',
    });
    expect(focusRange('month', '2026-12-02')).toMatchObject({
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(
      focusRange('custom', '2026-12-02', {
        fromDate: '2026-12-05',
        toDate: '2026-11-28',
      }),
    ).toMatchObject({ fromDate: '2026-11-28', toDate: '2026-12-05' });
  });

  it('splits a focus segment across local hours', () => {
    // T0 = Asia/Shanghai 10:00
    const byHour = splitFocusHours(
      [{ start: T0 + 50 * MINUTE, end: T0 + 80 * MINUTE }],
      'Asia/Shanghai',
    );
    expect(byHour[10]).toBe(10 * MINUTE);
    expect(byHour[11]).toBe(20 * MINUTE);
  });

  it('groups sessions by task and merges the tail into 其他', () => {
    const sessions = Array.from({ length: 8 }, (_, index) => ({
      id: `s${index}`,
      taskId: `t${index}`,
      taskTitle: `任务 ${index}`,
      durationMs: (index + 1) * MINUTE,
      overtimeMs: 0,
      startedAt: T0 + index * MINUTE,
      segments: [
        { start: T0 + index * MINUTE, end: T0 + (index + 1) * MINUTE },
      ],
    }));

    const stats = buildFocusStats(sessions, 'Asia/Shanghai');
    expect(stats.sessionCount).toBe(8);
    expect(stats.totalMs).toBe(36 * MINUTE);
    expect(stats.slices).toHaveLength(7);
    expect(stats.slices[0]).toMatchObject({ label: '任务 7', ms: 8 * MINUTE });
    expect(stats.slices[6]).toMatchObject({ key: '__other', label: '其他' });
  });

  it('merges repeated habit occurrences by task title', () => {
    const stats = buildFocusStats(
      [
        {
          id: 'a',
          taskId: 'task-mon-1',
          taskTitle: '背单词',
          durationMs: 10 * MINUTE,
          overtimeMs: 0,
          startedAt: T0,
          segments: [{ start: T0, end: T0 + 10 * MINUTE }],
        },
        {
          id: 'b',
          taskId: 'task-tue-2',
          taskTitle: '背单词',
          durationMs: 20 * MINUTE,
          overtimeMs: 0,
          startedAt: T0 + 1440 * MINUTE,
          segments: [{ start: T0 + 1440 * MINUTE, end: T0 + 1460 * MINUTE }],
        },
      ],
      'Asia/Shanghai',
    );

    expect(stats.slices).toHaveLength(1);
    expect(stats.slices[0]).toMatchObject({
      label: '背单词',
      ms: 30 * MINUTE,
      count: 2,
    });
  });

  it('formats human durations', () => {
    expect(formatFocusDuration(0)).toBe('0 分钟');
    expect(formatFocusDuration(30 * 1000)).toBe('<1 分钟');
    expect(formatFocusDuration(12 * MINUTE)).toBe('12 分钟');
    expect(formatFocusDuration(125 * MINUTE)).toBe('2 小时 5 分');
    expect(formatFocusDuration(120 * MINUTE)).toBe('2 小时');
  });

  it('suggests a proportional break between 5 and 30 minutes', () => {
    expect(suggestBreakMs(4 * MINUTE)).toBe(5 * MINUTE);
    expect(suggestBreakMs(30 * MINUTE)).toBe(6 * MINUTE);
    expect(suggestBreakMs(50 * MINUTE)).toBe(10 * MINUTE);
    expect(suggestBreakMs(90 * MINUTE)).toBe(18 * MINUTE);
    expect(suggestBreakMs(4 * 60 * MINUTE)).toBe(30 * MINUTE);
  });

  it('splits a round by task spans and assigns overtime to the last task', () => {
    const start = T0;
    const slices = splitTaskSpans(
      [
        { start, end: start + 10 * MINUTE },
        { start: start + 10 * MINUTE, end: start + 30 * MINUTE },
      ],
      [
        { at: start, taskId: 'a', taskTitle: '任务 A', tags: [] },
        {
          at: start + 10 * MINUTE,
          taskId: 'b',
          taskTitle: '任务 B',
          tags: ['学习'],
        },
      ],
      start + 30 * MINUTE,
      5 * MINUTE,
    );

    expect(slices).toHaveLength(2);
    expect(slices[0]).toMatchObject({
      startedAt: start,
      endedAt: start + 10 * MINUTE,
      durationMs: 10 * MINUTE,
      overtimeMs: 0,
      plannedMs: 10 * MINUTE,
    });
    // 心流从最后一段往前分摊
    expect(slices[1]).toMatchObject({
      durationMs: 20 * MINUTE,
      overtimeMs: 5 * MINUTE,
      plannedMs: 15 * MINUTE,
    });
    expect(slices[1]?.span.taskTitle).toBe('任务 B');
  });

  it('drops spans that started after the round ended', () => {
    const slices = splitTaskSpans(
      [{ start: T0, end: T0 + 5 * MINUTE }],
      [
        { at: T0, taskId: 'a', taskTitle: 'A', tags: [] },
        { at: T0 + 6 * MINUTE, taskId: 'b', taskTitle: 'B', tags: [] },
      ],
      T0 + 5 * MINUTE,
    );
    expect(slices.map((slice) => slice.span.taskTitle)).toEqual(['A']);
  });
});

describe('focus sessions', () => {
  it('records a session, XP event and daily focus count', async () => {
    const { db } = await openTestDb();
    const result = await recordFocusSession(db, ctxAt(T0 + 25 * MINUTE), {
      taskId: 'task-1',
      taskTitle: '背单词',
      tags: ['英语'],
      mode: 'countdown',
      plannedMs: 25 * MINUTE,
      startedAt: T0,
      endedAt: T0 + 25 * MINUTE,
      segments: [{ start: T0, end: T0 + 25 * MINUTE }],
    });

    expect(result).toMatchObject({ recorded: true, xp: 2 });
    expect(result.durationMs).toBe(25 * MINUTE);

    const session = await db.read((tx) =>
      tx.get<{
        task_title: string;
        duration_ms: number;
        completed: number;
        local_date: string;
      }>(
        'SELECT task_title, duration_ms, completed, local_date FROM focus_session',
      ),
    );
    expect(session).toMatchObject({
      task_title: '背单词',
      duration_ms: 25 * MINUTE,
      completed: 1,
      local_date: '2026-11-29',
    });

    const today = await readTodaySummary(db, '2026-11-29');
    expect(today).toMatchObject({
      focusCount: 1,
      xpGained: 2,
      active: true,
    });

    const event = await db.read((tx) =>
      tx.get<{ type: string; source_type: string; xp: number }>(
        'SELECT type, source_type, xp FROM action_event',
      ),
    );
    expect(event).toMatchObject({
      type: 'focus_completed',
      source_type: 'focus',
      xp: 2,
    });
  });

  it('ignores accidental sessions shorter than a minute', async () => {
    const { db } = await openTestDb();
    const result = await recordFocusSession(db, ctxAt(T0 + 30 * 1000), {
      taskId: null,
      taskTitle: '走神',
      tags: [],
      mode: 'stopwatch',
      plannedMs: 0,
      startedAt: T0,
      endedAt: T0 + 30 * 1000,
      segments: [{ start: T0, end: T0 + 30 * 1000 }],
    });

    expect(result).toMatchObject({ recorded: false, xp: 0 });
    const count = await db.read((tx) =>
      tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM focus_session'),
    );
    expect(count?.n).toBe(0);
  });

  it('caps focus XP at 40 per day', async () => {
    const { db } = await openTestDb();
    let xp = 0;
    for (let index = 0; index < 5; index += 1) {
      const start = T0 + index * 140 * MINUTE;
      const result = await recordFocusSession(db, ctxAt(start + 100 * MINUTE), {
        taskId: 't',
        taskTitle: '深度工作',
        tags: [],
        mode: 'stopwatch',
        plannedMs: 0,
        startedAt: start,
        endedAt: start + 100 * MINUTE,
        segments: [{ start, end: start + 100 * MINUTE }],
      });
      xp += result.xp;
    }
    expect(xp).toBe(40);
  });

  it('aggregates a day range and exports sessions', async () => {
    const { db } = await openTestDb();
    await recordFocusSession(db, ctxAt(T0 + 30 * MINUTE), {
      taskId: 'a',
      taskTitle: '写周报',
      tags: [],
      mode: 'countdown',
      plannedMs: 30 * MINUTE,
      startedAt: T0,
      endedAt: T0 + 30 * MINUTE,
      segments: [{ start: T0, end: T0 + 30 * MINUTE }],
    });
    await recordFocusSession(db, ctxAt(T0 + 6 * 60 * MINUTE), {
      taskId: 'b',
      taskTitle: '读论文',
      tags: [],
      mode: 'stopwatch',
      plannedMs: 0,
      startedAt: T0 + 5 * 60 * MINUTE,
      endedAt: T0 + 6 * 60 * MINUTE,
      segments: [{ start: T0 + 5 * 60 * MINUTE, end: T0 + 6 * 60 * MINUTE }],
    });

    const snapshot = await readFocusStats(db, {
      period: 'day',
      today: '2026-11-29',
      tz: 'Asia/Shanghai',
    });
    expect(snapshot.range).toMatchObject({
      fromDate: '2026-11-29',
      toDate: '2026-11-29',
    });
    expect(snapshot.stats.totalMs).toBe(90 * MINUTE);
    expect(snapshot.stats.sessionCount).toBe(2);
    expect(snapshot.stats.byHour[10]).toBe(30 * MINUTE);
    expect(snapshot.stats.byHour[15]).toBe(60 * MINUTE);

    const bundle = await exportBundle(db, ctxAt(T0 + 8 * 60 * MINUTE));
    expect(bundle.data.focusSession).toHaveLength(2);

    const { db: target } = await openTestDb('dev-b');
    const summary = await importBundle(target, bundle);
    expect(summary.entitiesUpdated).toBe(2);
    expect(summary.eventsAdded).toBe(2);

    const imported = await readFocusStats(target, {
      period: 'day',
      today: '2026-11-29',
      tz: 'Asia/Shanghai',
    });
    expect(imported.stats).toMatchObject({
      totalMs: 90 * MINUTE,
      sessionCount: 2,
    });
  });

  it('counts overtime and records a proportional break separately', async () => {
    const { db } = await openTestDb();
    await recordFocusSession(db, ctxAt(T0 + 47 * MINUTE), {
      taskId: 'a',
      taskTitle: '写方案',
      tags: [],
      mode: 'countdown',
      plannedMs: 25 * MINUTE,
      startedAt: T0,
      endedAt: T0 + 47 * MINUTE,
      segments: [{ start: T0, end: T0 + 47 * MINUTE }],
      suggestedBreakMs: 9 * MINUTE,
    });
    await recordFocusBreak(db, ctxAt(T0 + 56 * MINUTE), {
      taskId: 'a',
      taskTitle: '写方案',
      suggestedMs: 9 * MINUTE,
      plannedMs: 9 * MINUTE,
      startedAt: T0 + 47 * MINUTE,
      endedAt: T0 + 56 * MINUTE,
      segments: [{ start: T0 + 47 * MINUTE, end: T0 + 56 * MINUTE }],
    });

    const snapshot = await readFocusStats(db, {
      period: 'day',
      today: '2026-11-29',
      tz: 'Asia/Shanghai',
    });
    expect(snapshot.stats).toMatchObject({
      totalMs: 47 * MINUTE,
      overtimeMs: 22 * MINUTE,
      sessionCount: 1,
    });
    expect(snapshot.stats.slices[0]).toMatchObject({
      ms: 47 * MINUTE,
      overtimeMs: 22 * MINUTE,
    });
    expect(snapshot.breakMs).toBe(9 * MINUTE);
    expect(snapshot.breakCount).toBe(1);

    const bundle = await exportBundle(db, ctxAt(T0 + 60 * MINUTE));
    expect(bundle.data.focusBreak).toHaveLength(1);
    const { db: target } = await openTestDb('dev-break');
    await importBundle(target, bundle);
    const imported = await readFocusStats(target, {
      period: 'day',
      today: '2026-11-29',
      tz: 'Asia/Shanghai',
    });
    expect(imported.breakMs).toBe(9 * MINUTE);
    expect(imported.stats.overtimeMs).toBe(22 * MINUTE);
  });
});

describe('abandoned focus session', () => {
  const timer: ActiveFocusTimer = {
    id: 'focus-1',
    phase: 'work',
    taskId: 'task-1',
    taskTitle: '写代码',
    tags: [],
    mode: 'stopwatch',
    plannedMs: 0,
    startedAt: T0,
    segments: [],
    segmentStart: T0,
    lastSeenAt: T0 + 25 * MINUTE,
  };

  it('ends at the last seen time instead of the relaunch time', () => {
    // 关闭 3 小时后才启动：只应记到最后活跃的 25 分钟
    expect(abandonedFocusEndAt(timer, T0 + 180 * MINUTE)).toBe(
      T0 + 25 * MINUTE,
    );
  });

  it('falls back to the last segment when the timer predates heartbeats', () => {
    expect(
      abandonedFocusEndAt(
        {
          ...timer,
          lastSeenAt: undefined,
          segmentStart: T0 + 20 * MINUTE,
          segments: [{ start: T0, end: T0 + 20 * MINUTE }],
        },
        T0 + 90 * MINUTE,
      ),
    ).toBe(T0 + 20 * MINUTE);
  });

  it('never ends before the timer started or after now', () => {
    expect(
      abandonedFocusEndAt({ ...timer, lastSeenAt: T0 - MINUTE }, T0 + MINUTE),
    ).toBe(T0);
    expect(abandonedFocusEndAt(timer, T0 + 5 * MINUTE)).toBe(T0 + 5 * MINUTE);
  });

  it('round-trips lastSeenAt through the active timer meta', async () => {
    const { db } = await openTestDb('focus-last-seen');
    await writeActiveFocus(db, timer);
    const restored = await readActiveFocus(db);
    expect(restored?.lastSeenAt).toBe(timer.lastSeenAt);
  });
});
