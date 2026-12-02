<script setup lang="ts">
import PixelIcon from '@/components/pixel/PixelIcon.vue';

defineProps<{
  visible: boolean;
  title: string;
}>();

const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <view v-if="visible" class="mask" @click="emit('close')">
    <view class="modal" @click.stop>
      <view class="head">
        <text class="title">{{ title }}</text>
        <view class="close" @click="emit('close')">
          <text class="close-text">×</text>
          <PixelIcon class="close-pixel" name="close" :size="16" tone="muted" />
        </view>
      </view>
      <view class="body">
        <slot />
      </view>
    </view>
  </view>
</template>

<style scoped>
.mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background-color: var(--ld-mask);
}

.modal {
  width: 100%;
  max-width: 360px;
  padding: 16px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
  border-bottom: var(--ld-stroke-w) solid var(--ld-stroke);
}

.title {
  font-size: var(--ld-fs-bar-title);
  font-weight: 700;
  color: var(--ld-ink);
}

.close {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
  font-size: var(--ld-fs-icon);
  line-height: 1;
  color: var(--ld-muted);
}

.close-pixel {
  display: none;
}

.theme-paper .close {
  width: 26px;
  height: 26px;
  padding: 0;
}

.theme-paper .close-pixel {
  display: block;
}

.theme-paper .close-text {
  display: none;
}

.body {
  padding-top: 12px;
}
</style>
