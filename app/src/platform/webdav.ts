import type {
  WebDavRequestInit,
  WebDavResponse,
} from '@/data/transfer/webdavSync';

/**
 * App 端网络层。
 *
 * 桌面端走 Rust reqwest；移动端没有原生 HTTP bridge，使用 uni.request：
 * - App 端由原生网络栈发出请求，支持 PUT，且不受 WebView CORS 限制
 * - H5 端退化为浏览器请求，WebDAV 服务通常没有 CORS 头，只在本地调试时可用
 *
 * MKCOL 不在 uni.request 的官方方法列表里，失败时按「文件夹已存在」处理，
 * 真正的错误交给后续 GET / PUT 暴露。
 */
export interface WebDavAuth {
  username: string;
  password: string;
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * App 端没有 btoa，账号和应用密码都是 ASCII，直接用纯 JS Base64。
 */
function basicAuthHeader(username: string, password: string): string {
  const raw = `${username}:${password}`;
  let result = '';
  for (let index = 0; index < raw.length; index += 3) {
    const first = raw.charCodeAt(index);
    const second = index + 1 < raw.length ? raw.charCodeAt(index + 1) : 0;
    const third = index + 2 < raw.length ? raw.charCodeAt(index + 2) : 0;
    result += BASE64_ALPHABET[first >> 2] ?? '';
    result += BASE64_ALPHABET[((first & 3) << 4) | (second >> 4)] ?? '';
    result +=
      index + 1 < raw.length
        ? (BASE64_ALPHABET[((second & 15) << 2) | (third >> 6)] ?? '')
        : '=';
    result +=
      index + 2 < raw.length ? (BASE64_ALPHABET[third & 63] ?? '') : '=';
  }
  return `Basic ${result}`;
}

function readEtag(
  header: Record<string, unknown> | undefined,
): string | undefined {
  if (!header) return undefined;
  for (const [key, value] of Object.entries(header)) {
    if (key.toLowerCase() === 'etag') return String(value);
  }
  return undefined;
}

function bodyText(data: unknown): string {
  if (typeof data === 'string') return data;
  if (data === null || data === undefined) return '';
  try {
    return JSON.stringify(data);
  } catch {
    return String(data);
  }
}

export function webdavRequest(
  init: WebDavRequestInit,
  auth: WebDavAuth,
): Promise<WebDavResponse> {
  // uni.request 只接受标准 HTTP 方法，MKCOL 会被降级成 GET。
  // 移动端不主动建文件夹：由桌面端首次同步创建，或在网盘里手动建好。
  if (init.method === 'MKCOL') {
    return Promise.resolve({ status: 405, body: '' });
  }

  return new Promise((resolve, reject) => {
    const header: Record<string, string> = { ...(init.headers ?? {}) };
    if (auth.username) {
      header.Authorization = basicAuthHeader(auth.username, auth.password);
    }

    try {
      uni.request({
        url: init.url,
        method: init.method as unknown as UniApp.RequestOptions['method'],
        header,
        data: init.body,
        dataType: 'text',
        timeout: 120_000,
        success: (response) => {
          resolve({
            status: Number(response.statusCode) || 0,
            body: bodyText(response.data),
            etag: readEtag(
              response.header as Record<string, unknown> | undefined,
            ),
          });
        },
        fail: (error) => {
          reject(
            new Error(
              `WEBDAV_NETWORK_ERROR: ${String(
                (error as { errMsg?: string } | undefined)?.errMsg ?? error,
              )}`,
            ),
          );
        },
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
