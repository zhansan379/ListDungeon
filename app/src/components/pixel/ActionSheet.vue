<script lang="ts">
export interface ActionSheetItem {
  key: string;
  label: string;
  /** 行首小字，例如等级 */
  meta?: string;
  /** 行首像素图标名 */
  icon?: string;
  danger?: boolean;
}
</script>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';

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
  <view v-if="visible" class="as-sheet" :class="{ 'is-closing': closing }">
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
        <PixelIcon
          v-if="item.icon"
          :name="item.icon"
          :size="16"
          :tone="item.danger ? 'danger' : 'soft'"
          class="as-icon as-pixel"
        />
        <text v-if="item.meta" class="as-meta">{{ item.meta }}</text>
        <text class="as-title">{{ item.label }}</text>
        <text v-if="selectedKey === item.key" class="as-check as-legacy"
          >✓</text
        >
        <PixelIcon
          v-if="selectedKey === item.key"
          name="check"
          :size="14"
          tone="accent"
          class="as-check as-pixel"
        />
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
        <PixelIcon
          v-if="item.icon"
          :name="item.icon"
          :size="16"
          :tone="item.danger ? 'danger' : 'soft'"
          class="as-icon as-pixel"
        />
        <text v-if="item.meta" class="as-meta">{{ item.meta }}</text>
        <text class="as-title">{{ item.label }}</text>
        <text v-if="selectedKey === item.key" class="as-check as-legacy"
          >✓</text
        >
        <PixelIcon
          v-if="selectedKey === item.key"
          name="check"
          :size="14"
          tone="accent"
          class="as-check as-pixel"
        />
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
  padding: 12px 0 calc(12px + env(safe-area-inset-bottom));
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

.as-head {
  display: flex;
  align-items: baseline;
  padding: 4px 16px 10px;
}

.as-head-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-bar-title);
  font-weight: 600;
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.as-head-note {
  flex-shrink: 0;
  margin-left: 6px;
  font-size: var(--ld-fs-note);
  color: var(--ld-muted);
}

.as-scroll {
  width: 100%;
}

.as-item {
  display: flex;
  align-items: center;
  height: 50px;
  padding: 0 16px;
  border-bottom: 1px solid var(--ld-line);
}

.as-meta {
  flex-shrink: 0;
  margin-right: 8px;
  font-size: var(--ld-fs-note);
  font-weight: 600;
  color: var(--ld-accent-deep);
}

.as-icon {
  margin-right: 8px;
}

.as-pixel {
  display: none;
}

.theme-paper .as-pixel {
  display: block;
}

.theme-paper .as-legacy {
  display: none;
}

.as-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--ld-fs-body);
  color: var(--ld-ink);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.as-item.is-danger .as-title {
  color: var(--ld-danger-text);
}

.as-check {
  flex-shrink: 0;
  margin-left: 8px;
  font-size: var(--ld-fs-icon-xs);
  font-weight: 700;
  line-height: 1;
  color: var(--ld-accent-deep);
}

.as-cancel {
  margin-top: 8px;
  padding: 14px 0;
  font-size: var(--ld-fs-body);
  text-align: center;
  color: var(--ld-ink);
  background-color: var(--ld-panel);
  border-top: var(--ld-stroke-w) solid var(--ld-line);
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
