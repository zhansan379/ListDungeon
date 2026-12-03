<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import ThemeIcon from '@/components/ThemeIcon.vue';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    images: string[];
    index?: number;
  }>(),
  { index: 0 },
);

const emit = defineEmits<{
  'update:visible': [boolean];
  'update:index': [number];
}>();

const rotated = ref(false);
const scale = ref(1);
const system = ref({ width: 375, height: 667, statusBar: 20 });

watch(
  () => props.visible,
  (value) => {
    if (!value) return;
    try {
      const info = uni.getSystemInfoSync();
      system.value = {
        width: info.windowWidth,
        height: info.windowHeight,
        statusBar: info.statusBarHeight ?? 20,
      };
    } catch {
      // 取不到尺寸时保留默认值
    }
    rotated.value = false;
    scale.value = 1;
  },
);

watch(
  () => props.index,
  () => {
    scale.value = 1;
  },
);

const current = computed(() => props.images[props.index] ?? '');

const stageStyle = computed(() => {
  const width = rotated.value ? system.value.height : system.value.width;
  const height = rotated.value ? system.value.width : system.value.height;
  return {
    width: `${width}px`,
    height: `${height}px`,
    marginLeft: `${-width / 2}px`,
    marginTop: `${-height / 2}px`,
    transform: rotated.value ? 'rotate(90deg)' : 'none',
  };
});

const barStyle = computed(() => ({
  paddingTop: `${system.value.statusBar + 6}px`,
}));

function close(): void {
  emit('update:visible', false);
}

function go(step: number): void {
  const next = props.index + step;
  if (next < 0 || next >= props.images.length) return;
  emit('update:index', next);
}

function toggleRotate(): void {
  rotated.value = !rotated.value;
  scale.value = 1;
}

function toggleZoom(): void {
  scale.value = scale.value > 1.2 ? 1 : 2.5;
}
</script>

<template>
  <view
    v-if="visible"
    class="viewer"
    @touchstart.stop
    @touchend.stop
    @touchmove.stop.prevent
  >
    <view class="stage" :style="stageStyle">
      <movable-area class="area">
        <movable-view
          class="move"
          direction="all"
          :scale="true"
          :scale-min="1"
          :scale-max="4"
          :scale-value="scale"
          :out-of-bounds="false"
          :animation="true"
          @click="toggleZoom"
        >
          <image class="image" :src="current" mode="aspectFit" />
        </movable-view>
      </movable-area>
    </view>

    <view class="bar" :style="barStyle">
      <ThemeIcon
        class="bar-btn"
        name="close"
        glyph="✕"
        :size="20"
        tone="current"
        @click="close"
      />
      <text class="bar-count">{{ index + 1 }} / {{ images.length }}</text>
      <ThemeIcon
        class="bar-btn"
        name="rotate"
        glyph="⟳"
        :size="20"
        tone="current"
        @click="toggleRotate"
      />
    </view>

    <template v-if="images.length > 1">
      <view class="nav nav-left" @click="go(-1)">
        <ThemeIcon name="arrow-left" glyph="‹" :size="24" tone="current" />
      </view>
      <view class="nav nav-right" @click="go(1)">
        <ThemeIcon name="arrow-right" glyph="›" :size="24" tone="current" />
      </view>
    </template>
  </view>
</template>

<style scoped>
.viewer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 300;
  overflow: hidden;
  background-color: #000;
}

.stage {
  position: absolute;
  top: 50%;
  left: 50%;
  transform-origin: center center;
}

.area {
  width: 100%;
  height: 100%;
}

.move {
  width: 100%;
  height: 100%;
}

.image {
  width: 100%;
  height: 100%;
}

.bar {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 10px;
  padding-bottom: 6px;
  padding-left: 10px;
  background: linear-gradient(rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0));
}

.bar-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  font-size: var(--ld-fs-icon);
  line-height: 40px;
  color: rgba(255, 255, 255, 0.92);
  text-align: center;
}

.bar-count {
  font-size: var(--ld-fs-caption);
  color: rgba(255, 255, 255, 0.7);
}

.nav {
  position: absolute;
  top: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 56px;
  margin-top: -28px;
  font-size: var(--ld-fs-display);
  line-height: 56px;
  color: rgba(255, 255, 255, 0.85);
  text-align: center;
  background-color: rgba(0, 0, 0, 0.28);
}

.nav-left {
  left: 0;
  border-top-right-radius: 8px;
  border-bottom-right-radius: 8px;
}

.nav-right {
  right: 0;
  border-top-left-radius: 8px;
  border-bottom-left-radius: 8px;
}
</style>
