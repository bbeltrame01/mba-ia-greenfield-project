import type { PartSize } from '../storage/storage.service';
import { UPLOAD_PART_SIZE_BYTES } from './videos.constants';

/** Splits a file into parts: all of the same size, except the last one. */
export function planUploadParts(sizeBytes: number): PartSize[] {
  const total = Math.ceil(sizeBytes / UPLOAD_PART_SIZE_BYTES);

  return Array.from({ length: total }, (_, index) => ({
    partNumber: index + 1,
    sizeBytes: Math.min(
      UPLOAD_PART_SIZE_BYTES,
      sizeBytes - index * UPLOAD_PART_SIZE_BYTES,
    ),
  }));
}
