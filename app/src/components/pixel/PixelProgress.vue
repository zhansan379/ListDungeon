<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  value: number;
  max: number;
}>();

const percent = computed(() => {
  if (!props.max || props.max <= 0) return 0;
  return Math.min(100, Math.max(0, (props.value / props.max) * 100));
});
</script>

<template>
  <view class="track">
    <view class="fill" :style="{ width: `${percent}%` }" />
  </view>
</template>

<style scoped>
.track {
  height: 12px;
  background-color: #e3dccd;
  border: 2px solid #3b3a36;
}

.fill {
  height: 100%;
  background-color: #6b7f63;
}
</style>
