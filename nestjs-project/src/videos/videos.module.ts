import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ChannelsModule } from '../channels/channels.module';
import { StorageModule } from '../storage/storage.module';
import { VideoLifecycleModule } from './lifecycle/video-lifecycle.module';
import { VideoUploadsService } from './uploads/video-uploads.service';
import { VideosController } from './videos.controller';
import { VideosService } from './videos.service';

@Module({
  imports: [AuthModule, ChannelsModule, StorageModule, VideoLifecycleModule],
  controllers: [VideosController],
  providers: [VideosService, VideoUploadsService],
  exports: [VideosService],
})
export class VideosModule {}
