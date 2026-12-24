import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ObservabilityModule } from '../../observability/observability.module';
import { StorageModule } from '../../storage/storage.module';
import { VideoLifecycleModule } from '../lifecycle/video-lifecycle.module';
import { VIDEO_RECONCILIATION_QUEUE } from '../lifecycle/video-queue.constants';
import { MediaService } from './media.service';
import { VideoProcessingService } from './video-processing.service';
import { VideoReconciliationProcessor } from './video-reconciliation.processor';
import { VideoReconciliationService } from './video-reconciliation.service';
import { VideoProcessor } from './video.processor';

/** Queue consumers. Imported by the worker only, never by the API. */
@Module({
  imports: [
    VideoLifecycleModule,
    StorageModule,
    ObservabilityModule,
    BullModule.registerQueue({ name: VIDEO_RECONCILIATION_QUEUE }),
  ],
  providers: [
    MediaService,
    VideoProcessingService,
    VideoReconciliationService,
    VideoProcessor,
    VideoReconciliationProcessor,
  ],
})
export class VideoProcessingModule {}
