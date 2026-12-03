import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { defaultMottos, useMottoStore } from '../src/stores/motto';

const STORAGE_KEY = 'listdungeon.mottos';
let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  setActivePinia(createPinia());
  (globalThis as unknown as { uni: unknown }).uni = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeStorageSync: (key: string) => {
      storage.delete(key);
    },
  };
});

afterEach(() => {
  delete (globalThis as { uni?: unknown }).uni;
});

describe('motto store', () => {
  it('starts from the built-in statements', () => {
    const store = useMottoStore();

    expect(store.items.map((item) => item.text)).toEqual(defaultMottos());
    expect(store.customized).toBe(false);
    expect(defaultMottos()).toContain(store.text);
  });

  it('adds, updates and removes statements with persistence', () => {
    const store = useMottoStore();

    expect(store.add('  今天也要继续。  ')).toBe(true);
    expect(store.items).toHaveLength(defaultMottos().length + 1);
    expect(store.items.at(-1)?.text).toBe('今天也要继续。');
    expect(JSON.parse(storage.get(STORAGE_KEY) ?? '[]')).toHaveLength(
      defaultMottos().length + 1,
    );

    const added = store.items.at(-1)!;
    expect(store.update(added.id, '今天继续做一件小事。')).toBe(true);
    expect(store.items.at(-1)?.text).toBe('今天继续做一件小事。');

    expect(store.remove(added.id)).toBe(true);
    expect(store.items).toHaveLength(defaultMottos().length);
    expect(store.customized).toBe(true);
  });

  it('rejects empty or duplicated statements', () => {
    const store = useMottoStore();

    expect(store.add('   ')).toBe(false);
    expect(store.add(defaultMottos()[0] as string)).toBe(false);

    const first = store.items[0]!;
    const second = store.items[1]!;
    expect(store.update(second.id, first.text)).toBe(false);
    expect(store.update(second.id, second.text)).toBe(true);
  });

  it('keeps at least one statement', () => {
    const store = useMottoStore();
    while (store.items.length > 1) {
      expect(store.remove(store.items[0]!.id)).toBe(true);
    }

    expect(store.remove(store.items[0]!.id)).toBe(false);
    expect(store.items).toHaveLength(1);
    expect(store.text).toBe(store.items[0]?.text);
  });

  it('rolls to a different statement when possible', () => {
    const store = useMottoStore();
    store.index = 0;

    for (let i = 0; i < 20; i += 1) {
      const before = store.index;
      store.roll();
      expect(store.index).not.toBe(before);
      expect(store.text).toBe(store.items[store.index]?.text);
    }
  });

  it('reads customized statements back from storage', () => {
    storage.set(
      STORAGE_KEY,
      JSON.stringify([
        { id: 'a', text: '第一句' },
        { id: 'b', text: '第二句' },
      ]),
    );
    setActivePinia(createPinia());

    const store = useMottoStore();

    expect(store.items.map((item) => item.text)).toEqual(['第一句', '第二句']);
    expect(store.customized).toBe(true);
  });

  it('falls back to defaults when stored data is unusable', () => {
    storage.set(STORAGE_KEY, '{not json');
    const store = useMottoStore();
    expect(store.items.map((item) => item.text)).toEqual(defaultMottos());

    storage.set(STORAGE_KEY, JSON.stringify([{ id: '', text: '  ' }]));
    setActivePinia(createPinia());
    const next = useMottoStore();
    expect(next.items.map((item) => item.text)).toEqual(defaultMottos());
    expect(next.customized).toBe(false);
  });

  it('restores defaults and clears storage', () => {
    const store = useMottoStore();
    store.add('额外一句');
    store.reset();

    expect(store.items.map((item) => item.text)).toEqual(defaultMottos());
    expect(store.customized).toBe(false);
    expect(storage.has(STORAGE_KEY)).toBe(false);
  });
});
