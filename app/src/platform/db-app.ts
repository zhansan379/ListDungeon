import type { SqlDriver } from '../data/driver';
import { t } from '@/i18n';

/**
 * plus.sqlite 适配。
 * 注意：plus.sqlite 不支持参数绑定，这里用字面量转义拼接；
 * 所有值都经过 sqlLiteral，单引号会被转义为两个单引号。
 */
function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function bindParams(sql: string, params: readonly unknown[]): string {
  if (params.length === 0) return sql;
  let index = 0;
  return sql.replace(/\?/g, () => sqlLiteral(params[index++]));
}

function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

function describeError(error: unknown): string {
  if (!error) return 'unknown';
  if (typeof error === 'string') return error;
  if (typeof error === 'object') {
    const value = error as { code?: number; message?: string };
    const text = `${value.code ?? ''} ${value.message ?? ''}`.trim();
    if (text) return text;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error);
}

function currentPlus(): { sqlite?: any } | undefined {
  return (globalThis as { plus?: { sqlite?: any } }).plus;
}

/** App 启动早期 plus 可能尚未注入，等待 plusready 或超时。 */
async function waitForPlus(
  timeoutMs = 4000,
): Promise<{ sqlite?: any } | undefined> {
  const existing = currentPlus();
  if (existing?.sqlite) return existing;

  const doc = (globalThis as { document?: Document }).document;
  if (doc?.addEventListener) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      doc.addEventListener('plusready', finish, {
        once: true,
      } as AddEventListenerOptions);
      setTimeout(finish, timeoutMs);
    });
  }

  return currentPlus();
}

async function requirePlus(): Promise<{ sqlite?: any }> {
  const plus = await waitForPlus();
  if (!plus?.sqlite) {
    throw new Error(t('platform.sqliteUnavailable'));
  }
  return plus;
}

export function createPlusDriver(name = 'listdungeon'): SqlDriver {
  let opening: Promise<void> | null = null;

  const ensureOpen = async (): Promise<void> => {
    const plus = await requirePlus();
    if (!opening) {
      opening = new Promise<void>((resolve, reject) => {
        plus.sqlite.openDatabase({
          name,
          path: `_doc/${name}.db`,
          success: () => resolve(),
          fail: (error: unknown) => {
            const message = describeError(error);
            // 重启 App 时旧连接可能还挂在同一进程里，plus.sqlite 按 name 操作，
            // 已打开就继续复用，避免 DB_OPEN_FAILED: -1402 Same Name Already Open。
            if (/same name already open|-1402/i.test(message)) {
              resolve();
              return;
            }
            reject(new Error(`SQLITE_OPEN_FAILED: ${message}`));
          },
        });
      }).catch((error) => {
        opening = null;
        throw error;
      });
    }
    return opening;
  };

  const run = async (statement: string): Promise<void> => {
    const plus = await requirePlus();
    return new Promise<void>((resolve, reject) => {
      plus.sqlite.executeSql({
        name,
        sql: statement,
        success: () => resolve(),
        fail: (error: unknown) =>
          reject(new Error(`SQLITE_EXEC_FAILED: ${describeError(error)}`)),
      });
    });
  };

  const driver: SqlDriver = {
    async exec(sql: string, params: readonly unknown[] = []): Promise<void> {
      await ensureOpen();
      if (params.length > 0) {
        await run(bindParams(sql, params));
        return;
      }
      for (const statement of splitStatements(sql)) {
        await run(statement);
      }
    },

    async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      await ensureOpen();
      const plus = await requirePlus();
      return new Promise<T[]>((resolve, reject) => {
        plus.sqlite.selectSql({
          name,
          sql: bindParams(sql, params),
          success: (rows: T[]) => resolve(rows ?? []),
          fail: (error: unknown) =>
            reject(new Error(`SQLITE_SELECT_FAILED: ${describeError(error)}`)),
        });
      });
    },

    async get<T>(
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<T | undefined> {
      const rows = await driver.all<T>(sql, params);
      return rows[0];
    },

    async close(): Promise<void> {
      const plus = currentPlus();
      if (!plus?.sqlite) return;
      await new Promise<void>((resolve) => {
        plus.sqlite.closeDatabase({
          name,
          success: () => resolve(),
          fail: () => resolve(),
        });
      });
    },
  };

  return driver;
}
