import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { configModuleOptions } from './config/config-module.options';
import { DatabaseModule } from './database/database.module';
import { QueueModule } from './queue/queue.module';
import { VideoProcessingModule } from './videos/processing/video-processing.module';

/** Root of the video worker: no controllers, no HTTP. */
@Module({
  imports: [
    ConfigModule.forRoot(configModuleOptions),
    DatabaseModule,
    QueueModule.forWorker(),
    VideoProcessingModule,
  ],
})
export class WorkerModule {}
