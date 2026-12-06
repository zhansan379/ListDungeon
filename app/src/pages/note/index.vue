<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import DragScrollLock from '@/components/DragScrollLock.vue';
import TabBar from '@/components/TabBar.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { useNoteDragReorder } from '@/composables/useNoteDragReorder';
import { useNoteStore } from '@/stores/note';
import { useTabNavStore } from '@/stores/tabNav';
import { usePageTheme } from '@/composables/usePageTheme';
import { NOTE_COLORS, noteColorSpec, type NoteColor } from '@/domain/note';
import { notePreviewInfo } from '@/utils/noteHtml';
import { confirmModal } from '@/utils/confirm';
import { messageOf } from '@/utils/error';
import type { NoteGroupRow, NoteRow } from '@/data/rows';

defineOptions({ name: 'NotePage' });

const UNGROUPED_KEY = '__ungrouped__';

interface NoteCardView {
  note: NoteRow;
  text: string;
  thumb: string | null;
  images: number;
  time: string;
  date: string;
}

interface NoteLane {
  key: string;
  id: string | null;
  name: string;
  cards: NoteCardView[];
}

const theme = usePageTheme();
const store = useNoteStore();
const tabNav = useTabNavStore();
const { notes, groups, enabled, loading, error } = storeToRefs(store);
const { t } = useI18n();

const focusedKey = ref<string | null>(null);
const cardSheet = ref(false);
const colorSheet = ref(false);
const moveSheet = ref(false);
const groupSheet = ref(false);
const menuNote = ref<NoteRow | null>(null);
const menuGroup = ref<NoteGroupRow | null>(null);
const groupDialog = ref<'' | 'create' | 'rename'>('');
const groupDraft = ref('');
const lastMenuAt = ref(0);
const busy = ref(false);

function formatTime(value: number): string {
  const date = new Date(value);
  const now = new Date();
  const pad = (part: number): string => String(part).padStart(2, '0');
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay
    ? `${pad(date.getHours())}:${pad(date.getMinutes())}`
    : `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDate(value: number): string {
  const date = new Date(value);
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function toCard(note: NoteRow): NoteCardView {
  const preview = notePreviewInfo(note.content, 160);
  return {
    note,
    text: preview.text,
    thumb: preview.thumb,
    images: preview.images,
    time: formatTime(note.updated_at),
    date: formatDate(note.updated_at),
  };
}

const lanes = computed<NoteLane[]>(() => {
  const groupIds = new Set(groups.value.map((group) => group.id));
  const buckets = new Map<string | null, NoteCardView[]>();
  for (const note of notes.value) {
    const groupId =
      note.group_id && groupIds.has(note.group_id) ? note.group_id : null;
    const bucket = buckets.get(groupId) ?? [];
    bucket.push(toCard(note));
    buckets.set(groupId, bucket);
  }

  const result: NoteLane[] = groups.value.map((group) => ({
    key: group.id,
    id: group.id,
    name: group.name,
    cards: buckets.get(group.id) ?? [],
  }));

  const ungrouped = buckets.get(null) ?? [];
  if (ungrouped.length > 0) {
    result.push({
      key: UNGROUPED_KEY,
      id: null,
      name: groups.value.length === 0 ? t('note.all') : t('note.ungrouped'),
      cards: ungrouped,
    });
  }
  return result;
});

const focusedLane = computed(
  () => lanes.value.find((lane) => lane.key === focusedKey.value) ?? null,
);

const colorItems = computed<ActionSheetItem[]>(() =>
  NOTE_COLORS.map((color) => ({
    key: color.id,
    label: t(`note.colorName.${color.id}`),
  })),
);

const moveItems = computed<ActionSheetItem[]>(() => {
  const items = groups.value.map((group) => ({
    key: group.id,
    label: group.name,
  }));
  items.push({ key: 'none', label: t('note.ungrouped') });
  return items;
});

const groupItems = computed<ActionSheetItem[]>(() => [
  { key: 'rename', label: t('note.groupRename') },
  { key: 'delete', label: t('note.groupDelete'), danger: true },
]);

const cardItems = computed<ActionSheetItem[]>(() => [
  { key: 'color', label: t('note.color') },
  { key: 'move', label: t('note.moveTo') },
  { key: 'delete', label: t('note.delete'), danger: true },
]);

function leaveNotes(): void {
  uni.switchTab({ url: '/pages/profile/index' });
}

function focusLane(lane: NoteLane): void {
  focusedKey.value = lane.key;
}

function leaveFocus(): void {
  focusedKey.value = null;
}

function openNote(note: NoteRow): void {
  if (Date.now() - lastMenuAt.value < 320) return;
  if (stripSuppressClick() || stackSuppressClick()) return;
  store.selectNote(note.id);
  uni.navigateTo({
    url: `/pages/note/editor?id=${encodeURIComponent(note.id)}`,
  });
}

async function newNote(groupId: string | null): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    const note = await store.createNote(groupId);
    if (note) {
      uni.navigateTo({
        url: `/pages/note/editor?id=${encodeURIComponent(note.id)}`,
      });
    }
  } finally {
    busy.value = false;
  }
}

function openCardMenu(note: NoteRow): void {
  lastMenuAt.value = Date.now();
  store.selectNote(note.id);
  menuNote.value = note;
  cardSheet.value = true;
}

function openGroupMenu(group: NoteGroupRow): void {
  menuGroup.value = group;
  groupSheet.value = true;
}

function openGroupMenuById(id: string | null): void {
  if (!id) return;
  const group = groups.value.find((item) => item.id === id);
  if (group) openGroupMenu(group);
}

function onCardSelect(key: string): void {
  const note = menuNote.value;
  cardSheet.value = false;
  if (!note) return;
  if (key === 'color') {
    colorSheet.value = true;
  } else if (key === 'move') {
    moveSheet.value = true;
  } else if (key === 'front') {
    void store.bringNoteToFront(note.id);
  } else if (key === 'back') {
    void store.sendNoteToBack(note.id);
  } else if (key === 'delete') {
    void removeNote(note);
  }
}

function onColorSelect(key: string): void {
  const note = menuNote.value;
  colorSheet.value = false;
  if (!note) return;
  void store.setColor(note.id, key as NoteColor);
}

function onMoveSelect(key: string): void {
  const note = menuNote.value;
  moveSheet.value = false;
  if (!note) return;
  void store.moveNoteGroup(note.id, key === 'none' ? null : key);
}

async function removeNote(note: NoteRow): Promise<void> {
  const confirmed = await confirmModal({
    title: t('note.deleteTitle'),
    content: t('note.deleteBody'),
    confirmText: t('common.delete'),
  });
  if (!confirmed) return;
  await store.flushNote(note.id);
  await store.removeNote(note.id);
}

function onGroupSelect(key: string): void {
  const group = menuGroup.value;
  groupSheet.value = false;
  if (!group) return;
  if (key === 'rename') {
    groupDraft.value = group.name;
    groupDialog.value = 'rename';
  } else if (key === 'delete') {
    void removeGroup(group);
  }
}

function openCreateGroup(): void {
  groupDraft.value = '';
  groupDialog.value = 'create';
}

async function removeGroup(group: NoteGroupRow): Promise<void> {
  const confirmed = await confirmModal({
    title: t('note.groupDeleteTitle', { name: group.name }),
    content: t('note.groupDeleteBody'),
    confirmText: t('common.delete'),
  });
  if (!confirmed) return;
  await store.removeGroup(group.id);
  if (focusedKey.value === group.id) focusedKey.value = null;
}

async function submitGroup(): Promise<void> {
  const name = groupDraft.value.trim();
  if (!name) return;
  if (groupDialog.value === 'create') {
    await store.createGroup(name);
    groupDialog.value = '';
  } else if (groupDialog.value === 'rename' && menuGroup.value) {
    await store.renameGroup(menuGroup.value.id, name);
    groupDialog.value = '';
  }
}

function laneOfNote(noteId: string): NoteLane | null {
  return (
    lanes.value.find((lane) =>
      lane.cards.some((card) => card.note.id === noteId),
    ) ?? null
  );
}

function noteColorStyle(note: NoteRow): Record<string, string> {
  const spec = noteColorSpec(note.color);
  return { backgroundColor: spec.bg, color: spec.ink };
}

const {
  draggingId: stripDragId,
  order: stripOrder,
  cardStyle: stripCardStyle,
  suppressClick: stripSuppressClick,
  onTouchStart: onStripTouchStart,
  onTouchMove: onStripTouchMove,
  onTouchEnd: onStripTouchEnd,
  onMouseDown: onStripMouseDown,
  armed: stripArmed,
} = useNoteDragReorder({
  ids: (noteId) => laneOfNote(noteId)?.cards.map((card) => card.note.id) ?? [],
  selector: (noteId) => {
    const lane = laneOfNote(noteId);
    return lane ? `[data-lane-key="${lane.key}"] .note-card[data-note-id]` : '';
  },
  commit: (orderedIds) =>
    store.reorderNotes(
      orderedIds.map((id, index) => ({ id, sort_order: index })),
    ),
});

/** 分组横排拖动时按临时顺序渲染。 */
const displayLanes = computed<NoteLane[]>(() => {
  const order = stripOrder.value;
  const draggedId = stripDragId.value;
  if (!order || !draggedId) return lanes.value;
  return lanes.value.map((lane) => {
    if (!lane.cards.some((card) => card.note.id === draggedId)) return lane;
    const byId = new Map(lane.cards.map((card) => [card.note.id, card]));
    const cards: NoteCardView[] = [];
    for (const id of order) {
      const card = byId.get(id);
      if (card) cards.push(card);
    }
    return { ...lane, cards };
  });
});

const {
  draggingId: stackDragId,
  order: stackOrder,
  rowStyle: stackCardStyle,
  suppressClick: stackSuppressClick,
  onTouchStart: onStackTouchStart,
  onTouchMove: onStackTouchMove,
  onTouchEnd: onStackTouchEnd,
  onMouseDown: onStackMouseDown,
  armed: stackArmed,
} = useDragReorder({
  rowSelector: '.note-stack .note-card[data-note-id]',
  ids: () => focusedLane.value?.cards.map((card) => card.note.id) ?? [],
  commit: (orderedIds) =>
    store.reorderNotes(
      orderedIds.map((id, index) => ({ id, sort_order: index })),
    ),
});

/** 点开分组后的堆叠列表。 */
const displayFocusCards = computed<NoteCardView[]>(() => {
  const lane = focusedLane.value;
  if (!lane) return [];
  const order = stackOrder.value;
  const draggedId = stackDragId.value;
  if (!order || !draggedId) return lane.cards;
  const byId = new Map(lane.cards.map((card) => [card.note.id, card]));
  const cards: NoteCardView[] = [];
  for (const id of order) {
    const card = byId.get(id);
    if (card) cards.push(card);
  }
  return cards;
});

onLoad(() => {
  if (!enabled.value) {
    uni.showToast({ title: t('note.disabled'), icon: 'none' });
    setTimeout(leaveNotes, 300);
  }
  void store.load();
});

onShow(() => {
  tabNav.show('note');
  void store.load();
});
</script>

<template>
  <view class="ld-page note-page has-tabbar" :class="theme.themeClass">
    <view class="note-head">
      <view class="note-title-row">
        <text class="ld-title note-title">
          {{ focusedLane ? focusedLane.name : t('note.title') }}
        </text>
        <text v-if="loading" class="note-sub">{{ t('common.loading') }}</text>
        <text v-else class="note-sub">{{
          focusedLane
            ? t('note.countInGroup', { count: focusedLane.cards.length })
            : t('note.countTotal', { count: notes.length })
        }}</text>
        <view class="note-head-actions">
          <view
            class="note-icon-btn"
            :aria-label="t('note.groupNew')"
            @click="openCreateGroup"
          >
            <ThemeIcon name="plus" glyph="＋" :size="17" tone="soft" />
          </view>
          <view
            class="note-icon-btn"
            :aria-label="t('note.new')"
            @click="newNote(focusedLane?.id ?? null)"
          >
            <ThemeIcon name="edit" glyph="✎" :size="17" tone="soft" />
          </view>
        </view>
      </view>
    </view>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
    </view>

    <view v-if="focusedLane" class="note-focus-bar">
      <view class="note-focus-left" @click="leaveFocus">
        <ThemeIcon name="arrow-left" glyph="‹" :size="15" tone="soft" />
        <text class="note-focus-back">{{ t('note.allGroups') }}</text>
      </view>
      <view class="note-focus-actions">
        <view class="note-focus-btn" @click="newNote(focusedLane.id)">
          <ThemeIcon name="plus" glyph="＋" :size="15" tone="soft" />
        </view>
        <view
          v-if="focusedLane.id"
          class="note-focus-btn"
          @click="openGroupMenuById(focusedLane.id)"
        >
          <ThemeIcon name="more" glyph="⋯" :size="15" tone="soft" />
        </view>
      </view>
    </view>

    <DragScrollLock :active="stripArmed || stackArmed" />

    <scroll-view
      :scroll-y="stripDragId === '' && stackDragId === ''"
      :show-scrollbar="false"
      class="note-scroll"
    >
      <view v-if="focusedLane" class="note-stack">
        <view
          v-for="card in displayFocusCards"
          :key="card.note.id"
          class="note-card note-card-stack"
          :class="{
            'is-active': card.note.id === store.activeNoteId,
            'is-dragging': stackDragId === card.note.id,
          }"
          :style="[noteColorStyle(card.note), stackCardStyle(card.note.id)]"
          :data-note-id="card.note.id"
          @click="openNote(card.note)"
          @touchstart="onStackTouchStart(card.note.id, $event)"
          @touchmove="onStackTouchMove($event)"
          @touchend="onStackTouchEnd"
          @touchcancel="onStackTouchEnd"
          @mousedown="onStackMouseDown(card.note.id, $event)"
        >
          <view class="note-card-body">
            <text v-if="card.text" class="note-card-text">{{ card.text }}</text>
            <image
              v-else-if="card.thumb"
              class="note-card-thumb"
              :src="card.thumb"
              mode="aspectFill"
            />
            <view v-else-if="card.images" class="note-card-image">
              <ThemeIcon name="image" glyph="▧" :size="16" tone="soft" />
              <text class="note-card-image-text">{{
                t('note.imagePreview')
              }}</text>
            </view>
            <text v-else class="note-card-text is-empty">{{
              t('note.empty')
            }}</text>
          </view>
          <view class="note-card-foot">
            <text class="note-card-time">{{ card.date }}</text>
            <view
              class="note-card-menu"
              :aria-label="t('note.cardMenu')"
              @click.stop="openCardMenu(card.note)"
              @touchstart.stop
              @mousedown.stop
            >
              <ThemeIcon name="more" glyph="⋯" :size="14" tone="soft" />
            </view>
          </view>
        </view>

        <view
          v-if="focusedLane.cards.length === 0"
          class="note-card note-card-add"
          @click="newNote(focusedLane.id)"
        >
          <ThemeIcon name="plus" glyph="＋" :size="20" tone="muted" />
        </view>
      </view>

      <template v-else>
        <view v-for="lane in displayLanes" :key="lane.key" class="note-group">
          <view class="note-group-head">
            <view class="note-group-title-wrap" @click="focusLane(lane)">
              <text class="note-group-title">{{ lane.name }}</text>
              <text class="note-group-count">{{ lane.cards.length }}</text>
            </view>
            <view class="note-group-rule" aria-hidden="true" />
            <view class="note-group-tools">
              <view
                class="note-group-tool"
                :aria-label="t('note.laneAdd', { name: lane.name })"
                @click.stop="newNote(lane.id)"
              >
                <ThemeIcon name="plus" glyph="＋" :size="15" tone="soft" />
              </view>
              <view
                v-if="lane.id"
                class="note-group-tool"
                :aria-label="t('note.laneMenu')"
                @click.stop="openGroupMenuById(lane.id)"
              >
                <ThemeIcon name="more" glyph="⋯" :size="15" tone="soft" />
              </view>
            </view>
          </view>

          <scroll-view
            :scroll-x="stripDragId === ''"
            :show-scrollbar="false"
            :data-lane-key="lane.key"
            class="note-strip"
          >
            <view class="note-strip-inner">
              <view
                v-for="card in lane.cards"
                :key="card.note.id"
                class="note-card"
                :class="{
                  'is-active': card.note.id === store.activeNoteId,
                  'is-dragging': stripDragId === card.note.id,
                }"
                :style="[
                  noteColorStyle(card.note),
                  stripCardStyle(card.note.id),
                ]"
                :data-note-id="card.note.id"
                @click="openNote(card.note)"
                @touchstart="onStripTouchStart(card.note.id, $event)"
                @touchmove="onStripTouchMove($event)"
                @touchend="onStripTouchEnd"
                @touchcancel="onStripTouchEnd"
                @mousedown="onStripMouseDown(card.note.id, $event)"
              >
                <text v-if="card.text" class="note-card-text">{{
                  card.text
                }}</text>
                <image
                  v-else-if="card.thumb"
                  class="note-card-thumb"
                  :src="card.thumb"
                  mode="aspectFill"
                />
                <view v-else-if="card.images" class="note-card-image">
                  <ThemeIcon name="image" glyph="▧" :size="16" tone="soft" />
                  <text class="note-card-image-text">{{
                    t('note.imagePreview')
                  }}</text>
                </view>
                <text v-else class="note-card-text is-empty">{{
                  t('note.empty')
                }}</text>
                <view class="note-card-foot">
                  <text class="note-card-time">{{ card.time }}</text>
                  <view
                    class="note-card-menu"
                    :aria-label="t('note.cardMenu')"
                    @click.stop="openCardMenu(card.note)"
                    @touchstart.stop
                    @mousedown.stop
                  >
                    <ThemeIcon name="more" glyph="⋯" :size="14" tone="soft" />
                  </view>
                </view>
              </view>

              <view
                v-if="lane.cards.length === 0"
                class="note-card note-card-add"
                @click="newNote(lane.id)"
              >
                <ThemeIcon name="plus" glyph="＋" :size="20" tone="muted" />
              </view>
            </view>
          </scroll-view>
        </view>
      </template>

      <view v-if="!loading && notes.length === 0" class="note-empty">
        <text class="note-empty-text">{{ t('note.emptyList') }}</text>
        <PixelButton @click="newNote(null)">
          <view class="note-empty-btn">
            <ThemeIcon name="plus" glyph="＋" :size="14" tone="current" />
            <text>{{ t('note.new') }}</text>
          </view>
        </PixelButton>
      </view>
      <view class="note-scroll-pad" />
    </scroll-view>

    <TabBar />

    <ActionSheet
      :visible="cardSheet"
      :title="t('note.title')"
      :items="cardItems"
      @select="onCardSelect"
      @close="cardSheet = false"
    />
    <ActionSheet
      :visible="colorSheet"
      :items="colorItems"
      :selected-key="menuNote?.color ?? ''"
      @select="onColorSelect"
      @close="colorSheet = false"
    />
    <ActionSheet
      :visible="moveSheet"
      :items="moveItems"
      :selected-key="menuNote?.group_id ?? 'none'"
      @select="onMoveSelect"
      @close="moveSheet = false"
    />
    <ActionSheet
      :visible="groupSheet"
      :items="groupItems"
      @select="onGroupSelect"
      @close="groupSheet = false"
    />

    <PixelModal
      :visible="groupDialog !== ''"
      :title="
        groupDialog === 'rename' ? t('note.groupRename') : t('note.groupNew')
      "
      @close="groupDialog = ''"
    >
      <PixelInput
        v-model="groupDraft"
        :placeholder="t('note.groupNamePlaceholder')"
        :maxlength="30"
        @confirm="submitGroup"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="groupDialog = ''">{{
          t('common.cancel')
        }}</PixelButton>
        <PixelButton :disabled="!groupDraft.trim()" @click="submitGroup">{{
          t('common.save')
        }}</PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.note-page {
  display: flex;
  flex-direction: column;
  height: 100vh;
  /* 顶部与其他 tab 页一致（全局 .ld-page 的 52px），底部由 .has-tabbar 留出 112px。 */
  padding: 52px 16px 112px;
  overflow: hidden;
  box-sizing: border-box;
}

.note-head {
  flex: none;
}

.note-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.note-icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
}

.note-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.note-title {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-sub {
  flex: none;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.note-head-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.note-scroll {
  flex: 1;
  min-height: 0;
  scrollbar-width: none;
}

.note-scroll::-webkit-scrollbar,
.note-scroll :deep(.uni-scroll-view)::-webkit-scrollbar,
.note-strip::-webkit-scrollbar,
.note-strip :deep(.uni-scroll-view)::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

.note-group {
  margin-bottom: 18px;
}

.note-group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 30px;
}

.note-group-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.note-group-rule {
  flex: 1;
  min-width: 12px;
  height: 1px;
  margin: 0 2px;
  background-color: var(--ld-line);
}

.note-group-title {
  max-width: 60vw;
  overflow: hidden;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  color: var(--ld-ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-group-count {
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.note-group-tools {
  display: flex;
  align-items: center;
  gap: 2px;
}

.note-group-tool {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
}

.note-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.note-strip {
  margin-top: 6px;
  white-space: nowrap;
  scrollbar-width: none;
}

.note-strip-inner {
  display: flex;
  gap: 10px;
  padding: 2px 2px 8px;
}

.note-card {
  position: relative;
  display: flex;
  flex: none;
  flex-direction: column;
  width: 154px;
  height: 136px;
  padding: 10px;
  overflow: hidden;
  border: 2px solid rgba(59, 58, 54, 0.16);
  border-radius: 2px;
  box-shadow: 0 3px 8px rgba(59, 58, 54, 0.1);
  transition:
    transform var(--ld-dur-tap) var(--ld-ease-feedback),
    box-shadow var(--ld-dur-feedback) var(--ld-ease-feedback);
}

/* 点进分组后的堆叠卡片：通栏、按内容高度展开。 */
.note-card-stack {
  width: 100%;
  height: auto;
  min-height: 76px;
  padding: 12px 14px;
}

.note-card:active {
  box-shadow: 0 1px 4px rgba(59, 58, 54, 0.12);
  transform: scale(0.995);
}

.note-card.is-active {
  border-color: var(--ld-accent-dark);
}

.note-card.is-dragging {
  box-shadow: var(--ld-drag-shadow);
  opacity: 0.97;
}

.note-card-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.note-card-text {
  flex: 1;
  overflow: hidden;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.5;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.note-card-stack .note-card-text {
  display: -webkit-box;
  flex: none;
  max-height: calc(1.55em * 3);
  font-size: var(--ld-fs-body);
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.note-card-text.is-empty {
  color: var(--ld-muted);
}

.note-card-thumb {
  flex: 1;
  width: 100%;
  min-height: 0;
}

.note-card-stack .note-card-thumb {
  flex: none;
  height: 96px;
  border-radius: 2px;
}

.note-card-image {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.note-card-stack .note-card-image {
  flex: none;
  flex-direction: row;
  justify-content: flex-start;
  padding: 4px 0;
}

.note-card-image-text {
  font-size: var(--ld-fs-caption);
  color: var(--ld-text-soft);
}

.note-card-foot {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
}

.note-card-stack .note-card-foot {
  gap: 6px;
  margin-top: 10px;
}

.note-card-time {
  flex: 1;
  min-width: 0;
  font-size: var(--ld-fs-micro);
  opacity: 0.62;
}

.note-card-stack .note-card-time {
  font-size: var(--ld-fs-note);
  color: var(--ld-text-soft);
  opacity: 1;
}

.note-card-menu {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin: -4px -4px -4px 0;
  opacity: 0.68;
}

.note-card-stack .note-card-menu {
  width: 24px;
  height: 24px;
  margin: -6px -6px -6px 0;
}

.note-card-add {
  align-items: center;
  justify-content: center;
  background-color: transparent;
  border-style: dashed;
  box-shadow: none;
}

.note-stack .note-card-add {
  width: 100%;
  height: auto;
  min-height: 52px;
  flex-direction: row;
}

.note-focus-bar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  min-height: 34px;
  margin-bottom: 8px;
}

.note-focus-left {
  display: flex;
  align-items: center;
  gap: 2px;
}

.note-focus-back {
  font-size: var(--ld-fs-caption);
  color: var(--ld-accent);
}

.note-focus-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.note-focus-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
}

.note-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 48px 0;
}

.note-empty-text {
  font-size: var(--ld-fs-caption);
  color: var(--ld-muted);
}

.note-empty-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.note-scroll-pad {
  height: 32px;
}
</style>
