<script setup lang="ts">
import { computed } from 'vue';
import PixelButton from './PixelButton.vue';
import PixelModal from './PixelModal.vue';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    /**
     * warn：允许继续加入，只提示复习压力；
     * block：不允许继续，只能取消或去调高上限。
     */
    mode?: 'warn' | 'block';
    /** 今天还能加入的张数 */
    remaining?: number;
    /** 本次会超出的张数 */
    over?: number;
  }>(),
  {
    mode: 'warn',
    remaining: 0,
    over: 0,
  },
);

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'confirm'): void;
  (event: 'adjust'): void;
}>();

const title = computed(() =>
  props.mode === 'warn' ? '超出每日学习量' : '已达到每日学习量',
);

const message = computed(() =>
  props.mode === 'warn'
    ? `今天还能加入 ${props.remaining} 张，本次会超出 ${props.over} 张。继续加入会让近期复习压力变大。`
    : `今天还能加入 ${props.remaining} 张。可以先加入已选的卡片，或调高每日学习量。`,
);
</script>

<template>
  <PixelModal :visible="visible" :title="title" @close="emit('close')">
    <text class="quota-modal-text">{{ message }}</text>
    <view class="modal-actions">
      <PixelButton v-if="mode === 'warn'" variant="ghost" @click="emit('close')"
        >取消</PixelButton
      >
      <PixelButton v-else variant="ghost" @click="emit('close')"
        >我知道了</PixelButton
      >
      <PixelButton v-if="mode === 'warn'" @click="emit('confirm')"
        >继续加入</PixelButton
      >
      <PixelButton v-else @click="emit('adjust')">调整学习量</PixelButton>
    </view>
  </PixelModal>
</template>
