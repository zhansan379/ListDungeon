import { ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { localDate } from '@/domain/time';
import { readGrowth, type GrowthSnapshot } from '@/data/services/growthService';
import type { AppDatabase } from '@/data/sqlite/appDatabase';
import { getDatabase } from '@/platform/db';
import { getTimeZone } from '@/platform/device';
import { messageOf } from '@/utils/error';

export const useGrowthStore = defineStore('growth', () => {
  const db = shallowRef<AppDatabase | null>(null);
  const data = ref<GrowthSnapshot | null>(null);
  const loading = ref(false);
  const error = ref('');

  async function load(): Promise<void> {
    if (loading.value) return;
    loading.value = true;
    error.value = '';
    try {
      if (!db.value) db.value = await getDatabase();
      const now = Date.now();
      data.value = await readGrowth(db.value, {
        today: localDate(now, getTimeZone()),
        now,
        days: 30,
      });
    } catch (errorValue) {
      error.value = messageOf(errorValue);
    } finally {
      loading.value = false;
    }
  }

  return { data, loading, error, load };
});
