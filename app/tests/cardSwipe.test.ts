import { describe, expect, it } from 'vitest';
import {
  SWIPE_MAX_ROTATION,
  actionForSwipe,
  decideSwipeDirection,
  swipeDistance,
  swipeExitTransform,
  swipePassed,
  swipeProgress,
  swipeRotation,
  verticalSwipeAllowed,
} from '../src/composables/cardSwipe';

describe('card swipe direction', () => {
  it('只认一个主轴：横向、纵向和斜向', () => {
    expect(decideSwipeDirection(120, 12)).toBe('right');
    expect(decideSwipeDirection(-120, 12)).toBe('left');
    expect(decideSwipeDirection(12, -120)).toBe('up');
    expect(decideSwipeDirection(12, 120)).toBe('down');
    expect(decideSwipeDirection(60, 60)).toBe('');
    expect(decideSwipeDirection(0, 0)).toBe('');
  });

  it('横向优先：明显偏横的斜滑仍然判定为左右', () => {
    expect(decideSwipeDirection(120, 100)).toBe('right');
    expect(decideSwipeDirection(-120, 100)).toBe('left');
  });
});

describe('card swipe threshold', () => {
  it('位移超过阈值直接通过', () => {
    expect(swipePassed(106, 0, 0)).toBe(true);
    expect(swipePassed(0, -106, 0)).toBe(true);
  });

  it('位移不足但甩得够快也通过', () => {
    expect(swipePassed(40, 0, 0.5)).toBe(true);
    expect(swipePassed(0, -40, 0.5)).toBe(true);
  });

  it('速度够快但位移太小时不通过，避免轻点误触', () => {
    expect(swipePassed(20, 0, 0.9)).toBe(false);
    expect(swipePassed(0, 20, 0.9)).toBe(false);
  });

  it('距离和阈值都按合位移计算', () => {
    expect(swipeDistance(30, 40)).toBe(50);
    expect(swipeProgress(30, 40)).toBeCloseTo(50 / 105, 5);
    expect(swipeProgress(300, 400)).toBe(1);
  });
});

describe('card swipe rotation', () => {
  it('横向位移映射到倾斜角并封顶', () => {
    expect(swipeRotation(0, 300)).toBe(0);
    expect(swipeRotation(75, 300)).toBe(5);
    expect(swipeRotation(300, 300)).toBe(SWIPE_MAX_ROTATION);
    expect(swipeRotation(-300, 300)).toBe(-SWIPE_MAX_ROTATION);
  });

  it('卡片宽度异常时不产生 Infinity', () => {
    expect(swipeRotation(100, 0)).toBe(SWIPE_MAX_ROTATION);
  });
});

describe('card swipe action mapping', () => {
  it('未揭晓只允许下滑跳过', () => {
    expect(actionForSwipe('right', false)).toBe('');
    expect(actionForSwipe('left', false)).toBe('');
    expect(actionForSwipe('up', false)).toBe('');
    expect(actionForSwipe('down', false)).toBe('skip');
    expect(actionForSwipe('', false)).toBe('');
  });

  it('已揭晓映射到三档评分和跳过', () => {
    expect(actionForSwipe('right', true)).toBe('good');
    expect(actionForSwipe('left', true)).toBe('again');
    expect(actionForSwipe('up', true)).toBe('hard');
    expect(actionForSwipe('down', true)).toBe('skip');
  });
});

describe('vertical swipe gate', () => {
  it('滚到底才允许上滑评分', () => {
    expect(verticalSwipeAllowed('up', 0, 120)).toBe(false);
    expect(verticalSwipeAllowed('up', 60, 120)).toBe(false);
    expect(verticalSwipeAllowed('up', 120, 120)).toBe(true);
  });

  it('滚到顶才允许下滑跳过', () => {
    expect(verticalSwipeAllowed('down', 0, 120)).toBe(true);
    expect(verticalSwipeAllowed('down', 60, 120)).toBe(false);
    expect(verticalSwipeAllowed('down', 120, 120)).toBe(false);
  });

  it('内容不需要滚动时上下都可以触发', () => {
    expect(verticalSwipeAllowed('up', 0, 0)).toBe(true);
    expect(verticalSwipeAllowed('down', 0, 0)).toBe(true);
    expect(verticalSwipeAllowed('up', 0, 2)).toBe(true);
  });

  it('内容高度未知时先不接管纵向手势', () => {
    expect(verticalSwipeAllowed('up', 0, -1)).toBe(false);
    expect(verticalSwipeAllowed('down', 0, -1)).toBe(false);
    expect(verticalSwipeAllowed('left', 0, -1)).toBe(true);
  });

  it('横向手势不受滚动位置限制', () => {
    expect(verticalSwipeAllowed('left', 50, 120)).toBe(true);
    expect(verticalSwipeAllowed('right', 50, 120)).toBe(true);
    expect(verticalSwipeAllowed('', 50, 120)).toBe(true);
  });
});

describe('card swipe exit transform', () => {
  it('左右飞出带上速度加成和反向倾斜', () => {
    expect(swipeExitTransform('right', 80, 0, 300, 400)).toEqual({
      x: 405,
      y: 0,
      rotate: 20,
    });
    expect(swipeExitTransform('left', -80, 0, 300, 400)).toEqual({
      x: -405,
      y: 0,
      rotate: -20,
    });
    const fast = swipeExitTransform('right', 80, 1, 300, 400);
    expect(fast.x).toBe(405 + 140);
  });

  it('上下飞出带速度加成', () => {
    expect(swipeExitTransform('up', 0, 0, 300, 400).y).toBe(-500);
    expect(swipeExitTransform('down', 0, 0, 300, 400).y).toBe(500);
    expect(swipeExitTransform('up', 0, 2, 300, 400).y).toBe(-640);
  });

  it('卡片尺寸为 0 时仍返回有限数值', () => {
    const result = swipeExitTransform('right', 10, 0, 0, 0);
    expect(Number.isFinite(result.x)).toBe(true);
    expect(Number.isFinite(result.y)).toBe(true);
    expect(Number.isFinite(result.rotate)).toBe(true);
  });
});
