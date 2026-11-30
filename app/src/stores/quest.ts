import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { localDate } from '@/domain/time';
import type { Difficulty } from '@/domain/types';
import {
  completeTask,
  createTask,
  deleteTask as deleteTaskCommand,
  toggleTaskStep,
  undoTaskComplete,
  updateTask as updateTaskCommand,
  type UpdateTaskInput,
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
  const toast = ref<{ text: string } | null>(null);
  const levelUp = ref<{
    from: number;
    to: number;
    xp: number;
    source: string;
  } | null>(null);

  const openTasks = computed(() =>
    tasks.value.filter((task) => task.status !== 'done'),
  );
  const doneTasks = computed(() =>
    tasks.value.filter((task) => task.status === 'done'),
  );

  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  function showToast(text: string): void {
    toast.value = { text };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.value = null;
    }, 1600);
  }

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

  async function addTask(
    title: string,
    difficulty: Difficulty,
  ): Promise<boolean> {
    error.value = '';
    try {
      const database = await ensureDb();
      await createTask(database, makeCommandContext(), { title, difficulty });
      await refresh();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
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
          showToast('还没到下次时间');
        }
      }

      await refresh();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      busy.value = false;
    }
  }

  async function updateTask(input: UpdateTaskInput): Promise<boolean> {
    busy.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      await updateTaskCommand(database, makeCommandContext(), input);
      await refresh();
      return true;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return false;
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

  function clearToast(): void {
    toast.value = null;
  }

  return {
    tasks,
    openTasks,
    doneTasks,
    character,
    loading,
    busy,
    error,
    toast,
    levelUp,
    init,
    refresh,
    addTask,
    toggleTask,
    updateTask,
    removeTask,
    toggleStep,
    dismissLevelUp,
    clearToast,
  };
});
