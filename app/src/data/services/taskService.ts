import type { TaskRow, TaskStepRow } from '../rows';
import type { AppDatabase } from '../sqlite/appDatabase';

export interface TaskListItem extends TaskRow {
  steps: TaskStepRow[];
  stepCount: number;
  stepDone: number;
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

    return tasks.map((task) => {
      const list = stepMap.get(task.id) ?? [];
      return {
        ...task,
        steps: list,
        stepCount: list.length,
        stepDone: list.filter((step) => step.done === 1).length,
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

    return {
      ...task,
      steps,
      stepCount: steps.length,
      stepDone: steps.filter((step) => step.done === 1).length,
    };
  });
}
