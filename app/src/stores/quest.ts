import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { useToast } from '@/composables/useToast';
import { localDate } from '@/domain/time';
import {
  completeTask,
  deleteTask as deleteTaskCommand,
  reorderTasks as reorderTasksCommand,
  toggleTaskStep,
  undoTaskComplete,
} from '@/data/commands/taskCommands';
import { listTaskItems, type TaskListItem } from '@/data/services/taskService';
import type { TaskRow } from '@/data/rows';
import {
  emptyCharacter,
  readCharacter,
  type CharacterSnapshot,
} from '@/data/services/characterService';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { getDatabase } from '@/platform/db';
import { getTimeZone } from '@/platform/device';
import { syncReminders } from '@/platform/reminder';
import { makeCommandContext } from '@/platform/appContext';
import { messageOf } from '@/utils/error';

function todayString(): string {
  return localDate(Date.now(), getTimeZone());
}

export const useQuestStore = defineStore('quest', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const tasks = ref<TaskListItem[]>([]);
  const character = ref<CharacterSnapshot>(emptyCharacter(todayString()));
  const loading = ref(false);
  const busy = ref(false);
  const error = ref('');
  const { toast, showToast } = useToast();
  const levelUp = ref<{
    from: number;
    to: number;
    xp: number;
    source: string;
  } | null>(null);

  const openTasks = computed(() =>
    tasks.value.filter(
      (task) =>
        task.status !== 'done' &&
        !(
          task.due_at !== null &&
          task.due_at > Date.now() &&
          task.repeat_rule !== 'none' &&
          task.repeat_rule !== 'custom'
        ),
    ),
  );
  const futureTasks = computed(() =>
    tasks.value.filter(
      (task) =>
        task.status !== 'done' &&
        task.due_at !== null &&
        task.due_at > Date.now() &&
        task.repeat_rule !== 'none' &&
        task.repeat_rule !== 'custom',
    ),
  );
  const doneTasks = computed(() =>
    tasks.value.filter((task) => task.status === 'done'),
  );

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) {
      db.value = await getDatabase();
    }
    return db.value;
  }

  async function refresh(): Promise<void> {
    const database = await ensureDb();
    tasks.value = await listTaskItems(database, 'all');
    character.value = await readCharacter(database, todayString());
    void syncReminders(database).catch(() => {
      // 通知排程失败不影响页面数据
    });
  }

  async function init(): Promise<void> {
    if (loading.value) return;
    loading.value = true;
    error.value = '';
    try {
      await refresh();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  async function toggleTask(task: TaskRow): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    error.value = '';

    try {
      const database = await ensureDb();

      if (task.status === 'done') {
        const result = await undoTaskComplete(database, makeCommandContext(), {
          taskId: task.id,
        });
        if (result.status === 'reversed') {
          showToast(`经验已回退 ${Math.abs(result.xp)}`);
        }
      } else {
        const result = await completeTask(database, makeCommandContext(), {
          taskId: task.id,
        });
        if (result.status === 'completed') {
          showToast(`+${result.xp} XP`);
          if (result.levelAfter.level > result.levelBefore.level) {
            levelUp.value = {
              from: result.levelBefore.level,
              to: result.levelAfter.level,
              xp: result.xp,
              source: task.title,
            };
          }
        } else if (result.status === 'not_due') {
          showToast('这一期还没到期');
        }
      }

      await refresh();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      busy.value = false;
    }
  }

  async function removeTask(taskId: string): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await deleteTaskCommand(database, makeCommandContext(), taskId);
      await refresh();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function reorder(orderedIds: string[]): Promise<void> {
    // 排序不置 busy：否则所有任务行会因 is-busy 一起变暗，松手时闪一下
    error.value = '';
    try {
      const database = await ensureDb();
      await reorderTasksCommand(database, makeCommandContext(), orderedIds);
      await refresh();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  /**
   * 置顶：把任务挪到待完成列表最前。
   * 列表顺序本来就由 sort_order 决定，置顶只是重排一次，不额外加标记，
   * 之后想改回来拖拽就行。
   */
  async function pinTask(taskId: string): Promise<void> {
    const ordered = openTasks.value.map((task) => task.id);
    if (!ordered.includes(taskId)) return;
    if (ordered[0] === taskId) {
      showToast('已经在最前面');
      return;
    }
    await reorder([taskId, ...ordered.filter((id) => id !== taskId)]);
  }

  async function toggleStep(stepId: string): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await toggleTaskStep(database, makeCommandContext(), stepId);
      await refresh();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      busy.value = false;
    }
  }

  function dismissLevelUp(): void {
    levelUp.value = null;
  }

  return {
    tasks,
    openTasks,
    futureTasks,
    doneTasks,
    character,
    loading,
    busy,
    error,
    toast,
    levelUp,
    init,
    refresh,
    toggleTask,
    removeTask,
    reorder,
    pinTask,
    toggleStep,
    dismissLevelUp,
  };
});
