import { computed, ref } from 'vue';

export interface CardSelectable {
  card: { id: string };
}

export interface CardSelectionOptions<T extends CardSelectable> {
  /** 当前可参与“顺选/随机”的候选池 */
  items: () => readonly T[];
  /** 本次最多还能选多少张 */
  limit: () => number;
  /** 已经不可再选的卡片（例如已在学习卡池中） */
  unavailable?: (item: T) => boolean;
  /** 是否允许超出上限（选卡页允许先超选，再确认时提示） */
  allowOverLimit?: boolean;
  /** 交互是否可用（例如提交中/加载中） */
  enabled?: () => boolean;
  onOverLimit?: () => void;
  onEmpty?: () => void;
}

/**
 * 技能选卡页与复习选卡页共用的多选状态：
 * 手动勾选、分组全选、顺选/随机补位、上限处理。
 */
export function useCardSelection<T extends CardSelectable>(
  options: CardSelectionOptions<T>,
) {
  const selectedIds = ref<string[]>([]);
  const autoIds = ref<string[]>([]);
  const openGroups = ref<Record<string, boolean>>({});

  const selectedSet = computed(() => new Set(selectedIds.value));
  const selectedCount = computed(() => selectedIds.value.length);
  const manualIds = computed(() => {
    const auto = new Set(autoIds.value);
    return selectedIds.value.filter((id) => !auto.has(id));
  });

  function isChosenId(id: string): boolean {
    return selectedSet.value.has(id);
  }

  function isChosenItem(item: T): boolean {
    return isChosenId(item.card.id);
  }

  function isUnavailable(item: T): boolean {
    return options.unavailable?.(item) ?? false;
  }

  function enabled(): boolean {
    return options.enabled?.() ?? true;
  }

  function groupOpen(key: string): boolean {
    return openGroups.value[key] ?? true;
  }

  function toggleGroup(key: string): void {
    openGroups.value = {
      ...openGroups.value,
      [key]: !groupOpen(key),
    };
  }

  function removeAuto(ids: readonly string[]): void {
    const drop = new Set(ids);
    autoIds.value = autoIds.value.filter((id) => !drop.has(id));
  }

  function toggleId(id: string): void {
    if (!enabled()) return;
    const index = selectedIds.value.indexOf(id);
    if (index >= 0) {
      selectedIds.value.splice(index, 1);
      removeAuto([id]);
      return;
    }
    if (!options.allowOverLimit && selectedCount.value >= options.limit()) {
      options.onOverLimit?.();
      return;
    }
    selectedIds.value.push(id);
  }

  function toggleItem(item: T): void {
    if (isUnavailable(item)) return;
    toggleId(item.card.id);
  }

  function toggleGroupItems(items: readonly T[]): void {
    if (!enabled()) return;
    const selectable = items.filter((item) => !isUnavailable(item));
    if (selectable.length === 0) return;

    const ids = selectable.map((item) => item.card.id);
    if (selectable.every((item) => isChosenItem(item))) {
      selectedIds.value = selectedIds.value.filter((id) => !ids.includes(id));
      removeAuto(ids);
      return;
    }

    const missing = ids.filter((id) => !selectedSet.value.has(id));
    if (!options.allowOverLimit) {
      const room = options.limit() - selectedCount.value;
      if (missing.length > room) {
        options.onOverLimit?.();
        return;
      }
    }
    selectedIds.value = [...selectedIds.value, ...missing];
  }

  /** 顺选/随机补位；返回是否成功选中。 */
  function fill(mode: 'order' | 'random'): boolean {
    if (!enabled()) return false;
    const manual = manualIds.value;
    const manualSet = new Set(manual);
    const pool = options
      .items()
      .filter((item) => !isUnavailable(item) && !manualSet.has(item.card.id));
    if (pool.length === 0) {
      options.onEmpty?.();
      return false;
    }

    const room = Math.max(options.limit() - manual.length, 0);
    const base = options.allowOverLimit
      ? Math.max(room > 0 ? room : autoIds.value.length, 1)
      : room > 0
        ? room
        : autoIds.value.length;
    const desired = Math.min(base, pool.length);
    if (desired <= 0) {
      options.onOverLimit?.();
      return false;
    }

    let picks: string[];
    if (mode === 'random') {
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const left = shuffled[i];
        const right = shuffled[j];
        if (left && right) {
          shuffled[i] = right;
          shuffled[j] = left;
        }
      }
      picks = shuffled.slice(0, desired).map((item) => item.card.id);
    } else {
      picks = pool.slice(0, desired).map((item) => item.card.id);
    }

    autoIds.value = picks;
    selectedIds.value = [...manual, ...picks];
    return true;
  }

  function clear(): void {
    selectedIds.value = [];
    autoIds.value = [];
  }

  return {
    selectedIds,
    selectedSet,
    selectedCount,
    manualIds,
    autoIds,
    openGroups,
    groupOpen,
    toggleGroup,
    removeAuto,
    isChosenId,
    isChosenItem,
    toggleId,
    toggleItem,
    toggleGroupItems,
    fill,
    clear,
  };
}
