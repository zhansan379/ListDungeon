import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useTabNavStore } from '../src/stores/tabNav';

let switchTab: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
  setActivePinia(createPinia());
  switchTab = vi.fn();
  (globalThis as unknown as { uni: unknown }).uni = {
    switchTab,
    reLaunch: vi.fn(),
  };
});

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as { uni?: unknown }).uni;
});

describe('tabNav', () => {
  it('navigates immediately instead of waiting for the slide animation', () => {
    const store = useTabNavStore();

    store.go('skill');

    expect(switchTab).toHaveBeenCalledTimes(1);
    expect(switchTab.mock.calls[0]?.[0]).toMatchObject({
      url: '/pages/skill/index',
    });
    expect(store.activeKey).toBe('skill');
  });

  it('animates the indicator on the destination page', () => {
    const store = useTabNavStore();

    store.go('skill');
    const switched = store.show('skill');

    expect(switched).toBe(true);
    expect(store.indicatorIndex).toBe(0);

    vi.advanceTimersByTime(16);
    expect(store.indicatorIndex).toBeGreaterThan(0);
    expect(store.moving).toBe(true);

    vi.advanceTimersByTime(400);
    expect(store.indicatorIndex).toBe(1);
    expect(store.moving).toBe(false);
  });

  it('reports a tab switch only within the switch window', () => {
    const store = useTabNavStore();

    store.go('skill');
    expect(store.show('skill')).toBe(true);

    vi.advanceTimersByTime(2_100);
    expect(store.show('skill')).toBe(false);
  });

  it('ignores repeated taps on the active tab', () => {
    const store = useTabNavStore();

    store.go('skill');
    store.go('skill');
    expect(switchTab).toHaveBeenCalledTimes(1);

    store.go('growth');
    expect(switchTab).toHaveBeenCalledTimes(2);
  });

  it('retargets a running animation without jumping', () => {
    const store = useTabNavStore();

    store.go('skill');
    store.show('skill');
    vi.advanceTimersByTime(100);
    const mid = store.indicatorIndex;
    expect(mid).toBeGreaterThan(0);

    store.show('growth');
    expect(store.indicatorIndex).toBeGreaterThanOrEqual(mid);

    vi.advanceTimersByTime(400);
    expect(store.indicatorIndex).toBe(2);
    expect(store.moving).toBe(false);
  });

  it('adds the notes tab only after notes are enabled', () => {
    (globalThis as unknown as { uni: Record<string, unknown> }).uni = {
      ...(globalThis as unknown as { uni: Record<string, unknown> }).uni,
      getStorageSync: () => '1',
    };
    const store = useTabNavStore();

    expect(store.tabs.map((tab) => tab.key)).toEqual([
      'quest',
      'skill',
      'note',
      'growth',
      'profile',
    ]);
    store.go('note');
    expect(switchTab).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/pages/note/index' }),
    );
    expect(store.activeKey).toBe('note');
  });
});
