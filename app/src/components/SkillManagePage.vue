<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import DragScrollLock from '@/components/DragScrollLock.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { confirmModal } from '@/utils/confirm';

interface ManageRow {
  id: string;
  name: string;
  count: number;
}

const props = withDefaults(
  defineProps<{
    pageClass: string;
    themeClass: string;
    backLabel: string;
    title: string;
    loadingText: string;
    emptyText: string;
    createText: string;
    entityLabel: string;
    unitLabel: string;
    placeholder: string;
    maxLength: number;
    rows: ManageRow[];
    loading: boolean;
    busy?: boolean;
    error?: string;
    note?: string;
    createDisabled?: boolean;
    createTitle?: string;
    renameTitle?: string;
    deleteMessage: (name: string) => string;
    goBack: () => void;
    retry: () => void;
    createEntity: (name: string) => Promise<boolean>;
    renameEntity: (id: string, name: string) => Promise<boolean>;
    removeEntity: (id: string) => Promise<unknown> | void;
    reorderEntities: (orderedIds: string[]) => Promise<unknown> | void;
  }>(),
  {
    busy: false,
    error: '',
    note: '',
    createDisabled: false,
    createTitle: '',
    renameTitle: '',
  },
);

const showEditor = ref(false);
const { t } = useI18n();
const editorMode = ref<'create' | 'rename'>('create');
const editingId = ref('');
const editorInput = ref('');
const showSheet = ref(false);
const sheetRow = ref<ManageRow | null>(null);

const {
  order,
  draggingId,
  armed,
  rowStyle,
  suppressClick,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onMouseDown,
} = useDragReorder({
  rowSelector: '.manage-row',
  ids: () => props.rows.map((row) => row.id),
  gap: 0,
  commit: (orderedIds) => props.reorderEntities(orderedIds),
});

const displayRows = computed<ManageRow[]>(() => {
  if (!order.value) return props.rows;
  const byId = new Map(props.rows.map((row) => [row.id, row]));
  return order.value
    .map((id) => byId.get(id))
    .filter((row): row is ManageRow => Boolean(row));
});

const actionItems = computed<ActionSheetItem[]>(() => [
  {
    key: 'rename',
    label: t('skill.manage.rename', { entity: props.entityLabel }),
  },
  {
    key: 'delete',
    label: t('skill.manage.delete', { entity: props.entityLabel }),
    danger: true,
  },
]);

const editorTitle = computed(() =>
  editorMode.value === 'create'
    ? props.createTitle ||
      t('skill.manage.create', { entity: props.entityLabel })
    : props.renameTitle ||
      t('skill.manage.renameTitle', { entity: props.entityLabel }),
);

const backText = computed(() => props.backLabel.replace(/^[‹←]\s*/, ''));

const createLabel = computed(() => props.createText.replace(/^[＋+]\s*/, ''));

function openCreate(): void {
  editorMode.value = 'create';
  editingId.value = '';
  editorInput.value = '';
  showEditor.value = true;
}

function openRename(row: ManageRow): void {
  editorMode.value = 'rename';
  editingId.value = row.id;
  editorInput.value = row.name;
  showEditor.value = true;
}

async function submit(): Promise<void> {
  const ok =
    editorMode.value === 'create'
      ? await props.createEntity(editorInput.value)
      : await props.renameEntity(editingId.value, editorInput.value);
  if (ok) {
    showEditor.value = false;
    editorInput.value = '';
  }
}

async function remove(row: ManageRow): Promise<void> {
  const confirmed = await confirmModal({
    title: t('skill.manage.deleteTitle', { entity: props.entityLabel }),
    content: props.deleteMessage(row.name),
    confirmText: t('common.delete'),
  });
  if (!confirmed) return;
  await props.removeEntity(row.id);
}

function openRowActions(row: ManageRow): void {
  if (suppressClick()) return;
  sheetRow.value = row;
  showSheet.value = true;
}

function onAction(key: string): void {
  const row = sheetRow.value;
  if (!row) return;
  showSheet.value = false;
  if (key === 'rename') openRename(row);
  else if (key === 'delete') void remove(row);
}

function onRowTouchStart(row: ManageRow, event: any): void {
  onTouchStart(row.id, event);
}

function onRowMouseDown(row: ManageRow, event: MouseEvent): void {
  onMouseDown(row.id, event);
}
</script>

<template>
  <view
    class="ld-page skill-manage-page has-fixed-bar"
    :class="[pageClass, themeClass, { 'drag-active': draggingId }]"
  >
    <DragScrollLock :active="armed" />
    <view class="top-line">
      <view class="back" @click="goBack">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ backText }}</text>
      </view>
    </view>

    <text class="ld-title">{{ title }}</text>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="retry">{{
        t('common.retry')
      }}</PixelButton>
    </view>

    <view v-if="loading && rows.length === 0" class="empty">
      {{ loadingText }}
    </view>
    <view v-else-if="rows.length === 0" class="empty">{{ emptyText }}</view>

    <view v-else class="manage-list">
      <view
        v-for="row in displayRows"
        :key="row.id"
        class="manage-row"
        :class="{ 'is-dragging': draggingId === row.id }"
        :style="rowStyle(row.id)"
        @click="openRowActions(row)"
        @touchstart="onRowTouchStart(row, $event)"
        @touchmove="onTouchMove($event)"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @mousedown="onRowMouseDown(row, $event)"
      >
        <ThemeIcon
          class="manage-grip"
          name="menu"
          glyph="≡"
          :size="15"
          tone="muted"
        />
        <view class="manage-main">
          <text class="manage-name">{{ row.name }}</text>
          <text class="manage-count">{{ row.count }} {{ unitLabel }}</text>
        </view>
        <ThemeIcon
          class="manage-arrow"
          name="chevron-right"
          glyph="›"
          :size="16"
          tone="muted"
        />
      </view>
    </view>

    <text v-if="note" class="manage-note">{{ note }}</text>

    <view class="bottom-bar">
      <PixelButton
        :disabled="createDisabled || loading"
        block
        @click="openCreate"
      >
        <view class="create-btn-inner">
          <ThemeIcon name="plus" glyph="＋" :size="14" tone="current" />
          <text>{{ createLabel }}</text>
        </view>
      </PixelButton>
    </view>

    <ActionSheet
      :visible="showSheet"
      :items="actionItems"
      @select="onAction"
      @close="showSheet = false"
    />

    <PixelModal
      :visible="showEditor"
      :title="editorTitle"
      @close="showEditor = false"
    >
      <PixelInput
        v-model="editorInput"
        :placeholder="placeholder"
        :maxlength="maxLength"
        @confirm="submit"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showEditor = false">{{
          t('common.cancel')
        }}</PixelButton>
        <PixelButton :disabled="!editorInput.trim() || busy" @click="submit">
          {{ t('common.save') }}
        </PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.back {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.create-btn-inner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.skill-manage-page {
  padding-bottom: 110px;
}

.skill-manage-page .bottom-bar {
  bottom: 0;
  z-index: 60;
}

.manage-list {
  margin-top: 14px;
}

.manage-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 10px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
  cursor: grab;
}

.manage-row + .manage-row {
  margin-top: 8px;
}

.manage-row.is-dragging {
  position: relative;
  z-index: 20;
  cursor: grabbing;
  box-shadow: var(--ld-drag-shadow);
}

.manage-grip {
  flex-shrink: 0;
  width: 18px;
  text-align: center;
  font-size: var(--ld-fs-icon-sm);
  line-height: 1;
  color: var(--ld-muted);
}

.manage-main {
  flex: 1;
  min-width: 0;
}

.manage-name {
  display: block;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  line-height: 1.4;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.manage-count {
  display: block;
  margin-top: 3px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.manage-arrow {
  flex-shrink: 0;
  font-size: var(--ld-fs-icon-xs);
  line-height: 1;
  color: var(--ld-muted);
}

.manage-note {
  display: block;
  margin-top: 12px;
  font-size: var(--ld-fs-micro);
  line-height: 1.5;
  color: var(--ld-muted);
}
</style>
