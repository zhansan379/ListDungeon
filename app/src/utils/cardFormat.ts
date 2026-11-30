export interface DueState {
  review_count: number;
  due_at: number | null;
}

export function formatDueLabel(state: DueState, now: number): string {
  if (state.review_count === 0) return '新卡';
  if (state.due_at === null) return '未安排';

  const diff = state.due_at - now;
  if (diff <= 0) return '已到期';

  const minutes = Math.ceil(diff / 60_000);
  if (minutes < 60) return `${minutes} 分钟后`;

  const hours = Math.ceil(diff / 3_600_000);
  if (hours < 24) return `${hours} 小时后`;

  const days = Math.ceil(diff / 86_400_000);
  return days <= 1 ? '明天' : `${days} 天后`;
}

export function formatRating(value: string | null): string {
  if (value === 'good') return '认识';
  if (value === 'hard') return '模糊';
  if (value === 'again') return '忘记';
  return '未复习';
}
