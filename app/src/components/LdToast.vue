<script setup lang="ts">
defineProps<{ text: string }>();
</script>

<template>
  <view class="toast">
    <text class="toast-text">{{ text }}</text>
  </view>
</template>
