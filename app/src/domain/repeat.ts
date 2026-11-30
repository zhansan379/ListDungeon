import { DAY_MS, localDate, shiftLocalDate } from './time';

export type RepeatRule =
  | 'none'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'custom';

export const REPEAT_LABELS: Record<RepeatRule, string> = {
  none: '不重复',
  daily: '每天',
  weekdays: '工作日',
  weekly: '每周',
  monthly: '每月',
  yearly: '每年',
  custom: '自定义',
};

export function isRepeatRule(value: string): value is RepeatRule {
  return value in REPEAT_LABELS;
}

export type CustomRepeatUnit = 'day' | 'week' | 'month' | 'year';

export interface CustomRepeat {
  interval: number;
  unit: CustomRepeatUnit;
}

export function parseCustomRepeat(rule: string): CustomRepeat | null {
  const match = /^custom:(\d+):(day|week|month|year)$/.exec(rule);
  if (!match) return null;
  const interval = Number(match[1]);
  const unit = match[2] as CustomRepeatUnit;
  if (!Number.isFinite(interval) || interval <= 0) return null;
  return { interval, unit };
}

const UNIT_LABELS: Record<CustomRepeatUnit, string> = {
  day: '天',
  week: '周',
  month: '月',
  year: '年',
};

export function repeatRuleLabel(rule: string): string {
  const custom = parseCustomRepeat(rule);
  if (custom) {
    return `每 ${custom.interval} ${UNIT_LABELS[custom.unit]}`;
  }
  return REPEAT_LABELS[rule as RepeatRule] ?? '不重复';
}

function weekdayOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return 0;
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function addMonth(fromMs: number): number {
  return addMonths(fromMs, 1);
}

function addMonths(fromMs: number, count: number): number {
  const date = new Date(fromMs);
  const year = date.getFullYear();
  const month = date.getMonth() + count;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(
    year,
    month,
    Math.min(day, lastDay),
    hours,
    minutes,
    0,
    0,
  ).getTime();
}

function addYear(fromMs: number): number {
  return addYears(fromMs, 1);
}

function addYears(fromMs: number, count: number): number {
  const date = new Date(fromMs);
  const year = date.getFullYear() + count;
  const month = date.getMonth();
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(
    year,
    month,
    Math.min(day, lastDay),
    hours,
    minutes,
    0,
    0,
  ).getTime();
}

function advance(rule: RepeatRule, fromMs: number, tz: string): number {
  switch (rule) {
    case 'daily':
      return fromMs + DAY_MS;
    case 'weekdays': {
      let next = fromMs + DAY_MS;
      let date = localDate(next, tz);
      let attempts = 0;
      while ((weekdayOf(date) === 0 || weekdayOf(date) === 6) && attempts < 7) {
        next += DAY_MS;
        date = shiftLocalDate(date, 1);
        attempts += 1;
      }
      return next;
    }
    case 'weekly':
      return fromMs + 7 * DAY_MS;
    case 'monthly':
      return addMonth(fromMs);
    case 'yearly':
      return addYear(fromMs);
    default:
      return fromMs;
  }
}

function advanceCustom(fromMs: number, custom: CustomRepeat): number {
  switch (custom.unit) {
    case 'day':
      return fromMs + custom.interval * DAY_MS;
    case 'week':
      return fromMs + custom.interval * 7 * DAY_MS;
    case 'month':
      return addMonths(fromMs, custom.interval);
    case 'year':
      return addYears(fromMs, custom.interval);
    default:
      return fromMs;
  }
}

/**
 * 计算下一次重复时间。custom 需要 custom:N:unit 格式，否则不自动生成。
 * 若从旧日期开始会连续推进，直到晚于 now，避免逾期任务生成过去日期。
 */
export function nextOccurrence(
  rule: string,
  fromMs: number,
  nowMs: number,
  tz: string,
): number | null {
  const custom = parseCustomRepeat(rule);
  const validRule = custom ? null : isRepeatRule(rule) ? rule : null;
  if (
    !custom &&
    (!validRule || validRule === 'none' || validRule === 'custom')
  ) {
    return null;
  }

  let candidate = custom
    ? advanceCustom(fromMs, custom)
    : advance(validRule as RepeatRule, fromMs, tz);
  let guard = 0;
  while (candidate <= nowMs && guard < 400) {
    candidate = custom
      ? advanceCustom(candidate, custom)
      : advance(validRule as RepeatRule, candidate, tz);
    guard += 1;
  }
  return candidate;
}
