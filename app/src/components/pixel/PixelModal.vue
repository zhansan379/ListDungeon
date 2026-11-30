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
  background-color: rgba(59, 58, 54, 0.55);
}

.modal {
  width: 100%;
  max-width: 360px;
  padding: 16px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 10px;
  border-bottom: 2px solid #3b3a36;
}

.title {
  font-size: 16px;
  font-weight: 700;
  color: #3b3a36;
}

.close {
  padding: 0 4px;
  font-size: 20px;
  line-height: 1;
  color: #8a8175;
}

.body {
  padding-top: 12px;
}
</style>
