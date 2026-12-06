import {
  DEFAULT_WEBDAV_FOLDER,
  DEFAULT_WEBDAV_SERVER,
  normalizeWebDavConfig,
  readWebDavSyncState,
  type WebDavConfig,
  type WebDavSyncState,
} from '@/data/transfer/webdavSync';
import {
  rebuildSnapshot,
  syncIncremental,
  testIncrementalWebDav,
  type IncrementalSyncResult,
  type SnapshotRebuildResult,
} from '@/data/transfer/incrementalSync';
import { makeCommandContext } from './appContext';
import { getDatabase } from './db';
import { webdavRequest } from './webdav';

/**
 * 同步配置存放在 uni storage。
 * 应用密码是明文保存的，只适合个人设备；后续可以换成 Android Keystore。
 */
export const WEBDAV_SETTINGS_KEY = 'listdungeon.webdav';

const defaultConfig = normalizeWebDavConfig({
  server: DEFAULT_WEBDAV_SERVER,
  folder: DEFAULT_WEBDAV_FOLDER,
});

function parseStoredConfig(value: unknown): Partial<WebDavConfig> | null {
  if (value && typeof value === 'object') {
    return value as Partial<WebDavConfig>;
  }
  if (typeof value === 'string' && value) {
    try {
      return JSON.parse(value) as Partial<WebDavConfig>;
    } catch {
      return null;
    }
  }
  return null;
}

export function readWebDavConfig(): WebDavConfig {
  let stored: Partial<WebDavConfig> | null = null;
  try {
    stored = parseStoredConfig(uni.getStorageSync(WEBDAV_SETTINGS_KEY));
  } catch {
    stored = null;
  }
  if (!stored) return { ...defaultConfig };
  return normalizeWebDavConfig({ ...defaultConfig, ...stored });
}

export function saveWebDavConfig(config: Partial<WebDavConfig>): WebDavConfig {
  const normalized = normalizeWebDavConfig(config);
  try {
    uni.setStorageSync(WEBDAV_SETTINGS_KEY, normalized);
  } catch {
    // 存储失败不影响本次同步
  }
  return normalized;
}

export async function testWebDavConnection(
  config: WebDavConfig,
): Promise<{ folderReady: boolean; fileExists: boolean }> {
  return testIncrementalWebDav({
    config,
    request: (init) => webdavRequest(init, config),
  });
}

let syncPromise: Promise<IncrementalSyncResult> | null = null;

async function performWebDavSync(): Promise<IncrementalSyncResult> {
  const config = readWebDavConfig();
  const db = await getDatabase();
  return syncIncremental({
    db,
    ctx: makeCommandContext(),
    config,
    request: (init) => webdavRequest(init, config),
  });
}

/** 多个入口可能同时触发；共享同一个进行中的 Promise。 */
export function runWebDavSync(): Promise<IncrementalSyncResult> {
  if (syncPromise) return syncPromise;
  syncPromise = performWebDavSync().finally(() => {
    syncPromise = null;
  });
  return syncPromise;
}

export async function loadWebDavSyncState(): Promise<WebDavSyncState> {
  const db = await getDatabase();
  return readWebDavSyncState(db);
}

let snapshotPromise: Promise<SnapshotRebuildResult> | null = null;

async function performSnapshotRebuild(): Promise<SnapshotRebuildResult> {
  // 与普通同步串行，避免两边同时改 manifest 撞 412
  if (syncPromise) await syncPromise.catch(() => undefined);
  const config = readWebDavConfig();
  const db = await getDatabase();
  return rebuildSnapshot({
    db,
    ctx: makeCommandContext(),
    config,
    request: (init) => webdavRequest(init, config),
  });
}

/** 补传历史数据：把本机全部数据打包成一份新快照推到远端。 */
export function rebuildWebDavSnapshot(): Promise<SnapshotRebuildResult> {
  if (snapshotPromise) return snapshotPromise;
  snapshotPromise = performSnapshotRebuild().finally(() => {
    snapshotPromise = null;
  });
  return snapshotPromise;
}
