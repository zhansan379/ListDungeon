/**
 * 轻震动反馈：只用于「长按成功」这类关键确认，失败静默。
 * H5 用 navigator.vibrate，App 用 uni.vibrateShort。
 */
export function vibrateShort(): void {
  try {
    // #ifdef H5
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(12);
      return;
    }
    // #endif

    // #ifndef H5
    uni.vibrateShort({
      type: 'light',
      fail: () => {
        // 系统关闭震动或基座缺少权限时不打断交互
      },
    });
    // #endif
  } catch {
    // 震动失败不影响拖拽
  }
}
