import type { TaskRow, TaskStepRow } from '../rows';
import type { AppDatabase } from '../sqlite/appDatabase';
import { parseTaskTags } from '../../domain/taskMeta';

export interface TaskListItem extends TaskRow {
  steps: TaskStepRow[];
  stepCount: number;
  stepDone: number;
  /** 最近一次未撤销的完成时间；未完成或已撤销为 null */
  completed_at: number | null;
}

export interface TaskTagUsage {
  tag: string;
  count: number;
  /** 带该标签的任务最近一次写入时间 */
  lastUsedAt: number;
}

/** 统计现有任务的标签，按使用次数、最近使用时间排序，供编辑器快速选择。 */
export async function listTaskTagUsage(
  db: AppDatabase,
  limit = 8,
): Promise<TaskTagUsage[]> {
  const rows = await db.read((tx) =>
    tx.all<Pick<TaskRow, 'tags' | 'created_at' | 'updated_at'>>(
      'SELECT tags, created_at, updated_at FROM task WHERE deleted_at IS NULL',
    ),
  );

  const usage = new Map<string, TaskTagUsage>();
  for (const row of rows) {
    const usedAt = Math.max(
      Number(row.updated_at) || 0,
      Number(row.created_at) || 0,
    );
    for (const tag of parseTaskTags(row.tags)) {
      const item = usage.get(tag);
      if (item) {
        item.count += 1;
        item.lastUsedAt = Math.max(item.lastUsedAt, usedAt);
      } else {
        usage.set(tag, { tag, count: 1, lastUsedAt: usedAt });
      }
    }
  }

  return [...usage.values()]
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.lastUsedAt - a.lastUsedAt ||
        (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0),
    )
    .slice(0, Math.max(0, limit));
}

export async function listTaskItems(
  db: AppDatabase,
  status: 'open' | 'done' | 'all' = 'all',
): Promise<TaskListItem[]> {
  return db.read(async (tx) => {
    const where = status === 'all' ? '' : 'AND status = ?';
    const params = status === 'all' ? [] : [status];
    const tasks = await tx.all<TaskRow>(
      `SELECT * FROM task WHERE deleted_at IS NULL ${where}
       ORDER BY
         CASE status WHEN 'open' THEN 0 ELSE 1 END,
         CASE WHEN status = 'open' THEN sort_order ELSE 0 END ASC,
         CASE WHEN status = 'open' THEN created_at ELSE -updated_at END ASC,
         CASE WHEN status = 'open' THEN rowid ELSE -rowid END ASC`,
      params,
    );
    if (tasks.length === 0) return [];

    const ids = tasks.map((task) => task.id);
    const placeholders = ids.map(() => '?').join(',');
    const steps = await tx.all<TaskStepRow>(
      `SELECT * FROM task_step
       WHERE task_id IN (${placeholders}) AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`,
      ids,
    );

    const stepMap = new Map<string, TaskStepRow[]>();
    for (const step of steps) {
      const list = stepMap.get(step.task_id) ?? [];
      list.push(step);
      stepMap.set(step.task_id, list);
    }

    const completions = await tx.all<{
      task_id: string;
      completed_at: number;
    }>(
      `SELECT task_id, MAX(completed_at) AS completed_at
       FROM task_completion
       WHERE task_id IN (${placeholders}) AND reversed_at IS NULL
       GROUP BY task_id`,
      ids,
    );
    const completionMap = new Map(
      completions.map((row) => [row.task_id, Number(row.completed_at)]),
    );

    return tasks.map((task) => {
      const list = stepMap.get(task.id) ?? [];
      return {
        ...task,
        steps: list,
        stepCount: list.length,
        stepDone: list.filter((step) => step.done === 1).length,
        // 旧数据可能没有 completion 行，已完成任务退回更新时间
        completed_at:
          completionMap.get(task.id) ??
          (task.status === 'done' ? task.updated_at : null),
      };
    });
  });
}

export async function getTaskDetail(
  db: AppDatabase,
  taskId: string,
): Promise<TaskListItem | null> {
  return db.read(async (tx) => {
    const task = await tx.get<TaskRow>(
      'SELECT * FROM task WHERE id = ? AND deleted_at IS NULL',
      [taskId],
    );
    if (!task) return null;

    const steps = await tx.all<TaskStepRow>(
      `SELECT * FROM task_step
       WHERE task_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`,
      [taskId],
    );

    const completion = await tx.get<{ completed_at: number | null }>(
      `SELECT MAX(completed_at) AS completed_at
       FROM task_completion
       WHERE task_id = ? AND reversed_at IS NULL`,
      [taskId],
    );

    return {
      ...task,
      steps,
      stepCount: steps.length,
      stepDone: steps.filter((step) => step.done === 1).length,
      completed_at:
        completion?.completed_at ??
        (task.status === 'done' ? task.updated_at : null),
    };
  });
}
