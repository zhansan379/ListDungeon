/**
 * 重启 App：清空数据后需要重建数据库连接和所有 Pinia 状态，
 * 单纯 reLaunch 会留下缓存的任务/卡片列表。
 */
export function restartApp(): void {
  // #ifdef APP-PLUS
  const plusApi = (
    globalThis as { plus?: { runtime?: { restart?: () => void } } }
  ).plus;
  if (typeof plusApi?.runtime?.restart === 'function') {
    try {
      plusApi.runtime.restart();
      return;
    } catch {
      // 重启失败时退回 reLaunch
    }
  }
  // #endif

  // #ifdef H5
  const locationRef = (globalThis as { location?: Location }).location;
  if (typeof locationRef?.reload === 'function') {
    try {
      locationRef.reload();
      return;
    } catch {
      // 退回 reLaunch
    }
  }
  // #endif

  uni.reLaunch({ url: '/pages/quest/index' });
}
