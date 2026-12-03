import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { BuiltinDeck } from '@/data/builtinDecks';
import { useSkillStore } from '@/stores/skill';
import { useUiModeStore } from '@/stores/uiMode';

/**
 * 内置卡组的“添加 / 添加副本 / 更新”动作，
 * builtin 介绍页与 preview 页共用，避免两份 Toast 与状态机。
 */
export function useBuiltinDeckActions(deck: () => BuiltinDeck | null) {
  const skill = useSkillStore();
  const ui = useUiModeStore();
  const { t } = useI18n();
  const adding = ref(false);
  const updating = ref(false);
  const existingId = ref('');
  const existingVersion = ref(0);

  async function refreshExisting(): Promise<void> {
    const item = deck();
    if (!item) {
      existingId.value = '';
      existingVersion.value = 0;
      return;
    }
    const id = await skill.findBuiltinDeckId(item);
    existingId.value = id ?? '';
    if (!id) {
      existingVersion.value = 0;
      return;
    }
    await skill.loadDecks();
    const summary = skill.decks.find((entry) => entry.deck.id === id);
    existingVersion.value = summary?.deck.builtin_version ?? 0;
  }

  async function addDeck(): Promise<void> {
    const item = deck();
    if (!item || adding.value || existingId.value) return;
    adding.value = true;
    try {
      const id = await skill.addBuiltinDeck(item);
      if (id) {
        existingId.value = id;
        await refreshExisting();
        uni.showToast({ title: ui.labels.addedDeck, icon: 'none' });
      } else {
        uni.showToast({
          title: t('skill.builtinActions.addFailed'),
          icon: 'none',
        });
      }
    } finally {
      adding.value = false;
    }
  }

  async function addCopy(): Promise<void> {
    const item = deck();
    if (!item || adding.value) return;
    adding.value = true;
    try {
      const id = await skill.addBuiltinDeck(item, { allowDuplicate: true });
      if (id) {
        await skill.loadDecks();
        uni.showToast({ title: ui.labels.addedCopy, icon: 'none' });
      } else {
        uni.showToast({
          title: t('skill.builtinActions.addFailed'),
          icon: 'none',
        });
      }
    } finally {
      adding.value = false;
    }
  }

  async function updateDeck(): Promise<void> {
    const item = deck();
    if (!item || !existingId.value || updating.value) return;
    updating.value = true;
    try {
      const ok = await skill.syncBuiltinDeck(existingId.value, item);
      if (ok) {
        await refreshExisting();
        uni.showToast({
          title: t('skill.builtinActions.updated'),
          icon: 'none',
        });
      } else {
        uni.showToast({
          title: t('skill.builtinActions.updateFailed'),
          icon: 'none',
        });
      }
    } finally {
      updating.value = false;
    }
  }

  return {
    adding,
    updating,
    existingId,
    existingVersion,
    refreshExisting,
    addDeck,
    addCopy,
    updateDeck,
  };
}
