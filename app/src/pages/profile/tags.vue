<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { reloadTaskTags, useTaskTags } from '@/composables/useTaskTags';
import {
  clearTaskTagColor,
  createTaskTag,
  deleteTaskTag,
  renameTaskTag,
  setTaskTagColor,
  type TaskTagView,
} from '@/data/services/tagService';
import { getDatabase } from '@/platform/db';
import {
  MAX_TASK_TAG_LENGTH,
  TASK_TAG_COLORS,
  type TaskTagColor,
} from '@/domain/taskMeta';
import { confirmModal } from '@/utils/confirm';
import { navigateBackOr } from '@/utils/navigation';
import { messageOf } from '@/utils/error';

const theme = usePageTheme();
const { t } = useI18n();
const { tags } = useTaskTags();

const activeItem = ref<TaskTagView | null>(null);
const sheetVisible = ref(false);
const colorVisible = ref(false);
const renameVisible = ref(false);
const renameText = ref('');
const newTagName = ref('');
const busy = ref(false);

const sheetItems = computed<ActionSheetItem[]>(() => [
  { key: 'color', label: t('settings.tagColor') },
  { key: 'rename', label: t('settings.tagRename') },
  { key: 'delete', label: t('settings.tagDelete'), danger: true },
]);

const COLOR_LABELS: Record<TaskTagColor, string> = {
  red: 'tagColorRed',
  orange: 'tagColorOrange',
  yellow: 'tagColorYellow',
  green: 'tagColorGreen',
  blue: 'tagColorBlue',
  purple: 'tagColorPurple',
};

const colorItems = computed<ActionSheetItem[]>(() => [
  { key: 'auto', label: t('settings.tagColorAuto') },
  ...TASK_TAG_COLORS.map((color) => ({
    key: color,
    label: t(`settings.${COLOR_LABELS[color]}`),
  })),
]);

function back(): void {
  navigateBackOr({ url: '/pages/profile/index', tab: true });
}

async function refresh(): Promise<void> {
  await reloadTaskTags();
}

onShow(() => {
  void refresh();
});

function openSheet(item: TaskTagView): void {
  activeItem.value = item;
  sheetVisible.value = true;
}

function onSheetSelect(key: string): void {
  const item = activeItem.value;
  sheetVisible.value = false;
  if (!item) return;
  if (key === 'color') colorVisible.value = true;
  else if (key === 'rename') {
    renameText.value = item.name;
    renameVisible.value = true;
  } else if (key === 'delete') void removeTag(item);
}

function notify(message: string): void {
  uni.showToast({ title: message, icon: 'none' });
}

async function submitCreate(): Promise<void> {
  const value = newTagName.value.trim();
  if (!value || busy.value) return;
  busy.value = true;
  try {
    await createTaskTag(await getDatabase(), value);
    newTagName.value = '';
    await refresh();
  } catch (errorValue) {
    notify(messageOf(errorValue));
  } finally {
    busy.value = false;
  }
}

async function chooseColor(key: string): Promise<void> {
  const item = activeItem.value;
  colorVisible.value = false;
  if (!item || busy.value) return;
  busy.value = true;
  try {
    if (key === 'auto') {
      await clearTaskTagColor(await getDatabase(), item.name);
    } else {
      const color = TASK_TAG_COLORS.find((value) => value === key);
      if (!color) return;
      await setTaskTagColor(await getDatabase(), item.name, color);
    }
    await refresh();
  } catch (errorValue) {
    notify(messageOf(errorValue));
  } finally {
    busy.value = false;
  }
}

async function submitRename(): Promise<void> {
  const item = activeItem.value;
  const target = renameText.value.trim();
  if (!item || !target || busy.value) return;
  busy.value = true;
  try {
    await renameTaskTag(await getDatabase(), item.name, target);
    renameVisible.value = false;
    await refresh();
  } catch (errorValue) {
    notify(messageOf(errorValue));
  } finally {
    busy.value = false;
  }
}

async function removeTag(item: TaskTagView): Promise<void> {
  const confirmed = await confirmModal({
    title: t('settings.tagDelete'),
    content: t('settings.tagDeleteContent', {
      name: item.name,
      count: item.count,
    }),
    confirmText: t('settings.tagDeleteConfirm'),
  });
  if (!confirmed) return;
  try {
    await deleteTaskTag(await getDatabase(), item.name);
    await refresh();
  } catch (errorValue) {
    notify(messageOf(errorValue));
  }
}
</script>

<template>
  <view class="ld-page tag-page" :class="theme.themeClass">
    <view class="top-line">
      <view class="back" @click="back">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">{{ t('settings.title') }}</text>
      </view>
    </view>

    <text class="ld-title">{{ t('settings.tagsTitle') }}</text>
    <text class="tag-intro">{{ t('settings.tagsDesc') }}</text>

    <view class="tag-create">
      <view class="tag-create-icon" @click="submitCreate">
        <ThemeIcon name="plus" glyph="+" :size="12" tone="on-accent" />
      </view>
      <input
        v-model="newTagName"
        class="tag-create-input"
        :placeholder="t('settings.tagPlaceholder')"
        :maxlength="MAX_TASK_TAG_LENGTH"
        confirm-type="done"
        @confirm="submitCreate"
      />
      <text
        class="tag-create-action"
        :class="{ 'is-disabled': !newTagName.trim() || busy }"
        @click="submitCreate"
        >{{ t('common.add') }}</text
      >
    </view>

    <view v-if="tags.length === 0" class="empty">
      {{ t('settings.tagsEmpty') }}
    </view>

    <view v-else class="tag-list">
      <view
        v-for="item in tags"
        :key="item.name"
        class="tag-row"
        @click="openSheet(item)"
      >
        <view class="tag-dot" :class="`is-${item.color}`" />
        <text class="tag-name">{{ item.name }}</text>
        <text class="tag-count">{{
          item.count > 0
            ? t('settings.tagUsedCount', { count: item.count })
            : t('settings.tagUnused')
        }}</text>
        <ThemeIcon
          class="tag-more"
          name="more"
          glyph="⋯"
          :size="16"
          tone="muted"
        />
      </view>
    </view>

    <ActionSheet
      :visible="sheetVisible"
      :items="sheetItems"
      @select="onSheetSelect"
      @close="sheetVisible = false"
    />

    <ActionSheet
      :visible="colorVisible"
      :items="colorItems"
      :title="t('settings.tagColorTitle')"
      @select="chooseColor"
      @close="colorVisible = false"
    />

    <PixelModal
      :visible="renameVisible"
      :title="t('settings.tagRenameTitle')"
      @close="renameVisible = false"
    >
      <PixelInput
        v-model="renameText"
        :placeholder="t('settings.tagRenamePlaceholder')"
        :maxlength="8"
        @confirm="submitRename"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="renameVisible = false">{{
          t('common.cancel')
        }}</PixelButton>
        <PixelButton :disabled="!renameText.trim()" @click="submitRename">{{
          t('common.save')
        }}</PixelButton>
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

.tag-page {
  padding-bottom: calc(24px + env(safe-area-inset-bottom));
}

.tag-intro {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.tag-list {
  margin-top: 12px;
}

.tag-create {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
  padding: 6px 10px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.tag-create-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  color: var(--ld-on-accent);
  background-color: var(--ld-ink);
  border-radius: 999px;
}

.tag-create-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-ink);
}

.tag-create-action {
  flex-shrink: 0;
  padding: 0 6px;
  font-size: var(--ld-fs-body-sm);
  font-weight: 600;
  color: var(--ld-accent-deep);
}

.tag-create-action.is-disabled {
  color: var(--ld-muted);
  opacity: 0.55;
}

.tag-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.tag-row + .tag-row {
  margin-top: 8px;
}

.tag-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.tag-count {
  margin-left: auto;
  flex-shrink: 0;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.tag-more {
  flex-shrink: 0;
  color: var(--ld-muted);
}
</style>
