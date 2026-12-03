import { t } from '@/i18n';

type PlusGlobal = {
  plus?: {
    io?: any;
    os?: { name?: string };
    android?: any;
  };
};

export interface PickedTextFile {
  name: string;
  text: string;
}

const PICK_REQUEST_CODE = 0x4c44;
const SAVE_REQUEST_CODE = 0x4c45;
const ANDROID_RESULT_OK = -1;
const LAST_BACKUP_KEY = 'listdungeon.lastBackupAt';

function currentPlus(): PlusGlobal['plus'] {
  return (globalThis as PlusGlobal).plus;
}

function isAndroidApp(): boolean {
  const plus = currentPlus();
  return Boolean(plus?.android) && plus?.os?.name === 'Android';
}

function downloadInBrowser(filename: string, text: string): boolean {
  const doc = (globalThis as { document?: Document }).document;
  const urlApi = (globalThis as { URL?: typeof URL }).URL;
  if (!doc || !urlApi?.createObjectURL) return false;

  const blob = new Blob([text], { type: 'application/json' });
  const url = urlApi.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  doc.body.appendChild(anchor);
  anchor.click();
  doc.body.removeChild(anchor);
  setTimeout(() => urlApi.revokeObjectURL(url), 1000);
  return true;
}

function writeWithPlus(
  directory: string,
  filename: string,
  text: string,
): Promise<string> {
  const plus = currentPlus();
  if (!plus?.io) return Promise.reject(new Error('PLUS_IO_UNAVAILABLE'));

  return new Promise<string>((resolve, reject) => {
    plus.io.resolveLocalFileSystemURL(
      directory,
      (root: any) => {
        root.getFile(
          filename,
          { create: true },
          (entry: any) => {
            entry.createWriter(
              (writer: any) => {
                writer.onwrite = () =>
                  resolve(String(entry.fullPath ?? filename));
                writer.onerror = (error: unknown) => reject(error);
                writer.write(text);
              },
              (error: unknown) => reject(error),
            );
          },
          (error: unknown) => reject(error),
        );
      },
      (error: unknown) => reject(error),
    );
  });
}

function removeAppFile(path: string): void {
  const plus = currentPlus();
  if (!plus?.io) return;
  try {
    plus.io.resolveLocalFileSystemURL(
      path,
      (entry: any) =>
        entry?.remove?.(
          () => undefined,
          () => undefined,
        ),
      () => undefined,
    );
  } catch {
    // 临时文件删除失败不影响主流程
  }
}

function readAppTextFile(path: string): Promise<string> {
  const plus = currentPlus();
  if (!plus?.io) return Promise.reject(new Error('PLUS_IO_UNAVAILABLE'));

  return new Promise<string>((resolve, reject) => {
    plus.io.resolveLocalFileSystemURL(
      path,
      (entry: any) => {
        entry.file(
          (file: any) => {
            const reader = new plus!.io.FileReader();
            reader.onloadend = (event: any) =>
              resolve(String(event?.target?.result ?? ''));
            reader.onerror = () =>
              reject(new Error(t('platform.backupReadFailed')));
            reader.readAsText(file, 'utf-8');
          },
          (error: unknown) => reject(error),
        );
      },
      (error: unknown) => reject(error),
    );
  });
}

/**
 * 拦截一次 Activity 结果（Native.js）。
 * 选文件 / 另存为都通过系统 Activity 返回，这里只还原一次 onActivityResult，
 * 避免覆盖后续其它原生功能注册的回调。
 */
function waitActivityResult(
  requestCode: number,
  launch: () => void,
): Promise<any | null> {
  const plus = currentPlus();
  const main = plus?.android?.runtimeMainActivity();
  if (!main) return Promise.reject(new Error(t('platform.backupNoPicker')));

  return new Promise((resolve, reject) => {
    const previous = main.onActivityResult;
    let settled = false;

    const restore = (): void => {
      main.onActivityResult =
        typeof previous === 'function' ? previous : undefined;
    };

    const finish = (value: any | null): void => {
      if (settled) return;
      settled = true;
      restore();
      resolve(value);
    };

    main.onActivityResult = (
      code: number,
      resultCode: number,
      data: any,
    ): void => {
      if (code !== requestCode) {
        if (typeof previous === 'function') previous(code, resultCode, data);
        return;
      }
      finish(resultCode === ANDROID_RESULT_OK ? (data ?? null) : null);
    };

    try {
      launch();
    } catch (error) {
      settled = true;
      restore();
      reject(error);
    }
  });
}

/** 把系统返回的 content:// 复制到应用私有目录，后续用 plus.io 读写。 */
function copyUriToAppFile(uri: any, filename: string): Promise<string> {
  const plus = currentPlus();
  if (!plus?.io) return Promise.reject(new Error('PLUS_IO_UNAVAILABLE'));

  return new Promise<string>((resolve, reject) => {
    try {
      const main = plus.android.runtimeMainActivity();
      const File = plus.android.importClass('java.io.File');
      const FileOutputStream = plus.android.importClass(
        'java.io.FileOutputStream',
      );
      const BufferedInputStream = plus.android.importClass(
        'java.io.BufferedInputStream',
      );
      const BufferedOutputStream = plus.android.importClass(
        'java.io.BufferedOutputStream',
      );
      const JavaArray = plus.android.importClass('java.lang.reflect.Array');
      const Byte = plus.android.importClass('java.lang.Byte');
      plus.android.importClass(uri);

      const directory = new File(plus.io.convertLocalFileSystemURL('_doc/'));
      if (!plus.android.invoke(directory, 'exists')) {
        plus.android.invoke(directory, 'mkdirs');
      }
      const target = new File(directory, filename);

      const resolver = main.getContentResolver();
      plus.android.importClass(resolver);
      const source = new BufferedInputStream(
        plus.android.invoke(resolver, 'openInputStream', uri),
      );
      const output = new BufferedOutputStream(new FileOutputStream(target));
      const buffer = JavaArray.newInstance(Byte.TYPE, 65536);
      let read = 0;
      while ((read = Number(plus.android.invoke(source, 'read', buffer))) > 0) {
        plus.android.invoke(output, 'write', buffer, 0, read);
      }
      plus.android.invoke(output, 'close');
      plus.android.invoke(source, 'close');
      resolve(`_doc/${filename}`);
    } catch (error) {
      reject(error);
    }
  });
}

/** 把应用私有文件写入系统返回的 content://（另存为）。 */
function copyAppFileToUri(path: string, uri: any): Promise<void> {
  const plus = currentPlus();
  if (!plus?.io) return Promise.reject(new Error('PLUS_IO_UNAVAILABLE'));

  return new Promise<void>((resolve, reject) => {
    try {
      const main = plus.android.runtimeMainActivity();
      const FileInputStream = plus.android.importClass(
        'java.io.FileInputStream',
      );
      const BufferedInputStream = plus.android.importClass(
        'java.io.BufferedInputStream',
      );
      const BufferedOutputStream = plus.android.importClass(
        'java.io.BufferedOutputStream',
      );
      const JavaArray = plus.android.importClass('java.lang.reflect.Array');
      const Byte = plus.android.importClass('java.lang.Byte');
      plus.android.importClass(uri);

      const absolute = plus.io.convertLocalFileSystemURL(path);
      const resolver = main.getContentResolver();
      plus.android.importClass(resolver);

      const source = new BufferedInputStream(new FileInputStream(absolute));
      const output = new BufferedOutputStream(
        plus.android.invoke(resolver, 'openOutputStream', uri),
      );
      const buffer = JavaArray.newInstance(Byte.TYPE, 65536);
      let read = 0;
      while ((read = Number(plus.android.invoke(source, 'read', buffer))) > 0) {
        plus.android.invoke(output, 'write', buffer, 0, read);
      }
      plus.android.invoke(output, 'flush');
      plus.android.invoke(output, 'close');
      plus.android.invoke(source, 'close');
      resolve();
    } catch (error) {
      reject(error);
    }
  });
}

function pickInBrowser(): Promise<PickedTextFile | null> {
  return new Promise((resolve, reject) => {
    const doc = (globalThis as { document?: Document }).document;
    if (!doc) {
      reject(new Error(t('platform.backupUnsupported')));
      return;
    }

    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json,text/plain';
    input.style.display = 'none';
    doc.body.appendChild(input);

    let settled = false;
    const view = globalThis as {
      window?: Window;
      setTimeout?: typeof setTimeout;
    };
    const cancelIfEmpty = (): void => {
      view.setTimeout?.(() => {
        if (settled) return;
        if (input.files && input.files.length > 0) return;
        settled = true;
        cleanup();
        resolve(null);
      }, 400);
    };
    const cleanup = (): void => {
      input.onchange = null;
      view.window?.removeEventListener('focus', cancelIfEmpty);
      input.remove();
    };
    view.window?.addEventListener('focus', cancelIfEmpty, { once: true });

    input.onchange = (): void => {
      const file = input.files?.[0];
      if (!file) {
        settled = true;
        cleanup();
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = (): void => {
        settled = true;
        cleanup();
        resolve({ name: file.name, text: String(reader.result ?? '') });
      };
      reader.onerror = (): void => {
        settled = true;
        cleanup();
        reject(new Error(t('platform.backupReadFailed')));
      };
      reader.readAsText(file, 'utf-8');
    };

    input.addEventListener('cancel', () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    });

    input.click();
  });
}

async function pickOnAndroid(): Promise<PickedTextFile | null> {
  const plus = currentPlus();
  if (!plus?.android) throw new Error(t('platform.backupUnsupported'));
  const main = plus.android.runtimeMainActivity();

  const result = await waitActivityResult(PICK_REQUEST_CODE, () => {
    const Intent = plus.android.importClass('android.content.Intent');
    const intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
    plus.android.invoke(intent, 'addCategory', Intent.CATEGORY_OPENABLE);
    plus.android.invoke(intent, 'setType', '*/*');
    plus.android.invoke(
      intent,
      'addFlags',
      Intent.FLAG_GRANT_READ_URI_PERMISSION,
    );
    plus.android.invoke(
      main,
      'startActivityForResult',
      intent,
      PICK_REQUEST_CODE,
    );
  });

  if (!result) return null;
  plus.android.importClass(result);
  const uri = plus.android.invoke(result, 'getData');
  if (!uri) return null;

  const filename = `import-${Date.now()}.json`;
  const path = await copyUriToAppFile(uri, filename);
  try {
    const text = await readAppTextFile(path);
    return { name: filename, text };
  } finally {
    removeAppFile(path);
  }
}

/**
 * 选择一份备份文件并读出文本。
 * - H5：系统文件选择框
 * - Android：ACTION_OPEN_DOCUMENT（系统「文件」）
 * - iOS：暂未接入系统文档选择器
 */
export async function pickBackupFile(): Promise<PickedTextFile | null> {
  if (isAndroidApp()) return pickOnAndroid();

  const plus = currentPlus();
  if (!plus) return pickInBrowser();

  throw new Error(t('platform.backupPlatformUnsupported'));
}

/**
 * 导出 JSON：
 * - Android：系统「另存为」，由用户决定保存位置
 * - H5：浏览器下载
 * - 其它 App：写入应用文档目录
 * 返回 null 表示用户取消；否则返回人类可读的位置描述。
 */
export async function exportBackupFile(
  filename: string,
  text: string,
): Promise<string | null> {
  if (isAndroidApp()) {
    const plus = currentPlus()!;
    const tempName = `export-${Date.now()}.json`;
    const tempPath = await writeWithPlus('_doc/', tempName, text);

    try {
      const result = await waitActivityResult(SAVE_REQUEST_CODE, () => {
        const main = plus.android.runtimeMainActivity();
        const Intent = plus.android.importClass('android.content.Intent');
        const intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        plus.android.invoke(intent, 'addCategory', Intent.CATEGORY_OPENABLE);
        plus.android.invoke(intent, 'setType', 'application/json');
        plus.android.invoke(intent, 'putExtra', Intent.EXTRA_TITLE, filename);
        plus.android.invoke(
          main,
          'startActivityForResult',
          intent,
          SAVE_REQUEST_CODE,
        );
      });

      if (!result) return null;
      plus.android.importClass(result);
      const uri = plus.android.invoke(result, 'getData');
      if (!uri) return null;
      await copyAppFileToUri(tempPath, uri);
      return t('platform.backupSaved');
    } finally {
      removeAppFile(tempPath);
    }
  }

  if (!currentPlus()) {
    if (downloadInBrowser(filename, text)) {
      return t('platform.backupBrowserDownload');
    }
    throw new Error(t('platform.backupSaveUnsupported'));
  }

  const directories = ['_documents/', '_doc/'];
  let lastError: unknown;
  for (const directory of directories) {
    try {
      const path = await writeWithPlus(directory, filename, text);
      return t('platform.backupAppPath', { path });
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(
    t('platform.backupSaveFailed', {
      error: lastError instanceof Error ? lastError.message : String(lastError),
    }),
  );
}

export function makeBackupFilename(now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `listdungeon-backup-${stamp}.json`;
}

export function markBackupExported(now = Date.now()): void {
  try {
    uni.setStorageSync(LAST_BACKUP_KEY, now);
  } catch {
    // 存储失败只影响提示，不影响备份本身
  }
}

export function readLastBackupAt(): number | null {
  try {
    const value = Number(uni.getStorageSync(LAST_BACKUP_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}
