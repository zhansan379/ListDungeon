<script setup lang="ts">
import { watch } from 'vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import PixelModal from '@/components/pixel/PixelModal.vue';
import { fireLevelUpConfetti } from '@/platform/confetti';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    from: number;
    to: number;
    source?: string;
    actionText?: string;
    theme?: string;
  }>(),
  {
    source: '',
    actionText: '继续',
    theme: 'default',
  },
);

const emit = defineEmits<{ close: [] }>();

watch(
  () => props.visible,
  (visible) => {
    if (visible) fireLevelUpConfetti(props.theme);
  },
  { immediate: true },
);
</script>

<template>
  <PixelModal :visible="visible" title="等级提升" @close="emit('close')">
    <view class="levelup">
      <text class="levelup-title">Lv.{{ from }} → Lv.{{ to }}</text>
      <text v-if="source" class="levelup-source">{{ source }}</text>
    </view>
    <PixelButton block @click="emit('close')">{{ actionText }}</PixelButton>
  </PixelModal>
</template>
