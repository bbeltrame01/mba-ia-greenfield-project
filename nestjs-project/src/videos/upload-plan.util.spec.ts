import { planUploadParts } from './upload-plan.util';
import {
  MAX_VIDEO_SIZE_BYTES,
  UPLOAD_PART_SIZE_BYTES,
} from './videos.constants';

describe('planUploadParts', () => {
  it.each([
    ['a single byte', 1, 1, 1],
    ['exactly one part', UPLOAD_PART_SIZE_BYTES, 1, UPLOAD_PART_SIZE_BYTES],
    ['one byte over a part', UPLOAD_PART_SIZE_BYTES + 1, 2, 1],
    ['the largest file', MAX_VIDEO_SIZE_BYTES, 160, UPLOAD_PART_SIZE_BYTES],
  ])('should split %s', (_name, size, total, lastPartSize) => {
    const parts = planUploadParts(size);

    expect(parts).toHaveLength(total);
    expect(parts.at(-1)).toEqual({
      partNumber: total,
      sizeBytes: lastPartSize,
    });
    expect(parts.reduce((sum, part) => sum + part.sizeBytes, 0)).toBe(size);
  });
});
