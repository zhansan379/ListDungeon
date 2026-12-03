<script setup lang="ts">
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useMottoStore } from '@/stores/motto';
import type { MottoItem } from '@/stores/motto';
import { confirmModal } from '@/utils/confirm';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const motto = useMottoStore();
const { items, customized } = storeToRefs(motto);

const sheetVisible = ref(false);
const sheetItem = ref<MottoItem | null>(null);

const editorVisible = ref(false);
const editorMode = ref<'create' | 'edit'>('create');
const editingId = ref('');
const editorText = ref('');

const sheetItems: ActionSheetItem[] = [
  { key: 'edit', label: '编辑语句' },
  { key: 'delete', label: '删除语句', danger: true },
];

const editorTitle = computed(() =>
  editorMode.value === 'create' ? '添加语句' : '编辑语句',
);

function back(): void {
  navigateBackOr({ url: '/pages/profile/index', tab: true });
}

function openCreate(): void {
  editorMode.value = 'create';
  editingId.value = '';
  editorText.value = '';
  editorVisible.value = true;
}

function openEditor(item: MottoItem): void {
  editorMode.value = 'edit';
  editingId.value = item.id;
  editorText.value = item.text;
  editorVisible.value = true;
}

function openSheet(item: MottoItem): void {
  sheetItem.value = item;
  sheetVisible.value = true;
}

function onSheetSelect(key: string): void {
  const item = sheetItem.value;
  sheetVisible.value = false;
  if (!item) return;
  if (key === 'edit') openEditor(item);
  else if (key === 'delete') void removeItem(item);
}

function notify(message: string): void {
  uni.showToast({ title: message, icon: 'none' });
}

async function removeItem(item: MottoItem): Promise<void> {
  if (items.value.length <= 1) {
    notify('至少保留一句');
    return;
  }
  const confirmed = await confirmModal({
    title: '删除语句',
    content: `删除后不再随机展示「${item.text}」。`,
    confirmText: '删除',
  });
  if (!confirmed) return;
  if (!motto.remove(item.id)) notify('至少保留一句');
}

function submit(): void {
  const value = editorText.value.trim();
  if (!value) return;
  const ok =
    editorMode.value === 'create'
      ? motto.add(value)
      : motto.update(editingId.value, value);
  if (!ok) {
    notify('这句已经在了');
    return;
  }
  editorVisible.value = false;
}

async function resetDefaults(): Promise<void> {
  const confirmed = await confirmModal({
    title: '恢复默认语句',
    content: '当前新增和修改的语句会被清除。',
    confirmText: '恢复',
  });
  if (confirmed) motto.reset();
}
</script>

<template>
  <view class="ld-page motto-page has-fixed-bar" :class="theme.themeClass">
    <view class="top-line">
      <view class="back" @click="back">
        <ThemeIcon name="arrow-left" glyph="‹" :size="16" />
        <text class="back-text">设置</text>
      </view>
      <text v-if="customized" class="motto-reset" @click="resetDefaults"
        >恢复默认</text
      >
    </view>

    <text class="ld-title">励志语句</text>

    <view class="motto-list">
      <view
        v-for="item in items"
        :key="item.id"
        class="motto-row"
        @click="openSheet(item)"
      >
        <text class="motto-text">{{ item.text }}</text>
        <ThemeIcon
          class="motto-more"
          name="more"
          glyph="⋯"
          :size="16"
          tone="muted"
        />
      </view>
    </view>

    <view class="bottom-bar">
      <PixelButton block @click="openCreate">
        <view class="add-btn-inner">
          <ThemeIcon name="plus" glyph="＋" :size="14" tone="current" />
          <text>添加一句</text>
        </view>
      </PixelButton>
    </view>

    <ActionSheet
      :visible="sheetVisible"
      :items="sheetItems"
      @select="onSheetSelect"
      @close="sheetVisible = false"
    />

    <PixelModal
      :visible="editorVisible"
      :title="editorTitle"
      @close="editorVisible = false"
    >
      <PixelInput
        v-model="editorText"
        placeholder="写一句给自己打气的话"
        :maxlength="60"
        @confirm="submit"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="editorVisible = false"
          >取消</PixelButton
        >
        <PixelButton :disabled="!editorText.trim()" @click="submit"
          >保存</PixelButton
        >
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

.add-btn-inner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.motto-page {
  padding-bottom: 110px;
}

.motto-reset {
  font-size: var(--ld-fs-note);
  color: var(--ld-accent);
}

.motto-list {
  margin-top: 16px;
}

.motto-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 14px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.motto-row + .motto-row {
  margin-top: 8px;
}

.motto-text {
  flex: 1;
  min-width: 0;
  font-size: var(--ld-fs-body);
  line-height: 1.6;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.motto-more {
  flex-shrink: 0;
  font-size: var(--ld-fs-icon-sm);
  line-height: 1;
  color: var(--ld-muted);
}
</style>
