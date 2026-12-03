<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import NumberDialog from '@/components/pixel/NumberDialog.vue';
import PixelButton from '@/components/pixel/PixelButton.vue';
import type { FocusMode } from '@/domain/focus';

const props = defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'start', payload: { mode: FocusMode; minutes: number }): void;
}>();

const PRESET_MINUTES = [25, 35, 45];
const { t } = useI18n();

const mode = ref<FocusMode>('countdown');
const minutes = ref(25);
const customMinutes = ref(45);
const customSelected = ref(false);
const customDialog = ref(false);
const closing = ref(false);
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const hint = computed(() => t('focus.setup.hint', { minutes: minutes.value }));

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    closing.value = false;
    mode.value = 'countdown';
    minutes.value = 25;
    customSelected.value = false;
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = undefined;
    }
  },
);

function chooseMinutes(value: number): void {
  if (value === -1) {
    customDialog.value = true;
    return;
  }
  customSelected.value = false;
  minutes.value = value;
}

function confirmCustom(value: number): void {
  customMinutes.value = value;
  minutes.value = value;
  customSelected.value = true;
  customDialog.value = false;
}

function requestClose(): void {
  if (closing.value) return;
  closing.value = true;
  closeTimer = setTimeout(() => {
    closeTimer = undefined;
    closing.value = false;
    emit('close');
  }, 180);
}

function start(): void {
  emit('start', { mode: mode.value, minutes: minutes.value });
}
</script>

<template>
  <view
    v-if="visible"
    class="fss-mask"
    :class="{ 'is-closing': closing }"
    @click="requestClose"
  />
  <view v-if="visible" class="fss-sheet" :class="{ 'is-closing': closing }">
    <text class="fss-label">{{ t('focus.setup.method') }}</text>
    <view class="fss-options">
      <view
        class="fss-option"
        :class="{ 'is-active': mode === 'countdown' }"
        @click="mode = 'countdown'"
      >
        <text class="fss-option-title">{{ t('focus.setup.countdown') }}</text>
        <text class="fss-option-sub">{{ t('focus.setup.pomodoro') }}</text>
      </view>
      <view
        class="fss-option"
        :class="{ 'is-active': mode === 'stopwatch' }"
        @click="mode = 'stopwatch'"
      >
        <text class="fss-option-title">{{ t('focus.setup.stopwatch') }}</text>
        <text class="fss-option-sub">{{ t('focus.setup.stopwatchSub') }}</text>
      </view>
    </view>

    <template v-if="mode === 'countdown'">
      <text class="fss-label">{{ t('focus.setup.duration') }}</text>
      <view class="fss-options fss-minutes">
        <view
          v-for="value in PRESET_MINUTES"
          :key="value"
          class="fss-option fss-minute"
          :class="{ 'is-active': minutes === value && !customSelected }"
          @click="chooseMinutes(value)"
        >
          <text class="fss-minute-num">{{ value }}</text>
          <text class="fss-minute-unit">{{ t('focus.setup.minutes') }}</text>
        </view>
        <view
          class="fss-option fss-minute"
          :class="{ 'is-active': customSelected }"
          @click="chooseMinutes(-1)"
        >
          <text class="fss-minute-num">{{
            customSelected ? minutes : t('focus.setup.custom')
          }}</text>
          <text v-if="customSelected" class="fss-minute-unit">{{
            t('focus.setup.minutes')
          }}</text>
        </view>
      </view>
      <text class="fss-hint">{{ hint }}</text>
    </template>
    <text v-else class="fss-hint fss-hint-stopwatch">{{
      t('focus.setup.stopwatchHint')
    }}</text>

    <PixelButton block @click="start">{{ t('focus.setup.start') }}</PixelButton>
  </view>

  <NumberDialog
    :visible="customDialog"
    :title="t('focus.setup.customTitle')"
    :value="customMinutes"
    :min="1"
    :max="180"
    :unit="t('focus.setup.minutes')"
    @close="customDialog = false"
    @confirm="confirmCustom"
  />
</template>

<style scoped>
.fss-mask {
  position: fixed;
  inset: 0;
  z-index: 84;
  background-color: var(--ld-mask);
  animation: fss-fade-in 0.16s ease-out both;
}

.fss-mask.is-closing {
  animation: fss-fade-out 0.18s ease-in both;
}

.fss-sheet {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 85;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  padding: 20px 16px calc(18px + env(safe-area-inset-bottom));
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -10px 28px var(--ld-shadow);
  animation: fss-slide-up 0.28s var(--ld-ease-touch) both;
}

.fss-sheet.is-closing {
  animation: fss-slide-down 0.18s ease-in both;
}

.fss-label {
  display: block;
  font-size: var(--ld-fs-body);
  font-weight: 600;
  color: var(--ld-ink);
}

.fss-label + .fss-options {
  margin-top: 8px;
}

.fss-options {
  display: flex;
  gap: 8px;
}

.fss-options + .fss-label {
  margin-top: 20px;
}

.fss-option {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 64px;
  padding: 8px 6px;
  background-color: var(--ld-bg-alt);
  border: var(--ld-stroke-w) solid var(--ld-line);
  border-radius: var(--ld-radius);
}

.fss-option.is-active {
  background-color: var(--ld-accent-soft);
  border-color: var(--ld-accent);
  box-shadow: inset 0 0 0 1px var(--ld-accent);
}

.fss-option-title {
  font-size: var(--ld-fs-body);
  font-weight: 600;
  color: var(--ld-ink);
}

.fss-option-sub {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.fss-minutes {
  gap: 6px;
}

.fss-minute {
  min-height: 60px;
}

.fss-minute-num {
  font-size: var(--ld-fs-section);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--ld-ink);
}

.fss-option.is-active .fss-minute-num,
.fss-option.is-active .fss-minute-unit {
  color: var(--ld-accent-deep);
}

.fss-minute-unit {
  font-size: var(--ld-fs-micro);
  color: var(--ld-muted);
}

.fss-hint {
  display: block;
  margin: 10px 0 18px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.fss-hint-stopwatch {
  margin-top: 12px;
}

@keyframes fss-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes fss-fade-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes fss-slide-up {
  from {
    transform: translate3d(0, 100%, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes fss-slide-down {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(0, 100%, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .fss-mask,
  .fss-sheet,
  .fss-mask.is-closing,
  .fss-sheet.is-closing {
    animation: none;
  }
}
</style>
