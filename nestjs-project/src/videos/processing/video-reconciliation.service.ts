import { Injectable, Logger } from '@nestjs/common';
import { Video } from '../entities/video.entity';
import { VideoLifecycleService } from '../lifecycle/video-lifecycle.service';
import { STUCK_AFTER_MS } from '../lifecycle/video-queue.constants';
import { VideoQueueService } from '../lifecycle/video-queue.service';
import { VideoErrorCode } from '../videos.constants';

/** Finds videos left in `processing` (lost job, crashed worker) and fixes them. */
@Injectable()
export class VideoReconciliationService {
  private readonly logger = new Logger(VideoReconciliationService.name);

  constructor(
    private readonly lifecycle: VideoLifecycleService,
    private readonly queue: VideoQueueService,
  ) {}

  async reconcile(): Promise<void> {
    const limit = new Date(Date.now() - STUCK_AFTER_MS);
    for (const video of await this.lifecycle.findProcessingSince(limit)) {
      const action = await this.fix(video);
      this.logger.warn({
        event: 'stuck_video_checked',
        video_id: video.id,
        action,
      });
    }
  }

  private async fix(
    video: Video,
  ): Promise<'left_alone' | 'republished' | 'marked_as_error'> {
    switch (await this.queue.getState(video.id)) {
      case 'live':
        return 'left_alone';
      case 'finished':
        await this.lifecycle.markError(
          video.id,
          VideoErrorCode.PROCESSING_FAILED,
        );
        return 'marked_as_error';
      case 'missing':
        await this.queue.publish(video.id);
        await this.lifecycle.restartDeadline(video.id);
        return 'republished';
    }
  }
}
