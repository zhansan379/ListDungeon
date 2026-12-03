<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import SkillManagePage from '@/components/SkillManagePage.vue';
import { usePageTheme } from '@/composables/usePageTheme';
import { useSkillStore } from '@/stores/skill';
import { useUiModeStore } from '@/stores/uiMode';
import { navigateBackOr } from '@/utils/navigation';

const theme = usePageTheme();
const skill = useSkillStore();
const ui = useUiModeStore();
const { t } = useI18n();
const { deck, chapters, cards, loading, busy, error } = storeToRefs(skill);

const deckId = ref('');

const cardCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const item of cards.value) {
    const chapterId = item.card.chapter_id;
    if (!chapterId) continue;
    counts.set(chapterId, (counts.get(chapterId) ?? 0) + 1);
  }
  return counts;
});

const rows = computed(() =>
  chapters.value.map((chapter) => ({
    id: chapter.id,
    name: chapter.name,
    count: cardCounts.value.get(chapter.id) ?? 0,
  })),
);

const backLabel = computed(() => `← ${deck.value?.name ?? ui.labels.deck}`);

function back(): void {
  navigateBackOr({
    url: deckId.value
      ? `/pages/skill/study?deckId=${deckId.value}`
      : '/pages/skill/index',
    tab: !deckId.value,
  });
}

function retry(): void {
  void skill.loadDeck(deckId.value);
}

function createEntity(name: string): Promise<boolean> {
  return skill.addChapter(name);
}

function renameEntity(id: string, name: string): Promise<boolean> {
  return skill.renameChapter(id, name);
}

function removeEntity(id: string): Promise<boolean> {
  return skill.removeChapter(id);
}

function reorderEntities(orderedIds: string[]): Promise<boolean> {
  return skill.reorderChapterItems(orderedIds);
}

function deleteMessage(name: string): string {
  return t('skill.chapters.deleteContent', {
    name,
    record: ui.showXp ? t('common.xp') : t('common.records'),
  });
}

onLoad((options) => {
  deckId.value = typeof options?.deckId === 'string' ? options.deckId : '';
});

onShow(() => {
  if (!deckId.value) return;
  void skill.loadDeck(deckId.value);
});
</script>

<template>
  <SkillManagePage
    page-class="chapters-page"
    :theme-class="theme.themeClass"
    :back-label="backLabel"
    :title="t('skill.chapters.title')"
    :loading-text="t('skill.chapters.loading')"
    :empty-text="t('skill.chapters.empty')"
    :create-text="t('skill.chapters.create')"
    :entity-label="t('skill.chapters.entity')"
    :unit-label="t('skill.chapters.unit')"
    :create-title="t('skill.chapters.createTitle')"
    :rename-title="t('skill.chapters.renameTitle')"
    :placeholder="t('skill.chapters.placeholder')"
    :max-length="30"
    :rows="rows"
    :loading="loading"
    :busy="busy"
    :error="error"
    :create-disabled="!deck"
    :delete-message="deleteMessage"
    :go-back="back"
    :retry="retry"
    :create-entity="createEntity"
    :rename-entity="renameEntity"
    :remove-entity="removeEntity"
    :reorder-entities="reorderEntities"
  />
</template>
