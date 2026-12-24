export enum VideoStatus {
  DRAFT = 'draft',
  PROCESSING = 'processing',
  READY = 'ready',
  ERROR = 'error',
}

export enum VideoErrorCode {
  /** The file is corrupted, incomplete or not a valid MP4/WebM video. */
  INVALID_FILE = 'INVALID_FILE',
  /** Every processing attempt failed. */
  PROCESSING_FAILED = 'PROCESSING_FAILED',
}

/** Accepted content types and the file extension of each one. */
export const VIDEO_FORMATS: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

export const MAX_VIDEO_SIZE_BYTES = 10 * 1024 ** 3;
export const UPLOAD_PART_SIZE_BYTES = 64 * 1024 ** 2;

export const UPLOAD_URL_TTL_SECONDS = 60 * 60;
/** Long enough to watch and seek a long video without asking the API again. */
export const READ_URL_TTL_SECONDS = 6 * 60 * 60;
