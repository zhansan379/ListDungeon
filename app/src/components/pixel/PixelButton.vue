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
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  box-shadow:
    inset -2px -2px 0 var(--ld-btn-shade),
    inset 2px 2px 0 var(--ld-btn-gloss);
  font-size: var(--ld-fs-body);
  font-weight: 700;
  letter-spacing: 1px;
}

.is-primary {
  background-color: var(--ld-accent);
  color: var(--ld-on-accent);
}

.is-ghost {
  background-color: var(--ld-panel);
  color: var(--ld-ink);
}

.is-danger {
  background-color: var(--ld-danger);
  color: var(--ld-on-danger);
}

.is-block {
  width: 100%;
}

.is-disabled {
  opacity: 0.45;
}
</style>
