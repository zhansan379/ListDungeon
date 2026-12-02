import type { ThemeId } from '@/stores/theme';

/**
 * 每个主题一套场景：羊皮卷用像素场景，晴空保留原来的照片。
 * 两套按下标一一对应，存储里仍只记一个随机下标。
 */
const SCENERY: Record<ThemeId, string[]> = {
  paper: [
    '/static/scenery/pixel-castle.png',
    '/static/scenery/pixel-knight.png',
    '/static/scenery/pixel-dungeon.png',
  ],
  adaptly: [
    '/static/scenery/fantasy-castle.jpg',
    '/static/scenery/fantasy-knight.jpg',
    '/static/scenery/fantasy-dungeon.jpg',
  ],
};

export const SCENERY_STORAGE_KEY = 'listdungeon.scenery';

/** App.vue onLaunch 会清掉这个 key，保证每次启动只随机一次。 */
export function resetSceneryForLaunch(): void {
  try {
    uni.removeStorageSync(SCENERY_STORAGE_KEY);
  } catch {
    // 存储不可用时忽略
  }
}

export function sceneryForSession(theme: ThemeId = 'paper'): string {
  const list = SCENERY[theme] ?? SCENERY.paper;
  const fallback = list[0] as string;

  try {
    const stored = uni.getStorageSync(SCENERY_STORAGE_KEY);
    if (typeof stored === 'number' && stored >= 0 && stored < list.length) {
      return list[stored] ?? fallback;
    }
  } catch {
    // 存储不可用时退化为本次内存随机
  }

  const index = Math.floor(Math.random() * list.length);
  try {
    uni.setStorageSync(SCENERY_STORAGE_KEY, index);
  } catch {
    // 忽略存储失败
  }
  return list[index] ?? fallback;
}
