import { parseTaskTags } from './taskMeta';

export interface TaskTagCount {
  tag: string;
  count: number;
}

function compareTagCount(a: TaskTagCount, b: TaskTagCount): number {
  return b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0);
}

/** 一次遍历得到标签使用次数，任务行筛选和统计共用。 */
export function countTaskTags(
  tasks: readonly { tags: string }[],
): TaskTagCount[] {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    for (const tag of parseTaskTags(task.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort(compareTagCount);
}
