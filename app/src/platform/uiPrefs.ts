import { textFor, type UiText } from '@/domain/uiText';
import { currentAppLocale } from '@/i18n';

const ADVENTURE_KEY = 'listdungeon.adventureMode';

let cached: boolean | null = null;

/** 冒险模式偏好：默认关闭，未配置时使用普通待办文案。 */
export function readAdventureMode(): boolean {
  if (cached !== null) return cached;
  try {
    cached = uni.getStorageSync(ADVENTURE_KEY) === '1';
  } catch {
    cached = false;
  }
  return cached;
}

export function writeAdventureMode(value: boolean): void {
  cached = value;
  try {
    uni.setStorageSync(ADVENTURE_KEY, value ? '1' : '0');
  } catch {
    // 存储失败不影响本次会话
  }
}

/** 给非组件代码（store / 通知）直接取当前文案。 */
export function currentUiText(): UiText {
  return textFor(
    readAdventureMode() ? 'adventure' : 'plain',
    currentAppLocale(),
  );
}
