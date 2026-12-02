<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';

const props = defineProps<{
  visible: boolean;
  title: string;
}>();

const emit = defineEmits<{ close: [] }>();

/** 退场动画期间保持挂载，播完再卸载 */
const closing = ref(false);
let closeTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => props.visible,
  (visible, wasVisible) => {
    if (visible) {
      closing.value = false;
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = undefined;
      }
      return;
    }
    if (wasVisible !== true) return;
    closing.value = true;
    closeTimer = setTimeout(() => {
      closeTimer = undefined;
      closing.value = false;
    }, 180);
  },
);

onUnmounted(() => {
  if (closeTimer) clearTimeout(closeTimer);
});
</script>

<template>
  <view
    v-if="visible || closing"
    class="mask"
    :class="{ 'is-closing': closing }"
    @click="emit('close')"
  >
    <view class="modal" :class="{ 'is-closing': closing }" @click.stop>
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
  animation: ld-mask-in 0.16s ease-out both;
}

.mask.is-closing {
  animation: ld-mask-out 0.18s ease-in both;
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
  animation: ld-modal-in 0.22s var(--ld-ease-arrive) both;
}

.modal.is-closing {
  animation: ld-modal-out 0.18s ease-in both;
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

@keyframes ld-mask-in {
  from {
    opacity: 0;
  }
}

@keyframes ld-mask-out {
  to {
    opacity: 0;
  }
}

/* 整块从上方落下，不做缩放，避免像素描边在动画里发虚 */
@keyframes ld-modal-in {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
}

@keyframes ld-modal-out {
  to {
    opacity: 0;
    transform: translateY(-6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .mask,
  .modal,
  .mask.is-closing,
  .modal.is-closing {
    animation: none;
  }
}
</style>
