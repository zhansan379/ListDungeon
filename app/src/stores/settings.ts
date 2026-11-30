import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  readSettings,
  writeSettings,
  type AppSettings,
  type SettingKey,
} from '@/data/services/settingsService';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { getDatabase } from '@/platform/db';
import { messageOf } from '@/utils/error';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export const useSettingsStore = defineStore('settings', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const settings = ref<AppSettings>({
    newCardDailyLimit: 10,
    reviewRoundLimit: 20,
    targetRetention: 0.9,
  });
  const loading = ref(false);
  const saving = ref(false);
  const error = ref('');
  const savedHint = ref('');

  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  function showSaved(): void {
    savedHint.value = '已保存';
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      savedHint.value = '';
    }, 1200);
  }

  async function ensureDb(): Promise<AppDatabase> {
    if (!db.value) db.value = await getDatabase();
    return db.value;
  }

  async function load(): Promise<void> {
    if (loading.value) return;
    loading.value = true;
    error.value = '';
    try {
      settings.value = await readSettings(await ensureDb());
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  async function update(
    patch: Partial<Record<SettingKey, number>>,
    next: Partial<AppSettings>,
  ): Promise<void> {
    settings.value = { ...settings.value, ...next };
    saving.value = true;
    error.value = '';
    try {
      await writeSettings(await ensureDb(), patch);
      showSaved();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
      await load();
    } finally {
      saving.value = false;
    }
  }

  function setNewCardLimit(value: number): Promise<void> {
    const next = clamp(value, 0, 100);
    return update(
      { new_card_daily_limit: next },
      { newCardDailyLimit: next },
    );
  }

  function setReviewRoundLimit(value: number): Promise<void> {
    const next = clamp(value, 1, 100);
    return update(
      { review_round_limit: next },
      { reviewRoundLimit: next },
    );
  }

  function setTargetRetention(value: number): Promise<void> {
    const allowed = [0.85, 0.9, 0.95];
    const next = allowed.includes(value) ? value : 0.9;
    return update({ target_retention: next }, { targetRetention: next });
  }

  return {
    settings,
    loading,
    saving,
    error,
    savedHint,
    load,
    setNewCardLimit,
    setReviewRoundLimit,
    setTargetRetention,
  };
});
