import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Channel } from '../../channels/entities/channel.entity';
import { User } from '../../users/entities/user.entity';
import { Video } from '../entities/video.entity';
import { VideoLifecycleService } from './video-lifecycle.service';
import { VIDEO_PROCESSING_QUEUE } from './video-queue.constants';
import { VideoQueueService } from './video-queue.service';

/** Status changes and job publishing, shared by the API and the worker. */
@Module({
  imports: [
    // Channel and User complete the relations of Video in the worker.
    TypeOrmModule.forFeature([Video, Channel, User]),
    BullModule.registerQueue({ name: VIDEO_PROCESSING_QUEUE }),
  ],
  providers: [VideoLifecycleService, VideoQueueService],
  exports: [TypeOrmModule, VideoLifecycleService, VideoQueueService],
})
export class VideoLifecycleModule {}
