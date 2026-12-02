<template>
  <view
    class="drag-scroll-lock"
    :active="active ? 1 : 0"
    :change:active="dragLock.onActiveChange"
  />
</template>

<script lang="ts">
import { defineComponent } from 'vue';

/**
 * 拖拽期间锁住页面滚动。
 * App 端逻辑层无法拦截 WebView 的原生滚动，必须在 renderjs 里用
 * 非 passive 的 touchmove 监听 preventDefault；H5 也复用同一套逻辑。
 */
export default defineComponent({
  name: 'DragScrollLock',
  props: {
    active: {
      type: Boolean,
      default: false,
    },
  },
});
</script>

<script module="dragLock" lang="renderjs">
export default {
  data() {
    return {
      locked: false,
      handler: null,
    };
  },
  mounted() {
    // 逻辑层的 preventDefault 拦不住 App 的 WebView 原生滚动，
    // 只能在视图层挂非 passive 的 touchmove 监听来阻止页面跟随手指移动。
    this.handler = (event) => {
      if (this.locked && event.cancelable) event.preventDefault();
    };
    document.addEventListener('touchmove', this.handler, {
      passive: false,
      capture: true,
    });
  },
  beforeUnmount() {
    if (!this.handler) return;
    document.removeEventListener('touchmove', this.handler, {
      capture: true,
    });
    this.handler = null;
  },
  methods: {
    onActiveChange(value) {
      this.locked = Boolean(value);
    },
  },
};
</script>

<style scoped>
.drag-scroll-lock {
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}
</style>
