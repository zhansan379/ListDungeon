function currentPlus(): { io?: any } | undefined {
  return (globalThis as { plus?: { io?: any } }).plus;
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

/**
 * 导出 JSON：
 * - App：优先写公共下载/文档目录，失败退回应用私有目录
 * - H5：使用浏览器下载
 * 返回一个人类可读的位置描述。
 */
export async function saveBackupFile(
  filename: string,
  text: string,
): Promise<string> {
  if (currentPlus()?.io) {
    const directories = ['_downloads/', '_documents/', '_doc/'];
    let lastError: unknown;
    for (const directory of directories) {
      try {
        const path = await writeWithPlus(directory, filename, text);
        return `App 文件：${path}`;
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error(
      `文件保存失败：${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`,
    );
  }

  if (downloadInBrowser(filename, text)) {
    return '浏览器下载';
  }

  throw new Error('当前环境不支持文件保存');
}

export function makeBackupFilename(now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `listdungeon-backup-${stamp}.json`;
}
