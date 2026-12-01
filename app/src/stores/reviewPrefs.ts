import { ref } from 'vue';
import { defineStore } from 'pinia';

export type ReviewMode = 'buttons' | 'gesture';

const STORAGE_KEY = 'listdungeon.reviewMode';

function readStoredMode(): ReviewMode {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY);
    return raw === 'buttons' ? 'buttons' : 'gesture';
  } catch {
    return 'gesture';
  }
}

export const useReviewPrefsStore = defineStore('reviewPrefs', () => {
  const mode = ref<ReviewMode>(readStoredMode());

  function setMode(next: ReviewMode): void {
    if (next === mode.value) return;
    mode.value = next;
    try {
      uni.setStorageSync(STORAGE_KEY, next);
    } catch {
      // 存储失败不影响本次会话
    }
  }

  function toggleMode(): void {
    setMode(mode.value === 'gesture' ? 'buttons' : 'gesture');
  }

  return {
    mode,
    setMode,
    toggleMode,
  };
});
