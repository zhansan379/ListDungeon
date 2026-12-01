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
  }>(),
  {
    remaining: 0,
    over: 0,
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
  <PixelModal :visible="visible" title="超出每日学习量" @close="emit('close')">
    <text class="quota-modal-text">{{ message }}</text>
    <view class="modal-actions">
      <PixelButton variant="ghost" @click="emit('close')">取消</PixelButton>
      <PixelButton @click="emit('confirm')">继续加入</PixelButton>
    </view>
    <text class="quota-adjust" @click="emit('adjust')">调整每日学习量</text>
  </PixelModal>
</template>

<style scoped>
/* 三个按钮挤不下 360px 弹窗，调整入口改成次级文字 */
.quota-adjust {
  display: block;
  margin-top: 12px;
  text-align: center;
  font-size: var(--ld-fs-caption);
  color: var(--ld-accent-deep);
}
</style>
