/**
 * 本地图片选择与压缩。
 * 统一转成 data URL 后再写进卡片文本，这样 App / H5 / 导出备份都能直接渲染，
 * 不依赖各端的临时文件路径。
 */

const MAX_EDGE = 1000;
const JPEG_QUALITY = 0.72;
/** data URL 字符数上限，约 375 KB 原图 */
const MAX_DATA_URL_LENGTH = 500_000;

function tooLarge(): never {
  throw new Error('IMAGE_TOO_LARGE');
}

/** 选择一张本地图片，压缩后返回 data URL；用户取消返回 null。 */
export async function pickImageAsDataUrl(): Promise<string | null> {
  let picked: UniApp.ChooseImageSuccessCallbackResult;
  try {
    picked = await uni.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
    });
  } catch {
    // 用户取消选择不是错误
    return null;
  }
  const paths = picked.tempFilePaths;
  const path = Array.isArray(paths) ? paths[0] : paths;
  if (!path) return null;
  const dataUrl = await toCompressedDataUrl(path);
  if (dataUrl.length > MAX_DATA_URL_LENGTH) tooLarge();
  return dataUrl;
}

function toCompressedDataUrl(path: string): Promise<string> {
  // #ifdef H5
  return compressInBrowser(path);
  // #endif
  // #ifdef APP-PLUS
  return compressInApp(path);
  // #endif
  // #ifndef H5
  // #ifndef APP-PLUS
  return Promise.resolve(path);
  // #endif
  // #endif
}

// #ifdef H5
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
    image.src = src;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('IMAGE_READ_FAILED'));
    reader.readAsDataURL(blob);
  });
}

async function compressInBrowser(path: string): Promise<string> {
  const blob = await fetch(path).then((response) => response.blob());
  const source = await blobToDataUrl(blob);
  const image = await loadImage(source);
  const scale = Math.min(
    1,
    MAX_EDGE / Math.max(image.width || 1, image.height || 1),
  );
  const width = Math.max(1, Math.round((image.width || 1) * scale));
  const height = Math.max(1, Math.round((image.height || 1) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return source;
  // JPEG 没有透明通道，先铺白底，避免透明区域变黑
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}
// #endif

// #ifdef APP-PLUS
function compressInApp(path: string): Promise<string> {
  const plusAny = plus as any;
  return new Promise((resolve, reject) => {
    const read = (filePath: string) => {
      plusAny.io.resolveLocalFileSystemURL(
        filePath,
        (entry: any) => {
          entry.file(
            (file: any) => {
              const reader = new plusAny.io.FileReader();
              reader.onloadend = (event: any) =>
                resolve(String(event?.target?.result ?? ''));
              reader.onerror = () => reject(new Error('IMAGE_READ_FAILED'));
              reader.readAsDataURL(file);
            },
            () => reject(new Error('IMAGE_READ_FAILED')),
          );
        },
        () => reject(new Error('IMAGE_READ_FAILED')),
      );
    };
    if (!plusAny?.zip?.compressImage) {
      read(path);
      return;
    }
    plusAny.zip.compressImage(
      {
        src: path,
        quality: 70,
        width: `${MAX_EDGE}px`,
        overwrite: true,
      },
      (result: any) => read(result?.target ?? path),
      () => read(path),
    );
  });
}
// #endif
