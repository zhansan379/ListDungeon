/**
 * 应用语言：目前支持简体中文与英文。
 * 语言偏好独立于「冒险模式」，两者互不影响。
 */
export type AppLocale = 'zh-CN' | 'en-US';

export const LOCALE_STORAGE_KEY = 'listdungeon.locale';

export const LOCALE_OPTIONS: Array<{ value: AppLocale; label: string }> = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en-US', label: 'English' },
];

export function normalizeLocale(raw: unknown): AppLocale | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (value.startsWith('zh')) return 'zh-CN';
  if (value.startsWith('en')) return 'en-US';
  return null;
}

export function readStoredLocale(): AppLocale | null {
  try {
    return normalizeLocale(uni.getStorageSync(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeLocale(locale: AppLocale): void {
  try {
    uni.setStorageSync(LOCALE_STORAGE_KEY, locale);
  } catch {
    // 存储失败不影响本次会话
  }
}

/** 首次启动：优先用户选择，其次系统语言，最后回落中文。 */
export function detectLocale(): AppLocale {
  const stored = readStoredLocale();
  if (stored) return stored;

  try {
    const getLocale = (uni as unknown as { getLocale?: () => string })
      .getLocale;
    const system =
      typeof getLocale === 'function' ? normalizeLocale(getLocale()) : null;
    if (system) return system;
  } catch {
    // 平台不支持时忽略
  }

  if (typeof navigator !== 'undefined') {
    const browser = normalizeLocale(navigator.language);
    if (browser) return browser;
  }

  return 'zh-CN';
}
