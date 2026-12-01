<script lang="ts">
export interface ActionSheetItem {
  key: string;
  label: string;
  /** 方形图标，传入后整张面板切换为图标样式 */
  icon?: string;
  /** 次要说明，仅图标样式显示 */
  desc?: string;
  /** 行首小字，例如等级 */
  meta?: string;
  danger?: boolean;
}
</script>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    items: ActionSheetItem[];
    /** 传空字符串隐藏取消行，点遮罩关闭 */
    cancelText?: string;
    /** 选中项打勾 */
    selectedKey?: string;
    /** 列表超过上限时出现内部滚动 */
    scroll?: boolean;
    maxListHeight?: number;
    title?: string;
    note?: string;
  }>(),
  {
    cancelText: '取消',
    selectedKey: '',
    scroll: false,
    maxListHeight: 320,
    title: '',
    note: '',
  },
);

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'select', key: string): void;
}>();

const iconMode = computed(() => props.items.some((item) => Boolean(item.icon)));
const listHeight = computed(() =>
  Math.min(props.maxListHeight, props.items.length * 50),
);

/** 出场动画期间保持挂载，播完再通知父级卸载 */
const closing = ref(false);
let closeTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return;
    closing.value = false;
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = undefined;
    }
  },
);

onUnmounted(() => {
  if (closeTimer) clearTimeout(closeTimer);
});

function requestClose(): void {
  if (closing.value) return;
  closing.value = true;
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    closeTimer = undefined;
    closing.value = false;
    emit('close');
  }, 200);
}

function select(item: ActionSheetItem): void {
  emit('select', item.key);
  requestClose();
}
</script>

<template>
  <view
    v-if="visible"
    class="as-mask"
    :class="{ 'is-closing': closing }"
    @click="requestClose"
  />
  <view
    v-if="visible"
    class="as-sheet"
    :class="[iconMode ? 'is-icon' : 'is-row', { 'is-closing': closing }]"
  >
    <view v-if="title" class="as-head">
      <text class="as-head-title">{{ title }}</text>
      <text v-if="note" class="as-head-note">{{ note }}</text>
    </view>

    <scroll-view
      v-if="scroll"
      scroll-y
      class="as-scroll"
      :style="{ height: listHeight + 'px' }"
    >
      <view
        v-for="item in items"
        :key="item.key"
        class="as-item"
        :class="{ 'is-danger': item.danger }"
        @click="select(item)"
      >
        <view v-if="iconMode" class="as-icon">{{ item.icon }}</view>
        <text v-if="item.meta" class="as-meta">{{ item.meta }}</text>
        <view class="as-copy">
          <text class="as-title">{{ item.label }}</text>
          <text v-if="item.desc" class="as-desc">{{ item.desc }}</text>
        </view>
        <text v-if="selectedKey === item.key" class="as-check">✓</text>
      </view>
    </scroll-view>

    <view v-else>
      <view
        v-for="item in items"
        :key="item.key"
        class="as-item"
        :class="{ 'is-danger': item.danger }"
        @click="select(item)"
      >
        <view v-if="iconMode" class="as-icon">{{ item.icon }}</view>
        <text v-if="item.meta" class="as-meta">{{ item.meta }}</text>
        <view class="as-copy">
          <text class="as-title">{{ item.label }}</text>
          <text v-if="item.desc" class="as-desc">{{ item.desc }}</text>
        </view>
        <text v-if="selectedKey === item.key" class="as-check">✓</text>
      </view>
    </view>

    <view v-if="cancelText" class="as-cancel" @click="requestClose">
      {{ cancelText }}
    </view>
  </view>
</template>

<style scoped>
.as-mask {
  position: fixed;
  inset: 0;
  z-index: 70;
  background-color: var(--ld-mask);
  animation: as-fade-in 0.18s ease-out;
}

.as-mask.is-closing {
  animation: as-fade-out 0.2s ease-in forwards;
}

.as-sheet {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 80;
  width: 100%;
  max-width: 560px;
  margin-right: auto;
  margin-left: auto;
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-stroke);
  border-radius: var(--ld-radius) var(--ld-radius) 0 0;
  box-shadow: 0 -8px 24px var(--ld-shadow);
  will-change: transform;
  animation: as-slide-up 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}

.as-sheet.is-closing {
  animation: as-slide-down 0.2s ease-in forwards;
}

.as-sheet.is-row {
  padding: 12px 0 calc(12px + env(safe-area-inset-bottom));
}

.as-sheet.is-icon {
  padding: 12px 16px calc(16px + env(safe-area-inset-bottom));
}

.as-head {
  display: flex;
  align-items: baseline;
  padding: 4px 4px 10px;
}

.as-head-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.as-head-note {
  flex-shrink: 0;
  margin-left: 6px;
  font-size: 11px;
  color: var(--ld-muted);
}

.as-scroll {
  width: 100%;
}

.is-row .as-item {
  display: flex;
  align-items: center;
  height: 50px;
  padding: 0 16px;
  border-bottom: 1px solid var(--ld-line);
}

.is-icon .as-item {
  display: flex;
  align-items: center;
  padding: 12px 4px;
  border-bottom: 1px dashed var(--ld-line);
}

.is-icon .as-item:last-child {
  border-bottom: 0;
}

.as-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  margin-right: 12px;
  font-size: 20px;
  color: var(--ld-accent-deep);
  background-color: var(--ld-accent-soft);
  border: 1px solid var(--ld-accent);
}

.as-item.is-danger .as-icon {
  color: var(--ld-danger-text);
  background-color: var(--ld-danger-soft);
  border-color: var(--ld-danger);
}

.as-meta {
  flex-shrink: 0;
  margin-right: 8px;
  font-size: 11px;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.as-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.is-row .as-title {
  display: block;
  overflow: hidden;
  font-size: 14px;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.is-icon .as-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-ink);
}

.as-item.is-danger .as-title {
  color: var(--ld-danger-text);
}

.as-desc {
  margin-top: 3px;
  font-size: 10px;
  color: var(--ld-muted);
}

.as-check {
  flex-shrink: 0;
  margin-left: 8px;
  font-size: 14px;
  font-weight: 700;
  color: var(--ld-accent-deep);
}

.as-cancel {
  margin-top: 8px;
  padding: 14px 0;
  font-size: 14px;
  text-align: center;
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-line);
}

.is-icon .as-cancel {
  margin-right: -16px;
  margin-left: -16px;
}

@keyframes as-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes as-fade-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes as-slide-up {
  from {
    transform: translate3d(0, 100%, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes as-slide-down {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(0, 100%, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .as-mask,
  .as-sheet,
  .as-mask.is-closing,
  .as-sheet.is-closing {
    animation: none;
  }
}
</style>
