<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import PixelButton from './PixelButton.vue';
import PixelInput from './PixelInput.vue';
import PixelModal from './PixelModal.vue';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    title: string;
    value: number;
    min?: number;
    max?: number;
    unit?: string;
  }>(),
  {
    min: 0,
    max: 999,
    unit: '',
  },
);

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'confirm', value: number): void;
}>();

const { t } = useI18n();
const draft = ref('');

watch(
  () => props.visible,
  (visible) => {
    if (visible) draft.value = String(props.value);
  },
);

function confirm(): void {
  const parsed = Number(draft.value);
  const base = Number.isFinite(parsed) ? parsed : props.value;
  const clamped = Math.min(props.max, Math.max(props.min, Math.round(base)));
  emit('confirm', clamped);
}
</script>

<template>
  <PixelModal :visible="visible" :title="title" @close="emit('close')">
    <view class="nd-field">
      <view class="nd-input-wrap">
        <PixelInput
          v-model="draft"
          type="number"
          :maxlength="3"
          confirm-type="done"
          @confirm="confirm"
        />
      </view>
      <text v-if="unit" class="nd-unit">{{ unit }}</text>
    </view>
    <text class="nd-range">{{ min }}–{{ max }}</text>
    <view class="modal-actions nd-actions">
      <PixelButton variant="ghost" @click="emit('close')">{{
        t('common.cancel')
      }}</PixelButton>
      <PixelButton @click="confirm">{{ t('common.confirm') }}</PixelButton>
    </view>
  </PixelModal>
</template>

<style scoped>
.nd-field {
  display: flex;
  align-items: center;
}

.nd-input-wrap {
  flex: 1;
  min-width: 0;
}

.nd-unit {
  flex-shrink: 0;
  margin-left: 8px;
  font-size: var(--ld-fs-body-sm);
  color: var(--ld-muted);
}

.nd-range {
  display: block;
  margin-top: 6px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.nd-actions {
  margin-top: 16px;
}
</style>
