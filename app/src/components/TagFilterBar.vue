<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import PixelIcon from '@/components/pixel/PixelIcon.vue';
import { useTaskTags } from '@/composables/useTaskTags';

interface TagFilterOption {
  tag: string;
  count: number;
}

const props = defineProps<{
  options: TagFilterOption[];
  active: string[];
}>();

const emit = defineEmits<{ toggle: [tag: string] }>();

const { colorOf } = useTaskTags();

const bumpTags = ref<string[]>([]);
let bumpTimer: ReturnType<typeof setTimeout> | undefined;

/** 点选标签或数量变化时，让数字跳一下。 */
function bump(tags: string[]): void {
  if (tags.length === 0) return;
  bumpTags.value = [...new Set([...bumpTags.value, ...tags])];
  if (bumpTimer) clearTimeout(bumpTimer);
  bumpTimer = setTimeout(() => {
    bumpTags.value = [];
  }, 420);
}

watch(
  () => props.options,
  (next, prev) => {
    const before = new Map(prev.map((item) => [item.tag, item.count]));
    bump(
      next
        .filter(
          (item) => before.has(item.tag) && before.get(item.tag) !== item.count,
        )
        .map((item) => item.tag),
    );
  },
);

onBeforeUnmount(() => {
  if (bumpTimer) clearTimeout(bumpTimer);
});

function onToggle(tag: string): void {
  bump([tag]);
  emit('toggle', tag);
}
</script>

<template>
  <scroll-view
    v-if="options.length"
    class="tag-filter-row"
    scroll-x
    :show-scrollbar="false"
  >
    <view class="tag-filter-track">
      <view
        v-for="option in options"
        :key="option.tag"
        class="tag-filter-chip"
        :class="{ 'is-active': active.includes(option.tag) }"
        @click="onToggle(option.tag)"
      >
        <view class="tag-filter-check">
          <text class="tag-filter-mark">✓</text>
          <PixelIcon
            class="tag-filter-pixel"
            name="check"
            :size="10"
            tone="on-accent"
          />
        </view>
        <view class="tag-dot" :class="`is-${colorOf(option.tag)}`" />
        <text class="tag-filter-label">{{ option.tag }}</text>
        <text
          class="tag-filter-count"
          :class="{ 'is-bump': bumpTags.includes(option.tag) }"
          >{{ option.count }}</text
        >
      </view>
    </view>
  </scroll-view>
</template>

<style scoped>
/* 标签筛选：选中后长出对勾并撑开，相邻标签自然让位 */
.tag-filter-row {
  width: 100%;
  height: 32px;
  white-space: nowrap;
}

.tag-filter-track {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding-right: 4px;
}

.tag-filter-chip {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  height: 26px;
  padding: 0 9px;
  margin-right: 8px;
  font-size: var(--ld-fs-note);
  line-height: 1;
  color: var(--ld-text-soft);
  background-color: var(--ld-bg-alt);
  border: 1px solid var(--ld-line);
  border-radius: var(--ld-radius);
  transition:
    background-color 0.22s ease,
    border-color 0.22s ease,
    color 0.22s ease;
}

.tag-filter-chip.is-active {
  color: var(--ld-on-accent);
  background-color: var(--ld-accent);
  border-color: var(--ld-accent);
}

.tag-filter-check {
  display: flex;
  align-items: center;
  width: 0;
  margin-right: 0;
  overflow: hidden;
  opacity: 0;
  transition:
    width 0.24s cubic-bezier(0.2, 0.8, 0.2, 1),
    margin-right 0.24s cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 0.16s ease;
}

.tag-filter-chip.is-active .tag-filter-check {
  width: 12px;
  margin-right: 3px;
  opacity: 1;
}

.tag-filter-chip .tag-dot {
  margin-right: 5px;
}

.tag-filter-mark {
  font-size: var(--ld-fs-micro);
  line-height: 1;
}

.tag-filter-pixel {
  display: none;
}

.theme-paper .tag-filter-pixel {
  display: block;
}

.theme-paper .tag-filter-mark {
  display: none;
}

.tag-filter-count {
  margin-left: 5px;
  font-size: var(--ld-fs-micro);
  line-height: 1;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}

.tag-filter-count.is-bump {
  animation: tag-filter-count-jump 0.4s cubic-bezier(0.2, 0.7, 0.3, 1);
}

@keyframes tag-filter-count-jump {
  0% {
    transform: translateY(0) scale(1);
  }
  32% {
    transform: translateY(-3px) scale(1.32);
  }
  62% {
    transform: translateY(1px) scale(0.92);
  }
  100% {
    transform: translateY(0) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .tag-filter-count.is-bump {
    animation: none;
  }
}
</style>
