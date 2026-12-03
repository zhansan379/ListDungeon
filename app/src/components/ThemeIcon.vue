<script setup lang="ts">
import { computed } from 'vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';

type Tone =
  | 'ink'
  | 'muted'
  | 'soft'
  | 'accent'
  | 'on-accent'
  | 'danger'
  | 'warn'
  | 'current';

const props = withDefaults(
  defineProps<{
    /** 像素图标名，羊皮卷使用 */
    name: string;
    /** 晴空使用的字符图标，例如 ‹ › ⋯ */
    glyph?: string;
    size?: number;
    tone?: Tone;
  }>(),
  {
    glyph: '',
    size: 16,
    tone: 'current',
  },
);

const glyphStyle = computed(() => ({
  fontSize: `${props.size}px`,
}));
</script>

<template>
  <view class="theme-icon">
    <text v-if="glyph" class="theme-icon-glyph" :style="glyphStyle">{{
      glyph
    }}</text>
    <PixelIcon
      class="theme-icon-pixel"
      :name="name"
      :size="size"
      :tone="tone"
    />
  </view>
</template>

<style scoped>
.theme-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  line-height: 1;
  vertical-align: middle;
}

.theme-icon-glyph {
  line-height: 1;
}

.theme-icon-pixel {
  display: none;
}

.theme-paper .theme-icon-pixel {
  display: block;
}

.theme-paper .theme-icon-glyph {
  display: none;
}
</style>
