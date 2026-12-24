export const VIDEO_PROCESSING_QUEUE = 'video-processing';
export const PROCESS_VIDEO_JOB = 'process-video';

export const VIDEO_RECONCILIATION_QUEUE = 'video-reconciliation';
export const RECONCILE_VIDEOS_JOB = 'reconcile-videos';

/** Total runs of a job, the first one included. */
export const PROCESSING_ATTEMPTS = 3;
/** First wait between attempts; doubles on each one (5 s, 10 s). */
export const PROCESSING_BACKOFF_MS = 5_000;

export const RECONCILIATION_INTERVAL_MS = 5 * 60_000;
/** Time in `processing` after which a video is checked against the queue. */
export const STUCK_AFTER_MS = 15 * 60_000;
