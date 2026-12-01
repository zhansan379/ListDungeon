import { describe, expect, it } from 'vitest';
import { useCardSelection } from '../src/composables/useCardSelection';

function card(id: string) {
  return { card: { id } };
}

describe('选卡顺序', () => {
  it('顺选从列表最前面开始补位，跨章节往后取', () => {
    // 学习页传入的是按章节分组后的扁平顺序：a 章 2 张、b 章 2 张
    const items = [card('a1'), card('a2'), card('b1'), card('b2')];
    const selection = useCardSelection({
      items: () => items,
      limit: () => 3,
    });

    expect(selection.fill('order')).toBe(true);
    expect(selection.selectedIds.value).toEqual(['a1', 'a2', 'b1']);
  });

  it('手动勾选的卡片保留，自动补位只补剩余额度', () => {
    const items = [card('a1'), card('a2'), card('b1'), card('b2')];
    const selection = useCardSelection({
      items: () => items,
      limit: () => 3,
    });

    selection.toggleId('b2');
    expect(selection.fill('order')).toBe(true);
    expect(selection.selectedIds.value).toEqual(['b2', 'a1', 'a2']);
  });

  it('跳过已在学习卡池里的卡片', () => {
    const items = [card('a1'), card('a2'), card('b1')];
    const inPool = new Set(['a1']);
    const selection = useCardSelection({
      items: () => items,
      limit: () => 2,
      unavailable: (item) => inPool.has(item.card.id),
    });

    expect(selection.fill('order')).toBe(true);
    expect(selection.selectedIds.value).toEqual(['a2', 'b1']);
  });
});
