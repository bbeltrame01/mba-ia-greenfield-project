import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  PROCESS_VIDEO_JOB,
  PROCESSING_ATTEMPTS,
  PROCESSING_BACKOFF_MS,
  VIDEO_PROCESSING_QUEUE,
} from './video-queue.constants';

export interface ProcessVideoJobData {
  videoId: string;
}

export type ProcessingJobState = 'live' | 'finished' | 'missing';

const FAILED_JOB_RETENTION_SECONDS = 7 * 24 * 60 * 60;
const CONNECTION_TIMEOUT_MS = 2_000;

@Injectable()
export class VideoQueueService {
  private readonly logger = new Logger(VideoQueueService.name);

  constructor(
    @InjectQueue(VIDEO_PROCESSING_QUEUE)
    private readonly queue: Queue<ProcessVideoJobData>,
  ) {
    this.queue.on('error', (err) =>
      this.logger.error({ event: 'queue_error', error: err.message }),
    );
  }

  /** The video id is the job id, so publishing again never duplicates a job. */
  async publish(videoId: string): Promise<void> {
    await this.waitForConnection();
    await this.queue.add(
      PROCESS_VIDEO_JOB,
      { videoId },
      {
        jobId: videoId,
        attempts: PROCESSING_ATTEMPTS,
        backoff: { type: 'exponential', delay: PROCESSING_BACKOFF_MS },
        // A kept job would block a later one with the same id.
        removeOnComplete: true,
        removeOnFail: { age: FAILED_JOB_RETENTION_SECONDS },
      },
    );
  }

  /**
   * When Redis is down since the process started, BullMQ waits for the first
   * connection with no time limit, whatever the connection options. The wait
   * comes before `add`, so giving up never leaves a job to be published later.
   */
  private async waitForConnection(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('Redis is unreachable')),
        CONNECTION_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([this.queue.waitUntilReady(), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  async getState(videoId: string): Promise<ProcessingJobState> {
    const state = await this.queue.getJobState(videoId);
    if (state === 'unknown') return 'missing';
    return state === 'completed' || state === 'failed' ? 'finished' : 'live';
  }
}
