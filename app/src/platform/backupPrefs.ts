/**
 * 文件备份携带的界面偏好白名单。
 *
 * 只放「设备无关、不含隐私、体积很小」的开关和外观选项；
 * WebDAV 账号/口令、AI token、设备 ID 等仍保持设备本地。
 */
const PREF_KEYS = [
  'listdungeon.theme',
  'listdungeon.locale',
  'listdungeon.adventureMode',
  'listdungeon.notesEnabled',
  'listdungeon.quadrantEnabled',
  'listdungeon.reviewMode',
  'listdungeon.scenery',
  'listdungeon.focusSound',
  'listdungeon.mottos',
] as const;

const PREF_KEY_SET = new Set<string>(PREF_KEYS);

function readPref(key: string): string {
  try {
    const value = uni.getStorageSync(key);
    return value === undefined || value === null || value === ''
      ? ''
      : String(value);
  } catch {
    return '';
  }
}

export function collectBackupPrefs(): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of PREF_KEYS) {
    const value = readPref(key);
    if (value !== '') result[key] = value;
  }
  return result;
}

/**
 * 把备份里的偏好写回本地存储。
 * 返回是否真的改了值；调用方据此决定是否重启 App 让主题/语言生效。
 */
export function applyBackupPrefs(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const prefs = raw as Record<string, unknown>;
  let changed = false;
  for (const [key, value] of Object.entries(prefs)) {
    if (!PREF_KEY_SET.has(key) || typeof value !== 'string') continue;
    if (readPref(key) === value) continue;
    try {
      uni.setStorageSync(key, value);
      changed = true;
    } catch {
      // 单个偏好写入失败不影响导入
    }
  }
  return changed;
}
