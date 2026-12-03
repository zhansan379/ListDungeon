import { describe, expect, it } from 'vitest';
import {
  estimateDataUrlLength,
  IMAGE_COMPRESSION_STEPS,
  MAX_DATA_URL_LENGTH,
} from '../src/platform/image';

describe('图片压缩阶梯', () => {
  it('尺寸和质量逐级下降，先保证清晰度', () => {
    expect(IMAGE_COMPRESSION_STEPS.length).toBeGreaterThan(1);
    expect(IMAGE_COMPRESSION_STEPS[0]).toMatchObject({
      maxEdge: 1000,
      quality: 0.72,
    });
    for (let index = 1; index < IMAGE_COMPRESSION_STEPS.length; index += 1) {
      const previous = IMAGE_COMPRESSION_STEPS[index - 1]!;
      const current = IMAGE_COMPRESSION_STEPS[index]!;
      expect(current.maxEdge).toBeLessThan(previous.maxEdge);
      expect(current.quality).toBeLessThan(previous.quality);
    }
  });
});

describe('estimateDataUrlLength', () => {
  const prefixLength = 'data:image/jpeg;base64,'.length;

  it('按 base64 每 3 字节 4 字符估算', () => {
    expect(estimateDataUrlLength(0)).toBe(prefixLength);
    expect(estimateDataUrlLength(-1)).toBe(prefixLength);
    expect(estimateDataUrlLength(3)).toBe(prefixLength + 4);
    expect(estimateDataUrlLength(4)).toBe(prefixLength + 8);
  });

  it('500K 上限对应约 375KB 二进制', () => {
    expect(estimateDataUrlLength(374_000)).toBeLessThanOrEqual(
      MAX_DATA_URL_LENGTH,
    );
    expect(estimateDataUrlLength(400_000)).toBeGreaterThan(MAX_DATA_URL_LENGTH);
  });
});
