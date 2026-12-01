<script setup lang="ts">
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
        <text class="close" @click="emit('close')">×</text>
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
  padding: 0 4px;
  font-size: var(--ld-fs-icon);
  line-height: 1;
  color: var(--ld-muted);
}

.body {
  padding-top: 12px;
}
</style>
