<template>
  <view class="pixel-panel">
    <slot />
  </view>
</template>

<style scoped>
.pixel-panel {
  padding: 14px;
  background-color: var(--ld-panel);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-bevel-dark),
    inset 2px 2px 0 var(--ld-bevel-light);
}
</style>
