/**
 * 读取打包进安装包 / H5 的 static 文本资源。
 *
 * 内置题库这类大文件不要用 import 打进 app-service.js：
 * uni-app App 端所有页面共用一个启动脚本，静态 import 会让冷启动
 * 每次都解析一遍。放到 static 目录，进入相关页面时再读。
 */

/** H5：直接走 fetch，开发服务器和 dist 都能读到 /static 下的文件。 */
function readFetchText(path: string): Promise<string> {
  if (typeof fetch !== 'function') {
    return Promise.reject(new Error(`无法读取内置资源: ${path}`));
  }
  return fetch(path).then((response) => {
    if (!response.ok) {
      throw new Error(`无法读取内置资源: ${path} (HTTP ${response.status})`);
    }
    return response.text();
  });
}

/** App：static 目录会原样打进 _www，用 plus.io 按文件读取。 */
function readPlusText(path: string): Promise<string> {
  const plus = (
    globalThis as {
      plus?: {
        io?: {
          resolveLocalFileSystemURL?: (...args: any[]) => void;
          FileReader?: new () => any;
        };
      };
    }
  ).plus;
  if (!plus?.io?.resolveLocalFileSystemURL) {
    return Promise.reject(new Error(`无法读取内置资源: ${path}`));
  }

  return new Promise<string>((resolve, reject) => {
    const fail = (): void => reject(new Error(`无法读取内置资源: ${path}`));
    try {
      plus.io?.resolveLocalFileSystemURL?.(
        `_www${path}`,
        (entry: any) => {
          entry?.file?.((file: any) => {
            const reader = new (plus.io as any).FileReader();
            reader.onloadend = (event: any) => {
              const result = event?.target?.result;
              if (typeof result === 'string') resolve(result);
              else fail();
            };
            reader.onerror = fail;
            reader.readAsText(file, 'utf-8');
          }, fail);
        },
        fail,
      );
    } catch {
      fail();
    }
  });
}

export function readStaticText(path: string): Promise<string> {
  // #ifdef APP-PLUS
  return readPlusText(path);
  // #endif

  // #ifdef H5
  return readFetchText(path);
  // #endif

  // #ifndef APP-PLUS || H5
  return Promise.reject(new Error(`无法读取内置资源: ${path}`));
  // #endif
}
