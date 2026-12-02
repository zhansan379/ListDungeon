<script setup lang="ts">
import { computed } from 'vue';
import PixelButton from './PixelButton.vue';
import PixelModal from './PixelModal.vue';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    /** 今天还能加入的张数 */
    remaining?: number;
    /** 本次会超出的张数 */
    over?: number;
    /** 上限名称，用于标题和调整按钮 */
    label?: string;
  }>(),
  {
    remaining: 0,
    over: 0,
    label: '每日新增',
  },
);

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'confirm'): void;
  (event: 'adjust'): void;
}>();

const message = computed(
  () =>
    `今天还能加入 ${props.remaining} 张，本次会超出 ${props.over} 张。继续加入会让近期复习压力变大。`,
);
</script>

<template>
  <PixelModal :visible="visible" :title="`超出${label}`" @close="emit('close')">
    <text class="quota-modal-text">{{ message }}</text>
    <view class="modal-actions quota-actions">
      <PixelButton variant="ghost" @click="emit('adjust')"
        >调整{{ label }}</PixelButton
      >
      <PixelButton @click="emit('confirm')">继续加入</PixelButton>
    </view>
  </PixelModal>
</template>

<style scoped>
.quota-actions {
  margin-top: 16px;
}
</style>
