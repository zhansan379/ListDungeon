import { describe, expect, it } from 'vitest';
import { buildDrawSegments } from '../src/components/note/drawSegments';

function caps(segment: {
  left: number;
  top: number;
  length: number;
  width: number;
  angle: number;
}) {
  const rad = (segment.angle * Math.PI) / 180;
  const cy = segment.top + segment.width / 2;
  return {
    start: {
      x: segment.left + Math.cos(rad) * (segment.width / 2),
      y: cy + Math.sin(rad) * (segment.width / 2),
    },
    end: {
      x: segment.left + Math.cos(rad) * (segment.length - segment.width / 2),
      y: cy + Math.sin(rad) * (segment.length - segment.width / 2),
    },
  };
}

describe('buildDrawSegments', () => {
  it('renders a single tap as one round dot', () => {
    const [dot] = buildDrawSegments([
      { color: '#000', width: 4, points: [{ x: 10, y: 20 }] },
    ]);
    expect(dot).toMatchObject({ left: 8, top: 18, length: 4, width: 4 });
  });

  it('pads each segment so round caps overlap at the sample points', () => {
    const [segment] = buildDrawSegments([
      {
        color: '#000',
        width: 4,
        points: [
          { x: 10, y: 10 },
          { x: 20, y: 20 },
        ],
      },
    ]);
    expect(segment).toBeDefined();
    if (!segment) return;

    const length = Math.hypot(10, 10);
    expect(segment.length).toBeCloseTo(length + 4);
    expect(segment.angle).toBeCloseTo(45);

    const { start, end } = caps(segment);
    expect(start.x).toBeCloseTo(10);
    expect(start.y).toBeCloseTo(10);
    expect(end.x).toBeCloseTo(20);
    expect(end.y).toBeCloseTo(20);
  });

  it('joins consecutive segments without a gap', () => {
    const segments = buildDrawSegments([
      {
        color: '#000',
        width: 4,
        points: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 16, y: 0 },
        ],
      },
    ]);
    expect(segments).toHaveLength(2);
    const first = segments[0];
    const second = segments[1];
    if (!first || !second) return;
    const firstEnd = caps(first).end;
    const secondStart = caps(second).start;
    expect(firstEnd.x).toBeCloseTo(secondStart.x);
    expect(firstEnd.y).toBeCloseTo(secondStart.y);
  });
});
