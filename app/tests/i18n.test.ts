import { afterAll, describe, expect, it } from 'vitest';
import { setAppLocale, t } from '../src/i18n';
import { textFor } from '../src/domain/uiText';

afterAll(() => setAppLocale('zh-CN'));

describe('i18n', () => {
  it('switches messages between Chinese and English', () => {
    setAppLocale('zh-CN');
    expect(t('common.cancel')).toBe('取消');
    expect(t('settings.title')).toBe('设置');

    setAppLocale('en-US');
    expect(t('common.cancel')).toBe('Cancel');
    expect(t('settings.title')).toBe('Settings');
    expect(t('quest.index.todayChip', { count: 2 })).toBe('Today 2 items');
    expect(t('common.streak', { count: 3 })).toBe('3-day streak');
  });

  it('keeps uiText in sync with the active locale', () => {
    expect(textFor('plain', 'zh-CN').addTask).toBe('新建任务');
    expect(textFor('plain', 'en-US').addTask).toBe('New task');
    expect(textFor('adventure', 'en-US').appTitle).toBe('Quest Log');
  });

  it('renders literal braces in cloze tokens', () => {
    setAppLocale('en-US');
    const token = `{{${t('skill.cardEdit.clozeWord')}}}`;
    expect(token).toBe('{{blank}}');
    expect(t('skill.cardEdit.editorPlaceholder', { cloze: token })).toContain(
      '{{blank}}',
    );
  });
});
