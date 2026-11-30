const SCENERY = [
  '/static/scenery/2.jpg',
  '/static/scenery/3.jpg',
  '/static/scenery/4.jpg',
];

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
      return SCENERY[stored] ?? '/static/scenery/2.jpg';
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
  return SCENERY[index] ?? '/static/scenery/2.jpg';
}
