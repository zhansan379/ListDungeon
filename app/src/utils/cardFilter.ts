export type CardFilterKey =
  | 'all'
  | 'new'
  | 'due'
  | 'weak'
  | 'mastered'
  | 'favorite';

export interface FilterableCard {
  card: {
    front: string;
    back: string;
    is_favorite: number;
  };
  state: {
    review_count: number;
    due_at: number | null;
    skill_level: number;
  };
}

export function filterCards<T extends FilterableCard>(
  items: readonly T[],
  options: { query?: string; filter?: CardFilterKey; now: number },
): T[] {
  const query = (options.query ?? '').trim().toLowerCase();
  const filter = options.filter ?? 'all';

  return items.filter((item) => {
    if (
      query &&
      !item.card.front.toLowerCase().includes(query) &&
      !item.card.back.toLowerCase().includes(query)
    ) {
      return false;
    }

    switch (filter) {
      case 'new':
        return item.state.review_count === 0;
      case 'due':
        return (
          item.state.review_count > 0 &&
          item.state.due_at !== null &&
          item.state.due_at <= options.now
        );
      case 'weak':
        return item.state.skill_level <= 1;
      case 'mastered':
        return item.state.skill_level >= 3;
      case 'favorite':
        return item.card.is_favorite === 1;
      default:
        return true;
    }
  });
}
