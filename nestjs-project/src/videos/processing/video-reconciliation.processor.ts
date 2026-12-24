import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { type Job, Queue } from 'bullmq';
import { errorMessage } from '../../common/error-message.util';
import { MetricsService } from '../../observability/metrics.service';
import {
  RECONCILE_VIDEOS_JOB,
  RECONCILIATION_INTERVAL_MS,
  VIDEO_RECONCILIATION_QUEUE,
} from '../lifecycle/video-queue.constants';
import { VideoReconciliationService } from './video-reconciliation.service';

const FAILED_RUNS_KEPT = 50;

@Processor(VIDEO_RECONCILIATION_QUEUE)
export class VideoReconciliationProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(VideoReconciliationProcessor.name);

  constructor(
    @InjectQueue(VIDEO_RECONCILIATION_QUEUE) private readonly queue: Queue,
    private readonly reconciliation: VideoReconciliationService,
    private readonly metrics: MetricsService,
  ) {
    super();
  }

  /** The schedule lives in Redis: more workers do not mean more runs. */
  async onApplicationBootstrap(): Promise<void> {
    await this.queue.upsertJobScheduler(
      RECONCILE_VIDEOS_JOB,
      { every: RECONCILIATION_INTERVAL_MS },
      {
        name: RECONCILE_VIDEOS_JOB,
        opts: { removeOnComplete: true, removeOnFail: FAILED_RUNS_KEPT },
      },
    );
  }

  async process(job: Job): Promise<void> {
    const startedAt = performance.now();
    const seconds = () => (performance.now() - startedAt) / 1000;
    try {
      await this.reconciliation.reconcile();
      this.metrics.recordJob(job.name, 'completed', seconds());
    } catch (err) {
      this.metrics.recordJob(job.name, 'failed', seconds());
      this.logger.error({
        event: 'reconciliation_failed',
        error: errorMessage(err),
      });
      throw err;
    }
  }

  /** Connection and lock problems; without a listener they reach the console. */
  @OnWorkerEvent('error')
  onError(err: Error): void {
    this.logger.error({ event: 'worker_error', error: err.message });
  }
}
