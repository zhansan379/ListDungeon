/**
 * 返回上一页；当页面是直接打开、栈里没有上一页时，打开兜底页面。
 * H5 直接访问子页面时 navigateBack 不一定会触发 fail，所以先判断页面栈。
 */
export function navigateBackOr(options: { url: string; tab?: boolean }): void {
  const fallback = (): void => {
    if (options.tab) {
      uni.switchTab({ url: options.url });
    } else {
      uni.reLaunch({ url: options.url });
    }
  };

  if (getCurrentPages().length > 1) {
    uni.navigateBack({ fail: fallback });
    return;
  }
  fallback();
}
