import { t } from '@/i18n';

export interface ConfirmOptions {
  title: string;
  content: string;
  confirmText?: string;
  cancelText?: string;
}

/** uni.showModal 的 Promise 封装，统一失败时按取消处理。 */
export function confirmModal(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: options.title,
      content: options.content,
      confirmText: options.confirmText ?? t('common.confirm'),
      cancelText: options.cancelText ?? t('common.cancel'),
      success: (result) => resolve(Boolean(result.confirm)),
      fail: () => resolve(false),
    });
  });
}

/** 只有一个确认按钮的提示弹窗。 */
export function notifyModal(title: string, content: string): Promise<void> {
  return new Promise((resolve) => {
    uni.showModal({
      title,
      content,
      showCancel: false,
      complete: () => resolve(),
    });
  });
}
