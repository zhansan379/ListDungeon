<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    name: string;
    size?: number;
    tone?:
      | 'ink'
      | 'muted'
      | 'soft'
      | 'accent'
      | 'on-accent'
      | 'danger'
      | 'warn'
      | 'current';
  }>(),
  {
    size: 18,
    tone: 'ink',
  },
);

const iconStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
}));
</script>

<template>
  <view class="pxi" :class="[`pxi-${name}`, `is-${tone}`]" :style="iconStyle" />
</template>
