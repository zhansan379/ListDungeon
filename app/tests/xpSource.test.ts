import { describe, expect, it } from 'vitest';
import { xpSourcePercent } from '../src/domain/xp';

describe('xpSourcePercent', () => {
  it('分母为四项绝对值之和，负值也占自己的一段', () => {
    const source = { task: 40, review: 0, focus: 12, other: -12 };

    expect(xpSourcePercent(40, source)).toBeCloseTo((40 / 64) * 100);
    expect(xpSourcePercent(12, source)).toBeCloseTo((12 / 64) * 100);
    // 负数不再被 Math.max(0) 吞掉
    expect(xpSourcePercent(-12, source)).toBeCloseTo((12 / 64) * 100);
  });

  it('全部为 0 时返回 0', () => {
    expect(xpSourcePercent(0, { task: 0, review: 0, focus: 0, other: 0 })).toBe(
      0,
    );
  });

  it('只有负值时按 100% 展示', () => {
    expect(
      xpSourcePercent(-8, { task: 0, review: 0, focus: 0, other: -8 }),
    ).toBe(100);
  });
});
