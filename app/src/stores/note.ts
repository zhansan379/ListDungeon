import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import type { NoteGroupRow, NoteRow } from '@/data/rows';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import {
  createNote as createNoteRow,
  createNoteGroup as createNoteGroupRow,
  deleteNote as deleteNoteRow,
  deleteNoteGroup as deleteNoteGroupRow,
  listNoteGroups,
  listNotes,
  renameNoteGroup as renameNoteGroupRow,
  setNotePlacements,
  setNoteSortOrders,
  updateNote,
  type NotePlacement,
  type NotePlacementUpdate,
} from '@/data/services/noteService';
import { defaultNoteColor, isNoteColor, type NoteColor } from '@/domain/note';
import { getDatabase } from '@/platform/db';
import { messageOf } from '@/utils/error';

const NOTES_ENABLED_KEY = 'listdungeon.notesEnabled';
const SAVE_DELAY = 500;

function readEnabled(): boolean {
  try {
    return uni.getStorageSync(NOTES_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

export const useNoteStore = defineStore('note', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const enabled = ref(readEnabled());
  const notes = ref<NoteRow[]>([]);
  const groups = ref<NoteGroupRow[]>([]);
  const activeNoteId = ref<string | null>(null);
  const loading = ref(false);
  const error = ref('');

  const pending = new Map<string, string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let flushChain: Promise<void> = Promise.resolve();

  const activeNote = computed(
    () => notes.value.find((note) => note.id === activeNoteId.value) ?? null,
  );

  const noteCount = computed(() => notes.value.length);

  const groupCounts = computed(() => {
    const counts = new Map<string | null, number>();
    for (const note of notes.value) {
      counts.set(note.group_id, (counts.get(note.group_id) ?? 0) + 1);
    }
    return counts;
  });

  function setEnabled(value: boolean): void {
    enabled.value = value;
    try {
      uni.setStorageSync(NOTES_ENABLED_KEY, value ? '1' : '0');
    } catch {
      // 存储不可用时只影响下次启动的默认值
    }
  }

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) db.value = await getDatabase();
    return db.value;
  }

  async function load(): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      const database = await ensureDb();
      const [nextNotes, nextGroups] = await Promise.all([
        listNotes(database),
        listNoteGroups(database),
      ]);
      notes.value = nextNotes;
      groups.value = nextGroups;
      if (
        activeNoteId.value &&
        !nextNotes.some((note) => note.id === activeNoteId.value)
      ) {
        activeNoteId.value = nextNotes[0]?.id ?? null;
      }
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  async function flush(): Promise<void> {
    if (pending.size === 0) return flushChain;
    const entries = Array.from(pending.entries());
    pending.clear();
    flushChain = flushChain.then(async () => {
      const database = await ensureDb();
      const now = Date.now();
      for (const [id, content] of entries) {
        await updateNote(database, id, { content }, now);
        const row = notes.value.find((note) => note.id === id);
        if (row) {
          row.updated_at = now;
          row.sync_at = now;
        }
      }
    });
    return flushChain;
  }

  function setContent(id: string, content: string): void {
    const row = notes.value.find((note) => note.id === id);
    if (row && row.content === content) return;
    if (row) row.content = content;
    pending.set(id, content);
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void flush().catch((errorValue) => {
          error.value = messageOf(errorValue);
        });
      }, SAVE_DELAY),
    );
  }

  async function flushNote(id: string): Promise<void> {
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
    await flush();
  }

  function selectNote(id: string | null): void {
    activeNoteId.value = id;
  }

  function nextZIndex(groupId: string | null): number {
    let max = 0;
    for (const note of notes.value) {
      if (note.group_id === groupId && note.z_index > max) max = note.z_index;
    }
    return max + 1;
  }

  async function createNote(
    groupId: string | null = null,
    placement?: { x: number; y: number },
  ): Promise<NoteRow | null> {
    try {
      const database = await ensureDb();
      const row = await createNoteRow(
        database,
        groupId,
        defaultNoteColor(),
        Date.now(),
        {
          pos_x: placement ? Math.round(placement.x) : null,
          pos_y: placement ? Math.round(placement.y) : null,
          z_index: nextZIndex(groupId),
        },
      );
      notes.value = [row, ...notes.value];
      activeNoteId.value = row.id;
      return row;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return null;
    }
  }

  async function setColor(id: string, color: NoteColor): Promise<void> {
    const row = notes.value.find((note) => note.id === id);
    if (!row || row.color === color) return;
    row.color = color;
    try {
      await updateNote(await ensureDb(), id, { color });
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  async function moveNoteGroup(
    id: string,
    groupId: string | null,
  ): Promise<void> {
    const row = notes.value.find((note) => note.id === id);
    if (!row || row.group_id === groupId) return;
    row.group_id = groupId;
    try {
      await updateNote(await ensureDb(), id, { group_id: groupId });
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  async function reorderNotes(
    orders: Array<{ id: string; sort_order: number }>,
  ): Promise<void> {
    if (orders.length === 0) return;
    try {
      await setNoteSortOrders(await ensureDb(), orders);
      const next = new Map(
        orders.map((item) => [item.id, item.sort_order] as const),
      );
      for (const note of notes.value) {
        const order = next.get(note.id);
        if (order !== undefined) note.sort_order = order;
      }
      notes.value = [...notes.value].sort(
        (a, b) =>
          a.sort_order - b.sort_order ||
          b.updated_at - a.updated_at ||
          b.created_at - a.created_at ||
          b.id.localeCompare(a.id),
      );
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  async function persistPlacements(
    updates: NotePlacementUpdate[],
  ): Promise<void> {
    if (updates.length === 0) return;
    try {
      await setNotePlacements(await ensureDb(), updates);
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  async function setNotePlacement(
    id: string,
    patch: NotePlacement,
  ): Promise<void> {
    const row = notes.value.find((note) => note.id === id);
    if (!row) return;
    if (patch.pos_x !== undefined) row.pos_x = patch.pos_x;
    if (patch.pos_y !== undefined) row.pos_y = patch.pos_y;
    if (patch.z_index !== undefined) row.z_index = patch.z_index;
    await persistPlacements([{ id, ...patch }]);
  }

  async function placeNotes(
    items: Array<{ id: string; x: number; y: number }>,
  ): Promise<void> {
    const updates: NotePlacementUpdate[] = [];
    for (const item of items) {
      const row = notes.value.find((note) => note.id === item.id);
      if (!row) continue;
      const x = Math.round(item.x);
      const y = Math.round(item.y);
      row.pos_x = x;
      row.pos_y = y;
      updates.push({ id: item.id, pos_x: x, pos_y: y });
    }
    await persistPlacements(updates);
  }

  async function bringNoteToFront(id: string): Promise<void> {
    const row = notes.value.find((note) => note.id === id);
    if (!row) return;
    let max = Number.NEGATIVE_INFINITY;
    for (const note of notes.value) {
      if (note.id !== id && note.group_id === row.group_id) {
        max = Math.max(max, note.z_index);
      }
    }
    if (max === Number.NEGATIVE_INFINITY || row.z_index > max) return;
    await setNotePlacement(id, { z_index: max + 1 });
  }

  async function sendNoteToBack(id: string): Promise<void> {
    const row = notes.value.find((note) => note.id === id);
    if (!row) return;
    let min = Number.POSITIVE_INFINITY;
    for (const note of notes.value) {
      if (note.id !== id && note.group_id === row.group_id) {
        min = Math.min(min, note.z_index);
      }
    }
    if (min === Number.POSITIVE_INFINITY || row.z_index < min) return;
    await setNotePlacement(id, { z_index: min - 1 });
  }

  async function removeNote(id: string): Promise<void> {
    try {
      const timer = timers.get(id);
      if (timer) {
        clearTimeout(timer);
        timers.delete(id);
      }
      pending.delete(id);
      await deleteNoteRow(await ensureDb(), id);
      notes.value = notes.value.filter((note) => note.id !== id);
      if (activeNoteId.value === id) {
        activeNoteId.value = notes.value[0]?.id ?? null;
      }
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  async function createGroup(name: string): Promise<NoteGroupRow | null> {
    try {
      const row = await createNoteGroupRow(await ensureDb(), name);
      groups.value = [...groups.value, row];
      return row;
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      return null;
    }
  }

  async function renameGroup(id: string, name: string): Promise<void> {
    try {
      await renameNoteGroupRow(await ensureDb(), id, name);
      const row = groups.value.find((group) => group.id === id);
      if (row) row.name = name.trim();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  async function removeGroup(id: string): Promise<void> {
    try {
      await deleteNoteGroupRow(await ensureDb(), id);
      groups.value = groups.value.filter((group) => group.id !== id);
      for (const note of notes.value) {
        if (note.group_id === id) note.group_id = null;
      }
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    }
  }

  function normalizeColor(value: string): NoteColor {
    return isNoteColor(value) ? value : defaultNoteColor();
  }

  return {
    enabled,
    notes,
    groups,
    activeNoteId,
    activeNote,
    noteCount,
    groupCounts,
    loading,
    error,
    setEnabled,
    load,
    flush,
    flushNote,
    setContent,
    selectNote,
    createNote,
    setColor,
    moveNoteGroup,
    reorderNotes,
    setNotePlacement,
    placeNotes,
    bringNoteToFront,
    sendNoteToBack,
    removeNote,
    createGroup,
    renameGroup,
    removeGroup,
    normalizeColor,
  };
});
