<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import { useQuestStore } from '@/stores/quest';
import ThemeIcon from '@/components/ThemeIcon.vue';
import { parseTaskTags } from '@/domain/taskMeta';
import { parseQuadrant, quadrantLabel, type Quadrant } from '@/domain/quadrant';
import type { TaskListItem } from '@/data/services/taskService';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    quadrant: Quadrant | null;
    /** 首页标签筛选；空数组表示不筛 */
    activeTags?: string[];
  }>(),
  {
    activeTags: () => [],
  },
);

const emit = defineEmits<{ close: [] }>();

const quest = useQuestStore();
const { openTasks } = storeToRefs(quest);

const selectedIds = ref<string[]>([]);

watch(
  () => props.visible,
  (visible) => {
    if (visible) selectedIds.value = [];
  },
);

function compareDue(a: TaskListItem, b: TaskListItem): number {
  const ad = a.due_at ?? a.start_at ?? Number.MAX_SAFE_INTEGER;
  const bd = b.due_at ?? b.start_at ?? Number.MAX_SAFE_INTEGER;
  return (
    ad - bd ||
    a.sort_order - b.sort_order ||
    (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)
  );
}

const unclassifiedTasks = computed(() =>
  openTasks.value
    .filter((task) => !parseQuadrant(task.quadrant))
    .filter((task) => {
      if (props.activeTags.length === 0) return true;
      const tags = parseTaskTags(task.tags);
      return tags.some((tag) => props.activeTags.includes(tag));
    })
    .sort(compareDue),
);

const { t } = useI18n();
const assignMeta = computed(() =>
  props.quadrant
    ? { key: props.quadrant, label: quadrantLabel(props.quadrant) }
    : null,
);

const selectedSet = computed(() => new Set(selectedIds.value));

const allSelected = computed(
  () =>
    unclassifiedTasks.value.length > 0 &&
    selectedIds.value.length === unclassifiedTasks.value.length,
);

function taskTags(task: TaskListItem): string[] {
  return parseTaskTags(task.tags).slice(0, 2);
}

function close(): void {
  emit('close');
}

function toggleAssign(taskId: string): void {
  selectedIds.value = selectedIds.value.includes(taskId)
    ? selectedIds.value.filter((id) => id !== taskId)
    : [...selectedIds.value, taskId];
}

function toggleSelectAll(): void {
  selectedIds.value = allSelected.value
    ? []
    : unclassifiedTasks.value.map((task) => task.id);
}

async function confirmAssign(): Promise<void> {
  const quadrant = props.quadrant;
  const ids = [...selectedIds.value];
  if (!quadrant || ids.length === 0) return;

  const count = await quest.assignTasksToQuadrant(ids, quadrant);
  if (count === 0) return;
  uni.showToast({
    title: t('components.assignMoved', { count }),
    icon: 'none',
  });
  close();
}
</script>

<template>
  <view
    v-if="visible"
    class="assign-mask"
    @click="close"
    @touchmove.stop.prevent
  />
  <view v-if="visible" class="assign-sheet">
    <view class="assign-grip" />
    <view class="assign-head">
      <view class="assign-head-main">
        <text class="assign-title">{{
          t('components.assignTitle', { label: assignMeta?.label })
        }}</text>
        <text class="assign-sub">{{
          t('components.assignSub', { count: unclassifiedTasks.length })
        }}</text>
      </view>
      <ThemeIcon
        class="assign-close"
        name="close"
        glyph="×"
        :size="18"
        tone="muted"
        @click="close"
      />
    </view>

    <view class="assign-list">
      <view
        v-for="task in unclassifiedTasks"
        :key="task.id"
        class="assign-row"
        @click="toggleAssign(task.id)"
      >
        <view
          class="assign-check"
          :class="{ 'is-on': selectedSet.has(task.id) }"
        >
          <ThemeIcon
            v-if="selectedSet.has(task.id)"
            class="assign-check-mark"
            name="check"
            glyph="✓"
            :size="12"
            tone="on-accent"
          />
        </view>
        <view class="assign-body">
          <text class="assign-task-title">{{ task.title }}</text>
          <view v-if="taskTags(task).length" class="assign-tags">
            <text v-for="tag in taskTags(task)" :key="tag" class="assign-tag">{{
              tag
            }}</text>
          </view>
        </view>
      </view>

      <view v-if="unclassifiedTasks.length === 0" class="assign-empty">
        {{ t('components.assignEmpty') }}
      </view>
    </view>

    <view class="assign-foot">
      <text class="assign-select-all" @click="toggleSelectAll">{{
        allSelected ? t('components.cancelAll') : t('components.selectAll')
      }}</text>
      <view
        class="assign-confirm"
        :class="{ 'is-disabled': selectedIds.length === 0 }"
        @click="confirmAssign"
      >
        {{
          t('components.assignAction', {
            label: assignMeta?.label,
            count: selectedIds.length,
          })
        }}
      </view>
    </view>
  </view>
</template>

<style scoped>
.assign-mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  background-color: var(--ld-mask);
  animation: assign-mask-in var(--ld-dur-feedback) var(--ld-ease-feedback);
}

.assign-sheet {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 101;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 560px;
  height: 75vh;
  margin-right: auto;
  margin-left: auto;
  padding: 10px 0 calc(12px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
  animation: assign-sheet-up var(--ld-dur-move) var(--ld-ease-arrive);
}

.assign-grip {
  width: 38px;
  height: 4px;
  margin: 0 auto 8px;
  background-color: var(--ld-muted);
  border-radius: 999px;
  opacity: 0.35;
}

.assign-head {
  display: flex;
  flex-shrink: 0;
  align-items: flex-start;
  justify-content: space-between;
  padding: 0 16px 8px;
}

.assign-head-main {
  flex: 1;
  min-width: 0;
}

.assign-title {
  display: block;
  font-size: var(--ld-fs-bar-title);
  font-weight: 600;
  line-height: 1.3;
  color: var(--ld-ink);
}

.assign-sub {
  display: block;
  margin-top: 2px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.assign-close {
  flex-shrink: 0;
  margin-left: 8px;
  padding: 0 4px;
  font-size: var(--ld-fs-icon-lg);
  line-height: 1;
  color: var(--ld-muted);
}

.assign-list {
  flex: 1;
  min-height: 0;
  padding: 0 16px;
  overflow-y: auto;
}

.assign-list::-webkit-scrollbar {
  display: none;
}

.assign-row {
  display: flex;
  align-items: flex-start;
  padding: 10px 0;
  border-bottom: 1px dashed var(--ld-line);
}

.assign-check {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin: 1px 10px 0 0;
  background-color: transparent;
  border: 2px solid var(--ld-muted);
  border-radius: 999px;
}

.assign-check.is-on {
  background-color: var(--ld-accent);
  border-color: var(--ld-accent);
}

.assign-check-mark {
  font-size: var(--ld-fs-micro);
  line-height: 1;
  color: var(--ld-on-accent);
}

.assign-body {
  flex: 1;
  min-width: 0;
}

.assign-task-title {
  display: block;
  font-size: var(--ld-fs-body-sm);
  line-height: 1.5;
  color: var(--ld-ink);
  word-break: break-word;
}

.assign-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}

.assign-tag {
  padding: 1px 6px;
  font-size: var(--ld-fs-micro);
  line-height: 1.4;
  color: var(--ld-text-soft);
  background-color: var(--ld-bg-alt);
  border-radius: 999px;
}

.assign-empty {
  padding: 40px 0;
  font-size: var(--ld-fs-caption);
  text-align: center;
  color: var(--ld-muted);
}

.assign-foot {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 12px;
  padding: 10px 16px 0;
}

.assign-select-all {
  flex-shrink: 0;
  font-size: var(--ld-fs-note);
  color: var(--ld-accent-deep);
}

.assign-confirm {
  flex: 1;
  padding: 11px 14px;
  font-size: var(--ld-fs-body-sm);
  font-weight: 600;
  text-align: center;
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-radius: 999px;
}

.assign-confirm.is-disabled {
  opacity: 0.45;
  pointer-events: none;
}

@keyframes assign-mask-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes assign-sheet-up {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .assign-mask,
  .assign-sheet {
    animation: none;
  }
}
</style>
