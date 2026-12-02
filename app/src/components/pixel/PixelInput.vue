<script setup lang="ts">
withDefaults(
  defineProps<{
    modelValue: string;
    placeholder?: string;
    maxlength?: number;
    type?: 'text' | 'number';
    confirmType?: 'done' | 'next' | 'search' | 'go' | 'send';
  }>(),
  {
    placeholder: '',
    maxlength: 140,
    type: 'text',
    confirmType: 'done',
  },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  confirm: [];
}>();

function onInput(event: { detail: { value: string } }): void {
  emit('update:modelValue', event.detail.value);
}
</script>

<template>
  <input
    class="pixel-input"
    :value="modelValue"
    :type="type"
    :placeholder="placeholder"
    :maxlength="maxlength"
    :confirm-type="confirmType"
    @input="onInput"
    @confirm="emit('confirm')"
  />
</template>

<style scoped>
.pixel-input {
  height: 44px;
  padding: 0 12px;
  background-color: var(--ld-surface);
  border: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius);
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
}

.pixel-input :deep(input) {
  width: 100%;
  height: 100%;
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
  background-color: transparent;
}
</style>
