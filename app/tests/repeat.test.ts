import { describe, expect, it } from 'vitest';
import { nextOccurrence } from '../src/domain/repeat';
import { DAY, T0 } from './helpers/testDb';

describe('nextOccurrence', () => {
  it('advances daily and weekly', () => {
    expect(nextOccurrence('daily', T0, T0, 'Asia/Shanghai')).toBe(T0 + DAY);
    expect(nextOccurrence('weekly', T0, T0, 'Asia/Shanghai')).toBe(
      T0 + 7 * DAY,
    );
  });

  it('skips weekends for weekdays', () => {
    // 2026-11-29 是周日，下一个工作日是周一
    expect(nextOccurrence('weekdays', T0, T0, 'Asia/Shanghai')).toBe(
      T0 + DAY,
    );
  });

  it('keeps advancing until after now', () => {
    expect(
      nextOccurrence('daily', T0, T0 + 3 * DAY + 1, 'Asia/Shanghai'),
    ).toBe(T0 + 4 * DAY);
  });

  it('supports custom intervals', () => {
    expect(
      nextOccurrence('custom:2:day', T0, T0, 'Asia/Shanghai'),
    ).toBe(T0 + 2 * DAY);
    expect(
      nextOccurrence('custom:1:week', T0, T0, 'Asia/Shanghai'),
    ).toBe(T0 + 7 * DAY);
    expect(
      nextOccurrence('custom', T0, T0, 'Asia/Shanghai'),
    ).toBeNull();
  });

  it('returns null for none and custom', () => {
    expect(nextOccurrence('none', T0, T0, 'Asia/Shanghai')).toBeNull();
    expect(nextOccurrence('custom', T0, T0, 'Asia/Shanghai')).toBeNull();
  });
});
