import { ref } from 'vue';
import { getDatabase } from '@/platform/db';
import { autoTaskTagColor, type TaskTagColor } from '@/domain/taskMeta';
import { listTaskTags, type TaskTagView } from '@/data/services/tagService';

/**
 * 标签定义全局共享一份缓存：任务行、编辑器、标签管理页都直接读这里，
 * 改完颜色/名称后调用 reloadTaskTags。
 */
const definitions = ref<TaskTagView[]>([]);
const ready = ref(false);
/** 定义变化时递增，供 v-memo 这类手动记忆的地方重新渲染 */
const version = ref(0);
let pending: Promise<void> | null = null;

export function reloadTaskTags(): Promise<void> {
  if (pending) return pending;
  pending = (async () => {
    try {
      const database = await getDatabase();
      definitions.value = await listTaskTags(database);
      version.value += 1;
    } catch {
      // 数据库不可用时退回按名称自动配色，不影响任务展示
    } finally {
      ready.value = true;
      pending = null;
    }
  })();
  return pending;
}

export function colorOfTag(name: string): TaskTagColor {
  const match = definitions.value.find((item) => item.name === name);
  return match?.color ?? autoTaskTagColor(name);
}

export function useTaskTags() {
  if (!ready.value && !pending) void reloadTaskTags();
  return { tags: definitions, ready, version, colorOf: colorOfTag };
}
