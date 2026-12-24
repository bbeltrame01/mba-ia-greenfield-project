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

  async getState(videoId: string): Promise<ProcessingJobState> {
    const state = await this.queue.getJobState(videoId);
    if (state === 'unknown') return 'missing';
    return state === 'completed' || state === 'failed' ? 'finished' : 'live';
  }
}
