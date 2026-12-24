import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { DataSource, type Repository } from 'typeorm';
import type { Channel } from '../../channels/entities/channel.entity';
import { configModuleOptions } from '../../config/config-module.options';
import { DatabaseModule } from '../../database/database.module';
import { QueueModule } from '../../queue/queue.module';
import { StorageService } from '../../storage/storage.service';
import { cleanAllTables } from '../../test/create-test-data-source';
import {
  createFaststartMp4,
  createMp4,
  createMp4With,
} from '../../test/media-fixtures';
import { SILENT_LOGGER } from '../../test/silent-logger';
import { resetTestBucket } from '../../test/storage';
import { createChannel, createVideo } from '../../test/video-fixtures';
import { Video } from '../entities/video.entity';
import { VideoLifecycleService } from '../lifecycle/video-lifecycle.service';
import {
  RECONCILIATION_INTERVAL_MS,
  VIDEO_RECONCILIATION_QUEUE,
} from '../lifecycle/video-queue.constants';
import { VideoErrorCode, VideoStatus } from '../videos.constants';
import { InvalidMediaError, MediaToolError } from './media.errors';
import { VideoProcessingModule } from './video-processing.module';
import { VideoProcessingService } from './video-processing.service';
import { VideoReconciliationProcessor } from './video-reconciliation.processor';

/** The module is compiled but not started, so no queue consumer runs here. */
describe('VideoProcessingModule (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let storage: StorageService;
  let processing: VideoProcessingService;
  let channel: Channel;
  let mp4: Buffer;

  beforeAll(async () => {
    await resetTestBucket();
    mp4 = createMp4(1);
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot(configModuleOptions),
        DatabaseModule,
        QueueModule.forWorker(),
        VideoProcessingModule,
      ],
    })
      .setLogger(SILENT_LOGGER)
      .compile();
    dataSource = module.get(DataSource);
    videos = dataSource.getRepository(Video);
    storage = module.get(StorageService, { strict: false });
    processing = module.get(VideoProcessingService, { strict: false });
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    channel = await createChannel(dataSource);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await module.close();
  });

  async function createStoredVideo(
    status = VideoStatus.PROCESSING,
    file = mp4,
  ) {
    const video = await createVideo(dataSource, channel, { status });
    await storage.putObject(video.storage_key, file, 'video/mp4');
    return video;
  }
  const thumbnailSize = (id: string) =>
    storage.getObjectSize(`videos/${id}/thumbnail.jpg`);

  describe('VideoProcessingService', () => {
    it('should store the thumbnail and make the video ready', async () => {
      const { id } = await createStoredVideo();

      await processing.process(id);

      await expect(videos.findOneByOrFail({ id })).resolves.toMatchObject({
        status: VideoStatus.READY,
        thumbnail_key: `videos/${id}/thumbnail.jpg`,
        metadata: { container: 'mp4', width: 320, height: 240 },
      });
      await expect(thumbnailSize(id)).resolves.toBeGreaterThan(0);
    });

    it('should ignore a job whose video no longer exists', async () => {
      await expect(processing.process(randomUUID())).resolves.toBeUndefined();
    });

    it.each([VideoStatus.DRAFT, VideoStatus.READY, VideoStatus.ERROR])(
      'should change nothing when the job of a video in %s is delivered',
      async (status) => {
        const { id } = await createStoredVideo(status);

        await processing.process(id);

        const video = await videos.findOneByOrFail({ id });
        expect(video).toMatchObject({ status, metadata: null });
        await expect(thumbnailSize(id)).resolves.toBeNull();
      },
    );

    it('should reach the same result when a job is delivered twice at once', async () => {
      const { id } = await createStoredVideo();

      await Promise.all([processing.process(id), processing.process(id)]);

      const video = await videos.findOneByOrFail({ id });
      expect(video.status).toBe(VideoStatus.READY);
      await expect(thumbnailSize(id)).resolves.toBeGreaterThan(0);
    });

    it('should ask for another attempt when the file cannot be read', async () => {
      const { id } = await createVideo(dataSource, channel, {
        status: VideoStatus.PROCESSING,
      });

      await expect(processing.process(id)).rejects.toThrow(MediaToolError);

      const video = await videos.findOneByOrFail({ id });
      expect(video.status).toBe(VideoStatus.PROCESSING);
    });

    it('should refuse a stored video whose end is missing', async () => {
      const file = createFaststartMp4();
      const { id } = await createStoredVideo(
        VideoStatus.PROCESSING,
        file.subarray(0, file.length / 2),
      );

      await expect(processing.process(id)).rejects.toThrow(InvalidMediaError);

      await expect(thumbnailSize(id)).resolves.toBeNull();
    });

    it('should refuse a stored video cut in the space between header and media', async () => {
      const file = createMp4With(['-moov_size', '60000']);
      const reserved = file.indexOf('free');
      const { id } = await createStoredVideo(
        VideoStatus.PROCESSING,
        file.subarray(0, reserved + 100),
      );

      await expect(processing.process(id)).rejects.toThrow(InvalidMediaError);
    });

    it('should not revive a video that went to error during the processing', async () => {
      const { id } = await createStoredVideo();
      const lifecycle = module.get(VideoLifecycleService, { strict: false });
      const putObject = storage.putObject.bind(storage);
      jest
        .spyOn(storage, 'putObject')
        .mockImplementationOnce(async (...args) => {
          await putObject(...args);
          await lifecycle.markError(id, VideoErrorCode.PROCESSING_FAILED);
        });

      await processing.process(id);

      await expect(videos.findOneByOrFail({ id })).resolves.toMatchObject({
        status: VideoStatus.ERROR,
        error_code: VideoErrorCode.PROCESSING_FAILED,
        metadata: null,
      });
    });
  });

  it('should keep a single reconciliation schedule, however many workers start', async () => {
    const processor = module.get(VideoReconciliationProcessor, {
      strict: false,
    });
    const queue = module.get<Queue>(getQueueToken(VIDEO_RECONCILIATION_QUEUE), {
      strict: false,
    });
    await queue.obliterate({ force: true });

    await Promise.all([
      processor.onApplicationBootstrap(),
      processor.onApplicationBootstrap(),
    ]);
    await processor.onApplicationBootstrap();

    const schedulers = await queue.getJobSchedulers();
    expect(schedulers).toHaveLength(1);
    expect(Number(schedulers[0].every)).toBe(RECONCILIATION_INTERVAL_MS);
    await queue.obliterate({ force: true });
  });
});
