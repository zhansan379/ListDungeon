import { describe, expect, it } from 'vitest';
import { createTask } from '../src/data/commands/taskCommands';
import {
  clearTaskTagColor,
  deleteTaskTag,
  listTaskTags,
  renameTaskTag,
  setTaskTagColor,
} from '../src/data/services/tagService';
import { listTaskItems } from '../src/data/services/taskService';
import { autoTaskTagColor, parseTaskTags } from '../src/domain/taskMeta';
import { T0, ctxAt, openTestDb } from './helpers/testDb';

describe('task tags', () => {
  it('registers tag definitions when a task is created', async () => {
    const { db } = await openTestDb();
    await createTask(db, ctxAt(T0), { title: '学习', tags: ['阅读', '工作'] });

    const tags = await listTaskTags(db);
    expect(tags.map((item) => item.name)).toEqual(['工作', '阅读']);
    expect(tags.every((item) => item.count === 1)).toBe(true);
    // 没有手动配色时按名称稳定映射
    expect(tags[0]?.color).toBe(autoTaskTagColor('工作'));
  });

  it('stores a manual color and can fall back to auto', async () => {
    const { db } = await openTestDb();
    await createTask(db, ctxAt(T0), { title: '学习', tags: ['阅读'] });

    await setTaskTagColor(db, '阅读', 'blue');
    expect((await listTaskTags(db))[0]?.color).toBe('blue');

    await clearTaskTagColor(db, '阅读');
    expect((await listTaskTags(db))[0]?.color).toBe(autoTaskTagColor('阅读'));
  });

  it('renames a tag on every task and merges into an existing one', async () => {
    const { db } = await openTestDb();
    await createTask(db, ctxAt(T0), { title: 'A', tags: ['旧名', '工作'] });
    await createTask(db, ctxAt(T0), { title: 'B', tags: ['旧名'] });

    await renameTaskTag(db, '旧名', '新名');
    const items = await listTaskItems(db);
    expect(
      items.every((item) => !parseTaskTags(item.tags).includes('旧名')),
    ).toBe(true);
    expect(
      items.filter((item) => parseTaskTags(item.tags).includes('新名')),
    ).toHaveLength(2);

    // 合并到已有标签时不产生重复
    await renameTaskTag(db, '新名', '工作');
    const merged = await listTaskItems(db);
    expect(
      merged.every((item) => !parseTaskTags(item.tags).includes('新名')),
    ).toBe(true);
  });

  it('deletes a tag definition and removes it from tasks', async () => {
    const { db } = await openTestDb();
    await createTask(db, ctxAt(T0), { title: 'A', tags: ['阅读', '工作'] });

    const affected = await deleteTaskTag(db, '阅读');
    expect(affected).toBe(1);

    const items = await listTaskItems(db);
    expect(parseTaskTags(items[0]?.tags ?? '[]')).toEqual(['工作']);
    expect((await listTaskTags(db)).map((item) => item.name)).toEqual(['工作']);
  });
});
