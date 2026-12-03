<script setup lang="ts">
import { computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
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
const { groups, decks, loading, busy, error } = storeToRefs(skill);

const deckCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const item of decks.value) {
    const groupId = item.deck.group_id;
    if (!groupId) continue;
    counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  }
  return counts;
});

const rows = computed(() =>
  groups.value.map((group) => ({
    id: group.id,
    name: group.name,
    count: deckCounts.value.get(group.id) ?? 0,
  })),
);

const ungrouped = computed(
  () => decks.value.filter((item) => !item.deck.group_id).length,
);

const note = computed(() =>
  ungrouped.value > 0 ? ui.labels.ungroupedNote(ungrouped.value) : '',
);

function back(): void {
  navigateBackOr({ url: '/pages/skill/index', tab: true });
}

function retry(): void {
  void skill.loadDecks();
}

async function createEntity(name: string): Promise<boolean> {
  return Boolean(await skill.addGroup(name));
}

function renameEntity(id: string, name: string): Promise<boolean> {
  return skill.renameGroup(id, name);
}

function removeEntity(id: string): Promise<boolean> {
  return skill.removeGroup(id);
}

function reorderEntities(orderedIds: string[]): Promise<boolean> {
  return skill.reorderGroupItems(orderedIds);
}

function deleteMessage(name: string): string {
  return ui.labels.groupDeleteMessage(name);
}

onShow(() => {
  void skill.loadDecks();
});
</script>

<template>
  <SkillManagePage
    page-class="groups-page"
    :theme-class="theme.themeClass"
    :back-label="ui.labels.groupBack"
    :title="t('skill.groups.title')"
    :loading-text="t('skill.groups.loading')"
    :empty-text="t('skill.groups.empty')"
    :create-text="t('skill.groups.create')"
    :entity-label="t('skill.groups.entity')"
    :unit-label="ui.labels.deckUnit"
    :placeholder="t('skill.groups.placeholder')"
    :max-length="20"
    :rows="rows"
    :loading="loading"
    :busy="busy"
    :error="error"
    :note="note"
    :delete-message="deleteMessage"
    :go-back="back"
    :retry="retry"
    :create-entity="createEntity"
    :rename-entity="renameEntity"
    :remove-entity="removeEntity"
    :reorder-entities="reorderEntities"
  />
</template>
