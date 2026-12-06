/**
 * 本地图片选择与压缩。
 * 统一转成 data URL 后再写进卡片文本，这样 App / H5 / 导出备份都能直接渲染，
 * 不依赖各端的临时文件路径。
 *
 * 压缩采用阶梯降级：先按清晰度优先的参数压一次，超过 data URL 上限就降尺寸、降质量重压；
 * 只有降到最低档仍然超标才报错。正常照片第一档就能通过，噪点图和长截图也不会直接失败。
 */

export interface ImageCompressionStep {
  /** 长边上限（px） */
  maxEdge: number;
  /** JPEG 质量，0-1 */
  quality: number;
}

/** 由清晰到模糊的压缩阶梯，最后一级仍超限才失败。 */
export const IMAGE_COMPRESSION_STEPS: readonly ImageCompressionStep[] = [
  { maxEdge: 1000, quality: 0.72 },
  { maxEdge: 900, quality: 0.64 },
  { maxEdge: 800, quality: 0.58 },
  { maxEdge: 700, quality: 0.5 },
];

const DATA_URL_PREFIX = 'data:image/jpeg;base64,';
/** data URL 字符数上限，解码后约 375 KB。 */
export const MAX_DATA_URL_LENGTH = 500_000;

/** 按原始字节数估算 data URL 长度（base64 每 3 字节 4 字符）。 */
export function estimateDataUrlLength(byteLength: number): number {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    return DATA_URL_PREFIX.length;
  }
  return Math.ceil(byteLength / 3) * 4 + DATA_URL_PREFIX.length;
}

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

/** 把本地临时文件（例如 canvas 导出图）读成 data URL，便于内联进卡片/便签正文。 */
export async function readImageFileAsDataUrl(path: string): Promise<string> {
  // #ifdef H5
  const blob = await fetch(path).then((response) => response.blob());
  return blobToDataUrl(blob);
  // #endif
  // #ifdef APP-PLUS
  return readLocalFileAsDataUrl(path);
  // #endif
  // #ifndef H5
  // #ifndef APP-PLUS
  return path;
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
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) {
    if (source.length > MAX_DATA_URL_LENGTH) tooLarge();
    return source;
  }
  for (const step of IMAGE_COMPRESSION_STEPS) {
    const scale = Math.min(
      1,
      step.maxEdge / Math.max(image.width || 1, image.height || 1),
    );
    canvas.width = Math.max(1, Math.round((image.width || 1) * scale));
    canvas.height = Math.max(1, Math.round((image.height || 1) * scale));
    // JPEG 没有透明通道，先铺白底，避免透明区域变黑
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', step.quality);
    if (dataUrl.length <= MAX_DATA_URL_LENGTH) return dataUrl;
  }
  return tooLarge();
}
// #endif

// #ifdef APP-PLUS
interface CompressOutcome {
  /** 原生压缩接口是否成功产出了文件（用于区分「压缩后仍太大」和「接口不可用」）。 */
  compressed: boolean;
  dataUrl: string | null;
}

function statLocalFile(path: string): Promise<number> {
  const plusAny = plus as any;
  return new Promise((resolve) => {
    plusAny.io.resolveLocalFileSystemURL(
      path,
      (entry: any) => {
        entry.file(
          (file: any) => resolve(Number(file?.size) || 0),
          () => resolve(0),
        );
      },
      () => resolve(0),
    );
  });
}

function readLocalFileAsDataUrl(path: string): Promise<string> {
  const plusAny = plus as any;
  return new Promise((resolve, reject) => {
    plusAny.io.resolveLocalFileSystemURL(
      path,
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
  });
}

function removeLocalFile(path: string): void {
  const plusAny = plus as any;
  try {
    plusAny.io.resolveLocalFileSystemURL(
      path,
      (entry: any) =>
        entry.remove(
          () => undefined,
          () => undefined,
        ),
      () => undefined,
    );
  } catch {
    // 临时文件清理失败不影响主流程
  }
}

function getImageSize(
  path: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    uni.getImageInfo({
      src: path,
      success: (result) =>
        resolve({ width: result.width || 0, height: result.height || 0 }),
      fail: () => resolve({ width: 0, height: 0 }),
    });
  });
}

/** 按某一档参数压缩一次；接口失败返回 compressed=false，供调用方决定是否回退原图。 */
async function compressOnce(
  path: string,
  step: ImageCompressionStep,
  seq: number,
  size: { width: number; height: number },
): Promise<CompressOutcome> {
  const plusAny = plus as any;
  // 不复用源文件：每次尝试都写新文件，避免低质量结果覆盖原图后继续叠加压缩
  const dst = `_doc/listdungeon-image-${Date.now()}-${seq}.jpg`;
  const options: Record<string, unknown> = {
    src: path,
    dst,
    overwrite: true,
    quality: Math.round(step.quality * 100),
    format: 'jpg',
  };
  if (size.width > 0 && size.height > 0) {
    const scale = Math.min(1, step.maxEdge / Math.max(size.width, size.height));
    // 只限定长边，另一边用 auto 等比缩放：避免 EXIF 方向与读取尺寸不一致时被拉变形
    if (size.width >= size.height) {
      options.width = `${Math.max(1, Math.round(size.width * scale))}px`;
    } else {
      options.height = `${Math.max(1, Math.round(size.height * scale))}px`;
    }
  } else {
    // 拿不到原图尺寸时只能限制宽度，接口会按比例缩放
    options.width = `${step.maxEdge}px`;
  }

  const target = await new Promise<string>((resolve) => {
    plusAny.zip.compressImage(
      options,
      (result: any) => resolve(String(result?.target ?? dst)),
      () => resolve(''),
    );
  });
  if (!target) return { compressed: false, dataUrl: null };

  try {
    // 先看文件大小，超限就不读进内存
    const bytes = await statLocalFile(target);
    if (bytes > 0 && estimateDataUrlLength(bytes) > MAX_DATA_URL_LENGTH) {
      return { compressed: true, dataUrl: null };
    }
    try {
      const dataUrl = await readLocalFileAsDataUrl(target);
      return { compressed: true, dataUrl: dataUrl || null };
    } catch {
      // 读取失败按「本次压缩不可用」处理，继续降级或回退原图
      return { compressed: false, dataUrl: null };
    }
  } finally {
    removeLocalFile(target);
  }
}

async function compressInApp(path: string): Promise<string> {
  const plusAny = plus as any;
  if (!plusAny?.zip?.compressImage) {
    // 原生压缩不可用：先按文件大小判断，避免把几 MB 的原图读成 data URL
    const bytes = await statLocalFile(path);
    if (bytes > 0 && estimateDataUrlLength(bytes) > MAX_DATA_URL_LENGTH) {
      tooLarge();
    }
    return readLocalFileAsDataUrl(path);
  }

  const size = await getImageSize(path);
  let producedFile = false;
  for (let index = 0; index < IMAGE_COMPRESSION_STEPS.length; index += 1) {
    const outcome = await compressOnce(
      path,
      IMAGE_COMPRESSION_STEPS[index]!,
      index,
      size,
    );
    if (outcome.compressed) producedFile = true;
    if (outcome.dataUrl) {
      if (outcome.dataUrl.length <= MAX_DATA_URL_LENGTH) return outcome.dataUrl;
      producedFile = true;
    }
  }

  // 压缩接口确实产出了文件，但所有档位都超标，说明这张图不适合内联
  if (producedFile) tooLarge();
  // 接口全部失败时退回原图，由调用方按上限判断
  return readLocalFileAsDataUrl(path);
}
// #endif
