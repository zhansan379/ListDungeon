import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { TaskListItem } from '@/data/services/taskService';
import { useUiModeStore } from '@/stores/uiMode';
import { confirmModal } from '@/utils/confirm';

export interface UseTaskActionsOptions {
  /** 删除任务后的落库动作 */
  remove: (task: TaskListItem) => Promise<unknown> | void;
  /** 默认删除确认文案 */
  deleteMessage?: (task: TaskListItem) => string;
}

/**
 * 任务列表页共用的编辑/删除/操作面板状态：
 * 待完成页与已完成档案页都不再各自维护 sheetTask/openEdit/askDelete。
 */
export function useTaskActions(options: UseTaskActionsOptions) {
  const ui = useUiModeStore();
  const { t } = useI18n();
  const sheetVisible = ref(false);
  const sheetTask = ref<TaskListItem | null>(null);

  function open(task: TaskListItem): void {
    sheetTask.value = task;
    sheetVisible.value = true;
  }

  function openEdit(task: TaskListItem): void {
    uni.navigateTo({
      url: `/pages/quest/editor?mode=edit&id=${task.id}`,
    });
  }

  function askDelete(task: TaskListItem): Promise<boolean> {
    return confirmModal({
      title: t('quest.index.deleteTask'),
      content:
        options.deleteMessage?.(task) ??
        t('quest.index.deleteTaskMessage', {
          title: task.title,
          record: ui.showXp ? t('common.xp') : t('common.records'),
        }),
      confirmText: t('common.delete'),
    });
  }

  async function remove(task: TaskListItem): Promise<void> {
    const confirmed = await askDelete(task);
    if (!confirmed) return;
    await options.remove(task);
  }

  /** 返回 true 表示 key 已被公共动作处理，页面可继续处理自定义动作。 */
  function select(key: string): boolean {
    const task = sheetTask.value;
    sheetVisible.value = false;
    if (!task) return true;
    if (key === 'edit') {
      openEdit(task);
      return true;
    }
    if (key === 'delete') {
      void remove(task);
      return true;
    }
    return false;
  }

  return {
    sheetVisible,
    sheetTask,
    open,
    openEdit,
    askDelete,
    remove,
    select,
  };
}
