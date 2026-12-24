import { getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Queue, Worker } from 'bullmq';
import { DataSource, type Repository } from 'typeorm';
import type { Channel } from '../../channels/entities/channel.entity';
import { configModuleOptions } from '../../config/config-module.options';
import queueConfig from '../../config/queue.config';
import { DatabaseModule } from '../../database/database.module';
import { QueueModule } from '../../queue/queue.module';
import { cleanAllTables } from '../../test/create-test-data-source';
import { createChannel, createVideo } from '../../test/video-fixtures';
import { Video } from '../entities/video.entity';
import { VideoLifecycleModule } from '../lifecycle/video-lifecycle.module';
import {
  STUCK_AFTER_MS,
  VIDEO_PROCESSING_QUEUE,
} from '../lifecycle/video-queue.constants';
import { VideoQueueService } from '../lifecycle/video-queue.service';
import { VideoErrorCode, VideoStatus } from '../videos.constants';
import { VideoReconciliationService } from './video-reconciliation.service';
import { SILENT_LOGGER } from '../../test/silent-logger';

describe('VideoReconciliationService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let queue: Queue;
  let queueService: VideoQueueService;
  let reconciliation: VideoReconciliationService;
  let channel: Channel;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot(configModuleOptions),
        DatabaseModule,
        QueueModule.forWorker(),
        VideoLifecycleModule,
      ],
      providers: [VideoReconciliationService],
    })
      .setLogger(SILENT_LOGGER)
      .compile();
    dataSource = module.get(DataSource);
    videos = dataSource.getRepository(Video);
    queue = module.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE));
    queueService = module.get(VideoQueueService);
    reconciliation = module.get(VideoReconciliationService);
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    await queue.obliterate({ force: true });
    channel = await createChannel(dataSource);
  });

  afterAll(async () => {
    await queue.obliterate({ force: true });
    await module.close();
  });

  const createStuckVideo = () =>
    createVideo(dataSource, channel, {
      status: VideoStatus.PROCESSING,
      processing_started_at: new Date(Date.now() - STUCK_AFTER_MS - 60_000),
    });

  it('should publish again a video whose job was lost and restart its deadline', async () => {
    const { id, processing_started_at } = await createStuckVideo();

    await reconciliation.reconcile();

    await expect(queueService.getState(id)).resolves.toBe('live');
    const video = await videos.findOneByOrFail({ id });
    expect(video.status).toBe(VideoStatus.PROCESSING);
    expect(video.processing_started_at!.getTime()).toBeGreaterThan(
      processing_started_at!.getTime(),
    );
  });

  it('should leave alone a video whose job is still live', async () => {
    const stuck = await createStuckVideo();
    await queueService.publish(stuck.id);

    await reconciliation.reconcile();

    const video = await videos.findOneByOrFail({ id: stuck.id });
    expect(video.processing_started_at).toEqual(stuck.processing_started_at);
    expect(video.status).toBe(VideoStatus.PROCESSING);
  });

  it('should mark as error a video whose job already failed', async () => {
    const { id } = await createStuckVideo();
    await queue.add('process-video', { videoId: id }, { jobId: id });
    const { host, port, prefix } = queueConfig();
    const worker = new Worker(
      VIDEO_PROCESSING_QUEUE,
      () => Promise.reject(new Error('worker lost the database')),
      { connection: { host, port, maxRetriesPerRequest: null }, prefix },
    );
    await new Promise((resolve) => worker.once('failed', resolve));
    await worker.close();

    await reconciliation.reconcile();

    await expect(videos.findOneByOrFail({ id })).resolves.toMatchObject({
      status: VideoStatus.ERROR,
      error_code: VideoErrorCode.PROCESSING_FAILED,
    });
  });

  it('should not touch a video within the deadline', async () => {
    const { id } = await createVideo(dataSource, channel, {
      status: VideoStatus.PROCESSING,
      processing_started_at: new Date(),
    });

    await reconciliation.reconcile();

    await expect(queueService.getState(id)).resolves.toBe('missing');
  });
});
