import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { textFor, type UiMode, type UiText } from '@/domain/uiText';
import { readAdventureMode, writeAdventureMode } from '@/platform/uiPrefs';
import { appLocale } from '@/i18n';

/**
 * 冒险模式总开关：关闭时使用普通待办文案，并隐藏经验与等级。
 * 经验与等级数据仍照常记录，重新开启后可以看到历史。
 */
export const useUiModeStore = defineStore('uiMode', () => {
  const mode = ref<UiMode>(readAdventureMode() ? 'adventure' : 'plain');
  const isAdventure = computed(() => mode.value === 'adventure');
  const showXp = computed(() => mode.value === 'adventure');
  const labels = computed<UiText>(() => textFor(mode.value, appLocale.value));

  function setAdventure(next: boolean): void {
    const nextMode: UiMode = next ? 'adventure' : 'plain';
    if (nextMode === mode.value) return;
    mode.value = nextMode;
    writeAdventureMode(next);
  }

  return {
    mode,
    isAdventure,
    showXp,
    labels,
    setAdventure,
  };
});
