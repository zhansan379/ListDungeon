import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import type { SqlDriver } from '../data/driver';

type SqlValue = number | string | Uint8Array | null;

const DEFAULT_STORAGE_KEY = 'listdungeon.h5.sqlite';

/** 默认库沿用旧 key，额外的库（例如 mock）使用独立 key，避免覆盖真实数据。 */
function storageKey(name: string): string {
  return name === 'listdungeon'
    ? DEFAULT_STORAGE_KEY
    : `${DEFAULT_STORAGE_KEY}.${name}`;
}

function toSqlValues(params: readonly unknown[]): SqlValue[] {
  return params.map((param) => {
    if (param === undefined || param === null) return null;
    if (typeof param === 'boolean') return param ? 1 : 0;
    return param as SqlValue;
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function readStored(key: string): Uint8Array | null {
  try {
    const value = (
      globalThis as { localStorage?: Storage }
    ).localStorage?.getItem(key);
    if (!value) return null;
    return base64ToBytes(value);
  } catch {
    return null;
  }
}

/** 估算 H5 快照占用：localStorage 存的是 base64，每 4 个字符对应 3 字节。 */
export function getStoredDatabaseBytes(name = 'listdungeon'): number {
  try {
    const value = (
      globalThis as { localStorage?: Storage }
    ).localStorage?.getItem(storageKey(name));
    if (!value) return 0;
    return Math.round((value.length * 3) / 4);
  } catch {
    return 0;
  }
}

/**
 * H5 调试用 SQLite：sql.js + localStorage 快照。
 * 只用于浏览器预览与手动验收，正式持久化仍以 App 端 plus.sqlite 为准。
 */
export async function createSqlJsDriver(
  name = 'listdungeon',
): Promise<SqlDriver> {
  const key = storageKey(name);
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const stored = readStored(key);
  const db = stored ? new SQL.Database(stored) : new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');

  const persist = (): void => {
    try {
      const localStorageRef = (globalThis as { localStorage?: Storage })
        .localStorage;
      if (!localStorageRef) return;
      localStorageRef.setItem(key, bytesToBase64(db.export()));
      // export() 会关闭并重开数据库连接，PRAGMA 需要重新设置
      db.run('PRAGMA foreign_keys = ON');
    } catch (error) {
      console.warn('[ListDungeon] H5 持久化失败，数据仅保留在内存', error);
    }
  };

  const driver: SqlDriver = {
    async exec(sql: string, params: readonly unknown[] = []): Promise<void> {
      if (params.length > 0) {
        db.run(sql, toSqlValues(params));
      } else {
        db.run(sql);
      }
      if (/^commit$/i.test(sql.trim())) {
        persist();
      }
    },

    async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      const statement = db.prepare(sql);
      try {
        if (params.length > 0) {
          statement.bind(toSqlValues(params));
        }
        const rows: T[] = [];
        while (statement.step()) {
          rows.push(statement.getAsObject() as T);
        }
        return rows;
      } finally {
        statement.free();
      }
    },

    async get<T>(
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<T | undefined> {
      const rows = await driver.all<T>(sql, params);
      return rows[0];
    },

    async flush(): Promise<void> {
      persist();
    },

    async close(): Promise<void> {
      persist();
      db.close();
    },
  };

  return driver;
}
