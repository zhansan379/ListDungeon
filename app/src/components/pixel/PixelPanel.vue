<template>
  <view class="pixel-panel">
    <slot />
  </view>
</template>

<style scoped>
.pixel-panel {
  padding: 14px;
  background-color: #fbf7ed;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 #d8cfc0,
    inset 2px 2px 0 #fffdf7;
}
</style>
