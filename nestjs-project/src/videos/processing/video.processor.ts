import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { type Job, UnrecoverableError } from 'bullmq';
import { errorMessage } from '../../common/error-message.util';
import {
  type JobResult,
  MetricsService,
} from '../../observability/metrics.service';
import { VideoLifecycleService } from '../lifecycle/video-lifecycle.service';
import {
  PROCESSING_ATTEMPTS,
  VIDEO_PROCESSING_QUEUE,
} from '../lifecycle/video-queue.constants';
import type { ProcessVideoJobData } from '../lifecycle/video-queue.service';
import { VideoErrorCode } from '../videos.constants';
import { InvalidMediaError } from './media.errors';
import { VideoProcessingService } from './video-processing.service';

// An interrupted run (worker killed) is delivered again, up to 3 runs in total.
@Processor(VIDEO_PROCESSING_QUEUE, {
  maxStalledCount: PROCESSING_ATTEMPTS - 1,
})
export class VideoProcessor extends WorkerHost {
  private readonly logger = new Logger(VideoProcessor.name);

  constructor(
    private readonly processing: VideoProcessingService,
    private readonly lifecycle: VideoLifecycleService,
    private readonly metrics: MetricsService,
  ) {
    super();
  }

  async process(job: Job<ProcessVideoJobData>): Promise<void> {
    const { videoId } = job.data;
    const attempt = job.attemptsMade + 1;
    const startedAt = performance.now();
    const finish = (result: JobResult, error?: unknown) => {
      const seconds = (performance.now() - startedAt) / 1000;
      this.metrics.recordJob(job.name, result, seconds);
      const entry = {
        event: `job_${result}`,
        video_id: videoId,
        attempt,
        duration_ms: Math.round(seconds * 1000),
        ...(error !== undefined && {
          error: errorMessage(error),
        }),
      };
      if (result === 'completed') this.logger.log(entry);
      else if (result === 'retried') this.logger.warn(entry);
      else this.logger.error(entry);
    };

    this.logger.log({ event: 'job_started', video_id: videoId, attempt });
    try {
      await this.processing.process(videoId);
      finish('completed');
    } catch (err) {
      const isInvalid = err instanceof InvalidMediaError;
      const isLast = attempt >= (job.opts.attempts ?? PROCESSING_ATTEMPTS);
      finish(isInvalid || isLast ? 'failed' : 'retried', err);

      if (isInvalid) {
        await this.lifecycle.markError(videoId, VideoErrorCode.INVALID_FILE);
        throw new UnrecoverableError(err.message);
      }
      if (isLast)
        await this.lifecycle.markError(
          videoId,
          VideoErrorCode.PROCESSING_FAILED,
        );
      throw err;
    }
  }

  /** Connection and lock problems; without a listener they reach the console. */
  @OnWorkerEvent('error')
  onError(err: Error): void {
    this.logger.error({ event: 'worker_error', error: err.message });
  }
}
