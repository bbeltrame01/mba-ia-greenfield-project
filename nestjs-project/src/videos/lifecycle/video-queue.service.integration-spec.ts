import { randomUUID } from 'node:crypto';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import queueConfig from '../../config/queue.config';
import { QueueModule } from '../../queue/queue.module';
import { VIDEO_PROCESSING_QUEUE } from './video-queue.constants';
import { VideoQueueService } from './video-queue.service';

describe('VideoQueueService (integration)', () => {
  let module: TestingModule;
  let service: VideoQueueService;
  let queue: Queue;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [queueConfig] }),
        QueueModule.forProducer(),
        BullModule.registerQueue({ name: VIDEO_PROCESSING_QUEUE }),
      ],
      providers: [VideoQueueService],
    }).compile();
    service = module.get(VideoQueueService);
    queue = module.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE));
    await queue.waitUntilReady();
  });

  beforeEach(async () => {
    await queue.obliterate({ force: true });
  });

  afterAll(async () => {
    await queue.obliterate({ force: true });
    await module.close();
  });

  it('should publish with 3 attempts and increasing waits', async () => {
    const videoId = randomUUID();

    await service.publish(videoId);

    const job = await queue.getJob(videoId);
    expect(job?.data).toEqual({ videoId });
    expect(job?.opts).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
    });
  });

  it('should keep a single job when the same video is published again', async () => {
    const videoId = randomUUID();

    await service.publish(videoId);
    await service.publish(videoId);

    await expect(queue.getJobCountByTypes('waiting')).resolves.toBe(1);
  });

  it('should tell a live job from a missing one', async () => {
    const videoId = randomUUID();
    await service.publish(videoId);

    await expect(service.getState(videoId)).resolves.toBe('live');
    await expect(service.getState(randomUUID())).resolves.toBe('missing');
  });
});
