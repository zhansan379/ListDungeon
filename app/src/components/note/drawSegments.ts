/**
 * 画笔预览的线段几何。
 *
 * 预览用一堆绝对定位的圆头矩形拼出笔迹，每段必须比采样点间距多出「一个笔宽」，
 * 让两端的圆形端帽以采样点为圆心重叠；否则端帽圆心落在矩形内部，接缝会收窄成
 * 一串珠子/虚线（App 上采样点稀疏时会直接变成点状）。
 */

export interface DrawPoint {
  x: number;
  y: number;
}

export interface DrawStroke {
  color: string;
  width: number;
  points: DrawPoint[];
}

export interface DrawSegment {
  left: number;
  top: number;
  length: number;
  width: number;
  angle: number;
  color: string;
}

export function buildDrawSegments(
  strokes: readonly DrawStroke[],
): DrawSegment[] {
  const list: DrawSegment[] = [];
  for (const stroke of strokes) {
    if (stroke.points.length === 1) {
      const point = stroke.points[0];
      if (!point) continue;
      list.push({
        left: point.x - stroke.width / 2,
        top: point.y - stroke.width / 2,
        length: stroke.width,
        width: stroke.width,
        angle: 0,
        color: stroke.color,
      });
      continue;
    }
    for (let i = 1; i < stroke.points.length; i += 1) {
      const prev = stroke.points[i - 1];
      const point = stroke.points[i];
      if (!prev || !point) continue;
      const dx = point.x - prev.x;
      const dy = point.y - prev.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.5) continue;
      const angleRad = Math.atan2(dy, dx);
      // 圆头笔迹前后各补半个笔宽，使端帽圆心正好落在 prev / point 上。
      const pad = stroke.width / 2;
      list.push({
        left: prev.x - Math.cos(angleRad) * pad,
        top: prev.y - Math.sin(angleRad) * pad - stroke.width / 2,
        length: length + stroke.width,
        width: stroke.width,
        angle: (angleRad * 180) / Math.PI,
        color: stroke.color,
      });
    }
  }
  return list;
}
