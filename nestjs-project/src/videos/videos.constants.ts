export enum VideoStatus {
  DRAFT = 'draft',
  PROCESSING = 'processing',
  READY = 'ready',
  ERROR = 'error',
}

/** `unlisted`: watchable through the link, left out of every listing. */
export enum VideoVisibility {
  PUBLIC = 'public',
  UNLISTED = 'unlisted',
}

export enum VideoCategory {
  GAMING = 'gaming',
  MUSIC = 'music',
  PROGRAMMING = 'programming',
  PODCASTS = 'podcasts',
  NEWS = 'news',
  SPORTS = 'sports',
  SCIENCE_TECHNOLOGY = 'science_technology',
  EDUCATION = 'education',
}

export enum VideoSort {
  LATEST = 'latest',
  POPULAR = 'popular',
  OLDEST = 'oldest',
}

export const MAX_DESCRIPTION_LENGTH = 5000;
export const DEFAULT_PAGE_SIZE = 12;
export const MAX_PAGE_SIZE = 48;

/** Accepted thumbnail types and the file extension of each one. */
export const THUMBNAIL_FORMATS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const MAX_THUMBNAIL_SIZE_BYTES = 2 * 1024 ** 2;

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
