import type { Rating } from '@/domain/types';

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';
export type SwipeAction = Rating | 'skip';

/** 手势主轴锁定的最小位移 */
export const SWIPE_AXIS_SLOP = 8;
/** 松手时判定为有效滑出的位移阈值 */
export const SWIPE_DISTANCE_THRESHOLD = 105;
/** 松手时判定为有效滑出的速度阈值（px / ms） */
export const SWIPE_VELOCITY_THRESHOLD = 0.45;
/** 速度够快时仍要求的最小位移，避免轻点被误判 */
export const SWIPE_MIN_VELOCITY_DISTANCE = 24;
/** 卡片跟随横向位移的最大倾斜角 */
export const SWIPE_MAX_ROTATION = 14;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 只认一个主轴，斜着滑时宁可不判定，避免左右/上下来回抖。
 * 横向优先，因为评分主要靠左右两档。
 */
export function decideSwipeDirection(
  dx: number,
  dy: number,
): SwipeDirection | '' {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax > ay * 1.15 && ax > 0) return dx > 0 ? 'right' : 'left';
  if (ay > ax * 1.15 && ay > 0) return dy > 0 ? 'down' : 'up';
  return '';
}

export function swipeDistance(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

export function swipeProgress(dx: number, dy: number): number {
  return Math.min(1, swipeDistance(dx, dy) / SWIPE_DISTANCE_THRESHOLD);
}

export function swipePassed(dx: number, dy: number, speed: number): boolean {
  const distance = swipeDistance(dx, dy);
  return (
    distance > SWIPE_DISTANCE_THRESHOLD ||
    (speed > SWIPE_VELOCITY_THRESHOLD && distance > SWIPE_MIN_VELOCITY_DISTANCE)
  );
}

export function swipeRotation(dx: number, cardWidth: number): number {
  const half = Math.max(1, cardWidth / 2);
  return clamp((dx / half) * 10, -SWIPE_MAX_ROTATION, SWIPE_MAX_ROTATION);
}

/**
 * 未揭晓时只允许下滑跳过；左右和上滑必须先看答案。
 */
export function actionForSwipe(
  direction: SwipeDirection | '',
  revealed: boolean,
): SwipeAction | '' {
  if (direction === 'down') return 'skip';
  if (!revealed) return '';
  if (direction === 'right') return 'good';
  if (direction === 'left') return 'again';
  if (direction === 'up') return 'hard';
  return '';
}

/**
 * 纵向手势优先让内容滚动：
 * 手指上滑（内容往下滚）滚到底才触发「模糊」，
 * 手指下滑（内容往上滚）滚到顶才触发「跳过」。
 */
export function verticalSwipeAllowed(
  direction: SwipeDirection | '',
  scrollTop: number,
  maxScroll: number,
): boolean {
  if (direction !== 'up' && direction !== 'down') return true;
  // maxScroll < 0 表示内容高度还没测出来：先不接管，避免把滚动误判成评分
  if (maxScroll < 0) return false;
  if (maxScroll <= 2) return true;
  if (direction === 'up') return scrollTop >= maxScroll - 2;
  return scrollTop <= 2;
}

export interface SwipeExitTransform {
  x: number;
  y: number;
  rotate: number;
}

/**
 * 飞出距离带上松手速度，甩得越快飞得越远。
 */
export function swipeExitTransform(
  direction: SwipeDirection,
  dx: number,
  speed: number,
  cardWidth: number,
  cardHeight: number,
): SwipeExitTransform {
  const width = Math.max(1, cardWidth);
  const height = Math.max(1, cardHeight);
  const extra = Math.min(140, Math.max(0, speed) * 140);
  const rotate = swipeRotation(dx, width);

  if (direction === 'right') {
    return { x: width * 1.35 + extra, y: 0, rotate: 20 };
  }
  if (direction === 'left') {
    return { x: -width * 1.35 - extra, y: 0, rotate: -20 };
  }
  if (direction === 'up') {
    return { x: 0, y: -height * 1.25 - extra, rotate };
  }
  return { x: 0, y: height * 1.25 + extra, rotate };
}
