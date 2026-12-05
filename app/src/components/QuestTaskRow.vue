<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import TaskSteps from '@/components/TaskSteps.vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import type { TaskListItem } from '@/data/services/taskService';
import { useTaskTags } from '@/composables/useTaskTags';
import { parseTaskTags } from '@/domain/taskMeta';
import { parseQuadrant } from '@/domain/quadrant';
import { localDate } from '@/domain/time';
import { xpForDifficultyValue } from '@/domain/xp';
import { getTimeZone } from '@/platform/device';

type TaskRowVariant = 'open' | 'future' | 'done';

const props = withDefaults(
  defineProps<{
    task: TaskListItem;
    variant?: TaskRowVariant;
    busy?: boolean;
    dragging?: boolean;
    showXp?: boolean;
    tagLimit?: number;
    futureLabel?: string;
    /** 开启四象限后，在行首显示象限色条 */
    showQuadrant?: boolean;
  }>(),
  {
    variant: 'open',
    busy: false,
    dragging: false,
    showXp: true,
    tagLimit: 3,
    futureLabel: '',
    showQuadrant: false,
  },
);

const emit = defineEmits<{
  menu: [];
  stepToggle: [stepId: string];
}>();

const { t } = useI18n();
const { colorOf } = useTaskTags();

const xp = computed(() => xpForDifficultyValue(props.task.difficulty));

const quadrant = computed(() =>
  props.showQuadrant ? parseQuadrant(props.task.quadrant) : null,
);

const tagChips = computed(() =>
  parseTaskTags(props.task.tags)
    .slice(0, props.tagLimit)
    .map((tag) => ({ tag, color: colorOf(tag) })),
);

/** 截止日只做提示：逾期用 danger 色，今天单独说一句。 */
const deadline = computed(() => {
  const dueAt = props.task.due_at;
  if (dueAt === null || props.variant === 'done') return null;
  const zone = getTimeZone();
  const date = localDate(dueAt, zone);
  const today = localDate(Date.now(), zone);
  if (date < today) {
    return { text: t('common.overdue'), overdue: true, today: false };
  }
  if (date === today) {
    return { text: t('common.dueToday'), overdue: false, today: true };
  }
  return {
    text: t('common.dueOn', { date: date.slice(5) }),
    overdue: false,
    today: false,
  };
});
</script>

<template>
  <view
    class="task-row"
    :class="[`is-${variant}`, { 'is-busy': busy, 'is-dragging': dragging }]"
  >
    <view v-if="quadrant" class="quadrant-bar" :class="`is-${quadrant}`" />
    <view
      class="check"
      :class="{
        'is-checked': variant === 'done',
        'is-future': variant === 'future',
      }"
    >
      <text v-if="variant === 'done'" class="check-mark">✓</text>
      <PixelIcon
        v-if="variant === 'done'"
        class="check-pixel"
        name="check"
        :size="12"
        tone="on-accent"
      />
    </view>
    <view class="task-body">
      <view class="task-title-line">
        <text class="task-title">{{ task.title }}</text>
        <text v-if="showXp" class="task-xp">+{{ xp }}</text>
      </view>

      <view v-if="deadline || futureLabel || tagChips.length" class="chip-row">
        <text v-if="futureLabel" class="chip">{{ futureLabel }}</text>
        <text
          v-if="deadline"
          class="chip is-deadline"
          :class="{ 'is-overdue': deadline.overdue }"
          >{{ deadline.text }}</text
        >
        <view v-for="item in tagChips" :key="item.tag" class="chip is-tag">
          <view class="tag-dot" :class="`is-${item.color}`" />
          <text class="chip-tag-text">{{ item.tag }}</text>
        </view>
      </view>

      <template v-if="variant !== 'future'">
        <text v-if="task.note" class="task-note">{{ task.note }}</text>
        <TaskSteps
          v-if="task.steps.length"
          :steps="task.steps"
          @toggle="emit('stepToggle', $event)"
        />
      </template>
    </view>
    <text class="task-menu" @click.stop="emit('menu')">⋯</text>
    <view class="task-menu-pixel" @click.stop="emit('menu')">
      <PixelIcon name="more" :size="14" tone="muted" />
    </view>
  </view>
</template>

<style scoped>
.task-row {
  display: flex;
  align-items: flex-start;
  padding: 12px 2px;
  border-bottom: 1px dashed var(--ld-line);
  transition:
    box-shadow var(--ld-dur-feedback) var(--ld-ease-feedback),
    background-color var(--ld-dur-feedback) var(--ld-ease-feedback);
}

.task-row.is-dragging {
  position: relative;
  z-index: 20;
  background-color: var(--ld-panel);
  border-bottom-color: transparent;
  box-shadow: var(--ld-drag-shadow);
}

.task-row.is-busy {
  opacity: 0.6;
}

.quadrant-bar {
  flex-shrink: 0;
  width: 3px;
  height: 18px;
  margin: 2px 8px 0 0;
  background-color: var(--ld-q4);
  border-radius: 999px;
}

.quadrant-bar.is-q1 {
  background-color: var(--ld-q1);
}

.quadrant-bar.is-q2 {
  background-color: var(--ld-q2);
}

.quadrant-bar.is-q3 {
  background-color: var(--ld-q3);
}

.quadrant-bar.is-q4 {
  background-color: var(--ld-q4);
}

.check {
  width: 18px;
  height: 18px;
  margin-right: 10px;
  flex-shrink: 0;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
}

.check.is-checked {
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--ld-accent);
}

.check.is-future {
  background-color: transparent;
  border-style: dashed;
}

.check-mark {
  font-size: var(--ld-fs-note);
  line-height: 1;
  color: var(--ld-on-accent);
}

.check-pixel {
  display: none;
}

.theme-paper .check-pixel {
  display: block;
}

.theme-paper .check-mark {
  display: none;
}

.task-body {
  flex: 1;
  min-width: 0;
}

.task-title-line {
  display: flex;
  align-items: baseline;
}

.task-title {
  flex: 1;
  font-size: var(--ld-fs-body);
  line-height: 1.5;
  color: var(--ld-ink);
}

.is-done .task-title {
  color: var(--ld-muted);
  text-decoration: line-through;
}

.task-xp {
  margin-left: 8px;
  flex-shrink: 0;
  font-size: var(--ld-fs-caption);
  color: var(--ld-text-soft);
}

.task-menu {
  margin-left: 6px;
  padding: 0 4px;
  font-size: var(--ld-fs-body);
  line-height: 1;
  color: var(--ld-muted);
}

.task-menu-pixel {
  display: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  min-height: 22px;
  margin-left: 4px;
  color: var(--ld-muted);
}

.theme-paper .task-menu {
  display: none;
}

.theme-paper .task-menu-pixel {
  display: flex;
}

.task-note {
  display: block;
  margin-top: 3px;
  font-size: var(--ld-fs-note);
  line-height: 1.4;
  color: var(--ld-muted);
  word-break: break-word;
  overflow-wrap: anywhere;
}

.task-body .chip-row {
  margin-top: 4px;
}
</style>
