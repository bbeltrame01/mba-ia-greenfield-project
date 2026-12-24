import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource, type Repository } from 'typeorm';
import { configModuleOptions } from '../../config/config-module.options';
import type { Channel } from '../../channels/entities/channel.entity';
import { DatabaseModule } from '../../database/database.module';
import { QueueModule } from '../../queue/queue.module';
import { cleanAllTables } from '../../test/create-test-data-source';
import { createChannel, createVideo } from '../../test/video-fixtures';
import { Video } from '../entities/video.entity';
import { VideoErrorCode, VideoStatus } from '../videos.constants';
import { VideoLifecycleModule } from './video-lifecycle.module';
import {
  type ProcessingResult,
  VideoLifecycleService,
} from './video-lifecycle.service';

const RESULT: ProcessingResult = {
  durationSeconds: 12.34,
  thumbnailKey: 'videos/1/thumbnail.jpg',
  metadata: {
    container: 'mp4',
    video_codec: 'h264',
    audio_codec: null,
    width: 640,
    height: 480,
    frame_rate: 30,
    bit_rate: 1000,
  },
};

describe('VideoLifecycleService (integration)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let lifecycle: VideoLifecycleService;
  let videos: Repository<Video>;
  let channel: Channel;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot(configModuleOptions),
        DatabaseModule,
        QueueModule.forProducer(),
        VideoLifecycleModule,
      ],
    }).compile();
    dataSource = module.get(DataSource);
    lifecycle = module.get(VideoLifecycleService);
    videos = dataSource.getRepository(Video);
  });

  afterAll(async () => {
    await module.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    channel = await createChannel(dataSource);
  });

  it('should move a draft to processing and register when', async () => {
    const { id } = await createVideo(dataSource, channel);

    await expect(lifecycle.startProcessing(id)).resolves.toBe(true);

    const video = await videos.findOneByOrFail({ id });
    expect(video.status).toBe(VideoStatus.PROCESSING);
    expect(Date.now() - video.processing_started_at!.getTime()).toBeLessThan(
      300_000,
    );
  });

  it('should let only one of two simultaneous calls start the processing', async () => {
    const { id } = await createVideo(dataSource, channel);

    const results = await Promise.all([
      lifecycle.startProcessing(id),
      lifecycle.startProcessing(id),
    ]);

    expect(results.sort()).toEqual([false, true]);
  });

  it('should store the result when the video becomes ready', async () => {
    const { id } = await createVideo(dataSource, channel, {
      status: VideoStatus.PROCESSING,
    });

    await expect(lifecycle.markReady(id, RESULT)).resolves.toBe(true);

    await expect(videos.findOneByOrFail({ id })).resolves.toMatchObject({
      status: VideoStatus.READY,
      duration_seconds: 12.34,
      metadata: RESULT.metadata,
      thumbnail_key: RESULT.thumbnailKey,
    });
  });

  it('should let only one of two simultaneous results win, without mixing them', async () => {
    const { id } = await createVideo(dataSource, channel, {
      status: VideoStatus.PROCESSING,
    });

    const [ready, error] = await Promise.all([
      lifecycle.markReady(id, RESULT),
      lifecycle.markError(id, VideoErrorCode.PROCESSING_FAILED),
    ]);

    expect(ready).toBe(!error);
    await expect(videos.findOneByOrFail({ id })).resolves.toMatchObject(
      ready
        ? { status: VideoStatus.READY, error_code: null }
        : { status: VideoStatus.ERROR, metadata: null, thumbnail_key: null },
    );
  });

  it('should clear the deadline when the processing is undone', async () => {
    const { id } = await createVideo(dataSource, channel);
    await lifecycle.startProcessing(id);

    await expect(lifecycle.returnToDraft(id)).resolves.toBe(true);

    await expect(videos.findOneByOrFail({ id })).resolves.toMatchObject({
      status: VideoStatus.DRAFT,
      processing_started_at: null,
    });
    await expect(lifecycle.startProcessing(id)).resolves.toBe(true);
  });

  it('should change only the video of the call', async () => {
    const [target, other] = [
      await createVideo(dataSource, channel),
      await createVideo(dataSource, channel),
    ];

    await lifecycle.startProcessing(target.id);

    const { status } = await videos.findOneByOrFail({ id: other.id });
    expect(status).toBe(VideoStatus.DRAFT);
  });

  it.each([VideoStatus.DRAFT, VideoStatus.READY, VideoStatus.ERROR])(
    'should not finish or undo the processing of a video in %s',
    async (status) => {
      const { id } = await createVideo(dataSource, channel, { status });

      await expect(lifecycle.markReady(id, RESULT)).resolves.toBe(false);
      await expect(
        lifecycle.markError(id, VideoErrorCode.INVALID_FILE),
      ).resolves.toBe(false);
      await expect(lifecycle.returnToDraft(id)).resolves.toBe(false);

      const video = await videos.findOneByOrFail({ id });
      expect(video).toMatchObject({ status, error_code: null });
    },
  );

  it('should find only the videos in processing since before the limit', async () => {
    const minutesAgo = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000);
    const stuck = await createVideo(dataSource, channel, {
      status: VideoStatus.PROCESSING,
      processing_started_at: minutesAgo(20),
    });
    await createVideo(dataSource, channel, {
      status: VideoStatus.PROCESSING,
      processing_started_at: minutesAgo(5),
    });
    await createVideo(dataSource, channel, {
      status: VideoStatus.READY,
      processing_started_at: minutesAgo(20),
    });

    const found = await lifecycle.findProcessingSince(minutesAgo(15));

    expect(found.map((video) => video.id)).toEqual([stuck.id]);
  });
});
