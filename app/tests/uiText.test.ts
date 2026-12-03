import { describe, expect, it } from 'vitest';
import { textFor } from '@/domain/uiText';

describe('uiText', () => {
  it('普通模式默认隐藏经验，并使用中性命名', () => {
    const text = textFor('plain');
    expect(text.xpEnabled).toBe(false);
    expect(text.appTitle).toBe('待办任务Todo');
    expect(text.addTask).toBe('新建任务');
    expect(text.deck).toBe('卡组');
    expect(text.flashcard).toBe('卡片');
    expect(text.flow).toBe('延长专注');
    expect(text.doneToast(20)).toBe('已完成');
    expect(text.reviewedToast(4)).toBe('已记录');
    expect(text.deleteDeckMessage('示例', 3)).not.toContain('经验');
    expect(text.calendarInfo('12-03', 2, 1, 40)).toBe('12-03 · 3 项');
  });

  it('冒险模式保留原来的叙事与经验文案', () => {
    const text = textFor('adventure');
    expect(text.xpEnabled).toBe(true);
    expect(text.appTitle).toBe('冒险任务Todo');
    expect(text.addTask).toBe('接受委托');
    expect(text.deck).toBe('技能系');
    expect(text.flashcard).toBe('闪卡');
    expect(text.flow).toBe('心流');
    expect(text.doneToast(20)).toBe('+20 XP');
    expect(text.reviewedToast(4)).toBe('+4 XP');
    expect(text.deleteDeckMessage('示例', 3)).toContain('经验保留');
    expect(text.calendarInfo('12-03', 2, 1, 40)).toBe('12-03 · 40 XP');
    expect(text.copyName('示例')).toBe('示例 副本');
  });

  it('普通模式英文使用中性命名并隐藏经验', () => {
    const text = textFor('plain', 'en-US');
    expect(text.xpEnabled).toBe(false);
    expect(text.appTitle).toBe('Todo');
    expect(text.addTask).toBe('New task');
    expect(text.deck).toBe('Deck');
    expect(text.flashcard).toBe('Card');
    expect(text.flow).toBe('Extended focus');
    expect(text.doneToast(20)).toBe('Done');
    expect(text.reviewedToast(4)).toBe('Recorded');
    expect(text.deleteDeckMessage('Sample', 3)).not.toContain('XP');
    expect(text.calendarInfo('12-03', 2, 1, 40)).toBe('12-03 · 3 items');
  });

  it('冒险模式英文保留经验与叙事', () => {
    const text = textFor('adventure', 'en-US');
    expect(text.xpEnabled).toBe(true);
    expect(text.appTitle).toBe('Quest Log');
    expect(text.addTask).toBe('Accept quest');
    expect(text.deck).toBe('Skill deck');
    expect(text.flashcard).toBe('Flashcard');
    expect(text.flow).toBe('Flow');
    expect(text.doneToast(20)).toBe('+20 XP');
    expect(text.reviewedToast(4)).toBe('+4 XP');
    expect(text.deleteDeckMessage('Sample', 3)).toContain('XP are kept');
    expect(text.calendarInfo('12-03', 2, 1, 40)).toBe('12-03 · 40 XP');
    expect(text.copyName('Sample')).toBe('Sample copy');
  });
});
