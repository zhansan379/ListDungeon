import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import {
  readSettings,
  writeSettings,
  type AppSettings,
  type SettingKey,
  type SettingValue,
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
    dailyNewLimit: 10,
    reviewDailyLimit: 100,
    newCountsInReviewLimit: true,
    targetRetention: 0.9,
  });
  const loading = ref(false);
  const saving = ref(false);
  const error = ref('');
  const savedHint = ref('');
  let loaded = false;
  let refreshedAt = 0;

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

  async function load(options: { skipIfFresh?: boolean } = {}): Promise<void> {
    if (loading.value) return;
    if (options.skipIfFresh && loaded && Date.now() - refreshedAt < 20_000) {
      return;
    }
    loading.value = true;
    error.value = '';
    try {
      settings.value = await readSettings(await ensureDb());
      loaded = true;
      refreshedAt = Date.now();
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  async function update(
    patch: Partial<Record<SettingKey, SettingValue>>,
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

  function setDailyNewLimit(value: number): Promise<void> {
    const next = clamp(value, 0, 100);
    return update({ new_card_daily_limit: next }, { dailyNewLimit: next });
  }

  function setReviewDailyLimit(value: number): Promise<void> {
    const next = clamp(value, 0, 500);
    return update({ review_daily_limit: next }, { reviewDailyLimit: next });
  }

  function setNewCountsInReviewLimit(value: boolean): Promise<void> {
    return update(
      { new_card_counts_in_review_limit: value },
      { newCountsInReviewLimit: value },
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
    setDailyNewLimit,
    setReviewDailyLimit,
    setNewCountsInReviewLimit,
    setTargetRetention,
  };
});
