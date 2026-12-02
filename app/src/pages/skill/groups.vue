<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { storeToRefs } from 'pinia';
import DragScrollLock from '@/components/DragScrollLock.vue';
import ActionSheet from '@/components/pixel/ActionSheet.vue';
import type { ActionSheetItem } from '@/components/pixel/ActionSheet.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelInput from '@/components/pixel/PixelInput.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { useDragReorder } from '@/composables/useDragReorder';
import { usePageTheme } from '@/composables/usePageTheme';
import type { DeckGroupRow } from '@/data/rows';
import { useSkillStore } from '@/stores/skill';
import { confirmModal } from '@/utils/confirm';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const skill = useSkillStore();
const { groups, decks, loading, busy, error } = storeToRefs(skill);

const showGroup = ref(false);
const groupMode = ref<'create' | 'rename'>('create');
const editingGroupId = ref('');
const groupInput = ref('');
const showGroupSheet = ref(false);
const sheetGroup = ref<DeckGroupRow | null>(null);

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
  rowSelector: '.group-row',
  ids: () => groups.value.map((group) => group.id),
  gap: 0,
  commit: (orderedIds) => skill.reorderGroupItems(orderedIds),
});

const displayGroups = computed<DeckGroupRow[]>(() => {
  if (!order.value) return groups.value;
  const byId = new Map(groups.value.map((group) => [group.id, group]));
  return order.value
    .map((id) => byId.get(id))
    .filter((group): group is DeckGroupRow => Boolean(group));
});

const deckCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const item of decks.value) {
    const groupId = item.deck.group_id;
    if (!groupId) continue;
    counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  }
  return counts;
});

const ungroupedCount = computed(
  () => decks.value.filter((item) => !item.deck.group_id).length,
);

function countOf(group: DeckGroupRow): number {
  return deckCounts.value.get(group.id) ?? 0;
}

function openCreateGroup(): void {
  groupMode.value = 'create';
  editingGroupId.value = '';
  groupInput.value = '';
  showGroup.value = true;
}

function openRenameGroup(group: DeckGroupRow): void {
  groupMode.value = 'rename';
  editingGroupId.value = group.id;
  groupInput.value = group.name;
  showGroup.value = true;
}

async function submitGroup(): Promise<void> {
  const ok =
    groupMode.value === 'create'
      ? Boolean(await skill.addGroup(groupInput.value))
      : await skill.renameGroup(editingGroupId.value, groupInput.value);
  if (ok) {
    showGroup.value = false;
    groupInput.value = '';
  }
}

async function removeGroup(group: DeckGroupRow): Promise<void> {
  const confirmed = await confirmModal({
    title: '删除分组',
    content: `「${group.name}」里的技能系会回到未分组；卡片、复习历史与经验保留。`,
    confirmText: '删除',
  });
  if (!confirmed) return;
  await skill.removeGroup(group.id);
}

function openGroupActions(group: DeckGroupRow): void {
  if (suppressClick()) return;
  sheetGroup.value = group;
  showGroupSheet.value = true;
}

const groupActionItems: ActionSheetItem[] = [
  { key: 'rename', label: '重命名分组' },
  { key: 'delete', label: '删除分组', danger: true },
];

function onGroupAction(key: string): void {
  if (key === 'rename') sheetRenameGroup();
  else if (key === 'delete') sheetDeleteGroup();
}

function sheetRenameGroup(): void {
  const group = sheetGroup.value;
  if (!group) return;
  showGroupSheet.value = false;
  openRenameGroup(group);
}

function sheetDeleteGroup(): void {
  const group = sheetGroup.value;
  if (!group) return;
  showGroupSheet.value = false;
  void removeGroup(group);
}

function onGroupTouchStart(group: DeckGroupRow, event: any): void {
  onTouchStart(group.id, event);
}

function onGroupMouseDown(group: DeckGroupRow, event: MouseEvent): void {
  onMouseDown(group.id, event);
}

function goBack(): void {
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

onShow(() => {
  void skill.loadDecks();
});
</script>

<template>
  <view
    class="ld-page groups-page has-fixed-bar"
    :class="[theme.themeClass, { 'drag-active': draggingId }]"
  >
    <DragScrollLock :active="armed" />
    <view class="top-line">
      <text class="back" @click="goBack">← 技能系</text>
    </view>

    <text class="ld-title">分组管理</text>

    <view v-if="error" class="error-box">
      <text class="error-text">{{ error }}</text>
      <PixelButton variant="ghost" @click="skill.loadDecks()">重试</PixelButton>
    </view>

    <view v-if="loading && groups.length === 0" class="empty">
      正在加载分组…
    </view>

    <view v-else-if="groups.length === 0" class="empty">
      还没有分组，先新增一个。
    </view>

    <view v-else class="group-list">
      <view
        v-for="group in displayGroups"
        :key="group.id"
        class="group-row"
        :class="{ 'is-dragging': draggingId === group.id }"
        :style="rowStyle(group.id)"
        @click="openGroupActions(group)"
        @touchstart="onGroupTouchStart(group, $event)"
        @touchmove="onTouchMove($event)"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @mousedown="onGroupMouseDown(group, $event)"
      >
        <text class="group-grip">≡</text>
        <view class="group-main">
          <text class="group-name">{{ group.name }}</text>
          <text class="group-count">{{ countOf(group) }} 个技能系</text>
        </view>
        <text class="group-arrow">›</text>
      </view>
    </view>

    <text v-if="ungroupedCount > 0" class="group-note"
      >未分组的 {{ ungroupedCount }} 个技能系不在这里显示</text
    >

    <view class="bottom-bar">
      <PixelButton :disabled="loading" block @click="openCreateGroup"
        >＋ 新建分组</PixelButton
      >
    </view>

    <ActionSheet
      :visible="showGroupSheet"
      :items="groupActionItems"
      @select="onGroupAction"
      @close="showGroupSheet = false"
    />

    <PixelModal
      :visible="showGroup"
      :title="groupMode === 'create' ? '新建分组' : '重命名分组'"
      @close="showGroup = false"
    >
      <PixelInput
        v-model="groupInput"
        placeholder="分组名称，例如：Java"
        :maxlength="20"
        @confirm="submitGroup"
      />
      <view class="modal-actions">
        <PixelButton variant="ghost" @click="showGroup = false"
          >取消</PixelButton
        >
        <PixelButton
          :disabled="!groupInput.trim() || busy"
          @click="submitGroup"
        >
          保存
        </PixelButton>
      </view>
    </PixelModal>
  </view>
</template>

<style scoped>
.groups-page {
  padding-bottom: 110px;
}

.groups-page .bottom-bar {
  bottom: 0;
  z-index: 60;
}

.group-list {
  margin-top: 14px;
}

.group-row {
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
}

.group-row + .group-row {
  margin-top: 8px;
}

.group-row.is-dragging {
  position: relative;
  z-index: 20;
  box-shadow: var(--ld-drag-shadow);
}

.group-grip {
  flex-shrink: 0;
  width: 18px;
  text-align: center;
  font-size: var(--ld-fs-icon-sm);
  line-height: 1;
  color: var(--ld-muted);
}

.group-main {
  flex: 1;
  min-width: 0;
}

.group-name {
  display: block;
  font-size: var(--ld-fs-body);
  font-weight: 700;
  line-height: 1.4;
  color: var(--ld-ink);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.group-count {
  display: block;
  margin-top: 3px;
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.group-arrow {
  flex-shrink: 0;
  font-size: var(--ld-fs-icon-xs);
  line-height: 1;
  color: var(--ld-muted);
}

.group-note {
  display: block;
  margin-top: 12px;
  font-size: var(--ld-fs-micro);
  line-height: 1.5;
  color: var(--ld-muted);
}

.modal-actions {
  display: flex;
  margin-top: 16px;
}
</style>
