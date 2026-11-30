<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'ghost' | 'danger';
    disabled?: boolean;
    block?: boolean;
  }>(),
  {
    variant: 'primary',
    disabled: false,
    block: false,
  },
);

const emit = defineEmits<{ click: [] }>();

function handleClick(): void {
  if (!props.disabled) emit('click');
}
</script>

<template>
  <view
    class="pixel-btn"
    :class="[`is-${variant}`, { 'is-block': block, 'is-disabled': disabled }]"
    @click="handleClick"
  >
    <slot />
  </view>
</template>

<style scoped>
.pixel-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 16px;
  border: 2px solid #3b3a36;
  box-shadow:
    inset -2px -2px 0 rgba(59, 58, 54, 0.22),
    inset 2px 2px 0 rgba(255, 253, 247, 0.5);
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 1px;
}

.is-primary {
  background-color: #6b7f63;
  color: #fbf7ed;
}

.is-ghost {
  background-color: #fbf7ed;
  color: #3b3a36;
}

.is-danger {
  background-color: #b96a5b;
  color: #fbf7ed;
}

.is-block {
  width: 100%;
}

.is-disabled {
  opacity: 0.45;
}
</style>
