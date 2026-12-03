import type { SqlDriver } from '../data/driver';
import { AppDatabase } from '../data/sqlite/appDatabase';
import { t } from '@/i18n';
import { MOCK_DATABASE_NAME, maybeSeedMockData } from '../mock';
import { getDeviceId } from './device';

// #ifdef APP-PLUS
import { createPlusDriver } from './db-app';
// #endif

// #ifdef H5
import { createSqlJsDriver, getStoredDatabaseBytes } from './db-h5';
// #endif

let opening: Promise<AppDatabase> | null = null;

async function createDriver(name: string): Promise<SqlDriver> {
  // #ifdef APP-PLUS
  return createPlusDriver(name);
  // #endif

  // #ifdef H5
  return createSqlJsDriver(name);
  // #endif

  // #ifndef APP-PLUS || H5
  throw new Error(t('platform.dbUnavailable'));
  // #endif
}

async function openDatabase(): Promise<AppDatabase> {
  const driver = await createDriver(MOCK_DATABASE_NAME);
  const db = await AppDatabase.open(driver, {
    deviceId: getDeviceId(),
    appVersion: '0.1.0',
  });
  await maybeSeedMockData(db);
  return db;
}

/**
 * App 端使用 plus.sqlite；H5 调试使用 sql.js + localStorage。
 * 初始化失败时清空缓存，允许页面重试。
 */
export function getDatabase(): Promise<AppDatabase> {
  if (!opening) {
    opening = openDatabase().catch((error) => {
      console.error('[ListDungeon] 本地数据库打开失败', error);
      opening = null;
      throw error;
    });
  }
  return opening;
}

/** 数据库实际占用字节数，读不到时返回 0。 */
export async function getDatabaseBytes(): Promise<number> {
  // #ifdef APP-PLUS
  const plus = (globalThis as { plus?: { io?: any } }).plus;
  if (!plus?.io) return 0;
  return new Promise<number>((resolve) => {
    plus.io.resolveLocalFileSystemURL(
      `_doc/${MOCK_DATABASE_NAME}.db`,
      (entry: any) => {
        entry.getMetadata(
          (metadata: { size?: number }) => resolve(Number(metadata?.size ?? 0)),
          () => resolve(0),
        );
      },
      () => resolve(0),
    );
  });
  // #endif

  // #ifdef H5
  return getStoredDatabaseBytes(MOCK_DATABASE_NAME);
  // #endif

  // #ifndef APP-PLUS || H5
  return 0;
  // #endif
}
