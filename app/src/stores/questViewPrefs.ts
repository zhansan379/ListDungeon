import { ref } from 'vue';
import { defineStore } from 'pinia';

const ENABLED_KEY = 'listdungeon.quadrantEnabled';

function readEnabled(): boolean {
  try {
    return uni.getStorageSync(ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

/** 四象限是可选功能：关闭时不渲染入口和色条，也不影响现有任务。 */
export const useQuestViewPrefsStore = defineStore('questViewPrefs', () => {
  const quadrantEnabled = ref(readEnabled());

  function setQuadrantEnabled(next: boolean): void {
    if (next === quadrantEnabled.value) return;
    quadrantEnabled.value = next;
    try {
      uni.setStorageSync(ENABLED_KEY, next ? '1' : '0');
    } catch {
      // 存储失败不影响本次会话
    }
  }

  return {
    quadrantEnabled,
    setQuadrantEnabled,
  };
});
