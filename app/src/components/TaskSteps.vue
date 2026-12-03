<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import type { TaskStepRow } from '@/data/rows';

defineProps<{ steps: TaskStepRow[] }>();
const emit = defineEmits<{ toggle: [stepId: string] }>();
const { t } = useI18n();
</script>

<template>
  <view class="task-steps">
    <view
      v-for="step in steps.slice(0, 3)"
      :key="step.id"
      class="task-step"
      @click.stop="emit('toggle', step.id)"
    >
      <view class="step-check" :class="{ 'is-done': step.done === 1 }">
        <text v-if="step.done === 1" class="step-mark">✓</text>
        <PixelIcon
          v-if="step.done === 1"
          class="step-pixel"
          name="check"
          :size="10"
          tone="on-accent"
        />
      </view>
      <text class="step-title" :class="{ 'is-done': step.done === 1 }">
        {{ step.title }}
      </text>
    </view>
    <text v-if="steps.length > 3" class="step-more">
      {{ t('components.stepsMore', { count: steps.length - 3 }) }}
    </text>
  </view>
</template>

<style scoped>
.task-steps {
  margin-top: 6px;
  padding-left: 0;
}

.task-step {
  display: flex;
  align-items: center;
  padding: 2px 0;
}

.step-title {
  flex: 1;
  font-size: var(--ld-fs-body);
  line-height: 1.5;
  color: var(--ld-text);
}

.step-title.is-done {
  color: var(--ld-muted);
  text-decoration: line-through;
}

.step-more {
  display: block;
  margin-top: 2px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.step-pixel {
  display: none;
}

.theme-paper .step-pixel {
  display: block;
}

.theme-paper .step-mark {
  display: none;
}
</style>
