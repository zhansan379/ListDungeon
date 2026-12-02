import { describe, expect, it } from 'vitest';
import {
  buildMemoryCurve,
  ebbinghausAt,
  retrievabilityAt,
} from '../src/domain/memoryCurve';

describe('retrievabilityAt', () => {
  it('starts at 100% and reaches the target retention at t = stability', () => {
    expect(retrievabilityAt(3, 0)).toBe(1);
    expect(retrievabilityAt(3, 3)).toBeCloseTo(0.9, 4);
    expect(retrievabilityAt(3, 6)).toBeLessThan(0.9);
  });

  it('decays slower for more stable cards', () => {
    expect(retrievabilityAt(30, 8)).toBeGreaterThan(retrievabilityAt(2, 8));
  });

  it('handles invalid stability', () => {
    expect(retrievabilityAt(0, 1)).toBe(0);
    expect(retrievabilityAt(-1, 1)).toBe(0);
  });
});

describe('ebbinghausAt', () => {
  it('uses the classic retention table', () => {
    expect(ebbinghausAt(0)).toBe(1);
    expect(ebbinghausAt(1)).toBeCloseTo(0.337);
    expect(ebbinghausAt(2)).toBeCloseTo(0.278);
    expect(ebbinghausAt(6)).toBeCloseTo(0.254);
    expect(ebbinghausAt(8)).toBeCloseTo(0.251);
  });

  it('clamps values outside the table', () => {
    expect(ebbinghausAt(-2)).toBe(1);
    expect(ebbinghausAt(99)).toBeCloseTo(0.251);
  });
});

describe('buildMemoryCurve', () => {
  it('returns no points without learned cards', () => {
    const curve = buildMemoryCurve([]);
    expect(curve.points).toEqual([]);
    expect(curve.sampleCount).toBe(0);
    expect(curve.averageStability).toBe(0);
  });

  it('builds nine daily points ending at eight days later', () => {
    const curve = buildMemoryCurve([3]);
    expect(curve.points).toHaveLength(9);
    expect(curve.points[0]).toMatchObject({ day: 0, personal: 1 });
    expect(curve.points[0]?.ebbinghaus).toBe(1);
    expect(curve.points[8]?.day).toBe(8);
    expect(curve.points[8]?.personal).toBeLessThan(1);
  });

  it('averages each card equally', () => {
    const one = buildMemoryCurve([1]);
    const three = buildMemoryCurve([3]);
    const mixed = buildMemoryCurve([1, 3]);
    const index = 5;
    expect(mixed.points[index]?.personal).toBeCloseTo(
      ((one.points[index]?.personal ?? 0) +
        (three.points[index]?.personal ?? 0)) /
        2,
      6,
    );
    expect(mixed.sampleCount).toBe(2);
    expect(mixed.averageStability).toBe(2);
  });

  it('ignores invalid stability samples', () => {
    const curve = buildMemoryCurve([0, -2, Number.NaN, 2]);
    expect(curve.sampleCount).toBe(1);
    expect(curve.points[0]?.personal).toBe(1);
  });
});
