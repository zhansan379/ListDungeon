const SCENERY = [
  '/static/scenery/fantasy-castle.jpg',
  '/static/scenery/fantasy-knight.jpg',
  '/static/scenery/fantasy-dungeon.jpg',
];

const FALLBACK_SCENERY = SCENERY[0] as string;

export const SCENERY_STORAGE_KEY = 'listdungeon.scenery';

/** App.vue onLaunch 会清掉这个 key，保证每次启动只随机一次。 */
export function resetSceneryForLaunch(): void {
  try {
    uni.removeStorageSync(SCENERY_STORAGE_KEY);
  } catch {
    // 存储不可用时忽略
  }
}

export function sceneryForSession(): string {
  try {
    const stored = uni.getStorageSync(SCENERY_STORAGE_KEY);
    if (typeof stored === 'number' && stored >= 0 && stored < SCENERY.length) {
      return SCENERY[stored] ?? FALLBACK_SCENERY;
    }
  } catch {
    // 存储不可用时退化为本次内存随机
  }

  const index = Math.floor(Math.random() * SCENERY.length);
  try {
    uni.setStorageSync(SCENERY_STORAGE_KEY, index);
  } catch {
    // 忽略存储失败
  }
  return SCENERY[index] ?? FALLBACK_SCENERY;
}
