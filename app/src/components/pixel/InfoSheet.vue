<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import ThemeIcon from '@/components/ThemeIcon.vue';

const props = defineProps<{
  visible: boolean;
  title: string;
}>();

const emit = defineEmits<{
  (event: 'close'): void;
}>();

/** 出场动画期间保持挂载，播完再通知父级卸载 */
const closing = ref(false);
let closeTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    closing.value = false;
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = undefined;
    }
  },
);

onUnmounted(() => {
  if (closeTimer) clearTimeout(closeTimer);
});

function requestClose(): void {
  if (closing.value) return;
  closing.value = true;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    closeTimer = undefined;
    closing.value = false;
    emit('close');
  }, 200);
}
</script>

<template>
  <view
    v-if="visible"
    class="is-mask"
    :class="{ 'is-closing': closing }"
    @click="requestClose"
  />
  <view v-if="visible" class="is-sheet" :class="{ 'is-closing': closing }">
    <view class="is-grip" />
    <view class="is-head">
      <text class="is-title">{{ title }}</text>
      <view class="is-close" @click="requestClose">
        <ThemeIcon
          class="is-close-x"
          name="close"
          glyph="✕"
          :size="14"
          tone="muted"
        />
      </view>
    </view>
    <view class="is-body">
      <slot />
    </view>
  </view>
</template>

<style scoped>
.is-mask {
  position: fixed;
  inset: 0;
  z-index: 70;
  background-color: var(--ld-mask);
  animation: is-fade-in 0.18s ease-out;
}

.is-mask.is-closing {
  animation: is-fade-out 0.2s ease-in forwards;
}

.is-sheet {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 80;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 8px 18px calc(18px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
  will-change: transform;
  animation: is-slide-up 0.3s var(--ld-ease-touch);
}

.is-sheet.is-closing {
  animation: is-slide-down 0.2s ease-in forwards;
}

.is-grip {
  width: 36px;
  height: 3px;
  margin: 0 auto 10px;
  background-color: var(--ld-line);
  border-radius: 999px;
}

.is-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.is-title {
  font-size: var(--ld-fs-bar-title);
  font-weight: 600;
  color: var(--ld-ink);
}

.is-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
}

.is-close-x {
  font-size: var(--ld-fs-caption);
  line-height: 1;
  color: var(--ld-muted);
}

.is-body {
  margin-top: 6px;
}

@keyframes is-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes is-fade-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes is-slide-up {
  from {
    transform: translate3d(0, 100%, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes is-slide-down {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(0, 100%, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-mask,
  .is-sheet,
  .is-mask.is-closing,
  .is-sheet.is-closing {
    animation: none;
  }
}
</style>
