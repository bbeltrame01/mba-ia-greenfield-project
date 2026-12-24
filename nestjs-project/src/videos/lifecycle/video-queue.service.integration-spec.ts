import { randomUUID } from 'node:crypto';
import { type AddressInfo, connect, createServer } from 'node:net';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Queue, Worker } from 'bullmq';
import queueConfig from '../../config/queue.config';
import { QueueModule } from '../../queue/queue.module';
import { SILENT_LOGGER } from '../../test/silent-logger';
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

  it('should report a failed job as finished and forget a completed one', async () => {
    const [failed, completed] = [randomUUID(), randomUUID()];
    const { host, port, prefix } = queueConfig();
    for (const jobId of [failed, completed])
      await queue.add(
        'process-video',
        { videoId: jobId },
        { jobId, removeOnComplete: true },
      );
    const worker = new Worker<{ videoId: string }>(
      VIDEO_PROCESSING_QUEUE,
      ({ data }) =>
        data.videoId === failed
          ? Promise.reject(new Error('failed on purpose'))
          : Promise.resolve(),
      { connection: { host, port, maxRetriesPerRequest: null }, prefix },
    );
    await new Promise<void>((resolve) =>
      worker.once('drained', () => resolve()),
    );
    await worker.close();

    await expect(service.getState(failed)).resolves.toBe('finished');
    await expect(service.getState(completed)).resolves.toBe('missing');
  });

  it('should refuse to publish while Redis was never reachable, and work when it is', async () => {
    const { host, port } = queueConfig();
    const proxy = createServer((client) => {
      const redis = connect(port, host);
      client.pipe(redis).pipe(client);
      client.on('error', () => redis.destroy());
      redis.on('error', () => client.destroy());
    });
    const listen = (onPort: number) =>
      new Promise<void>((resolve) => proxy.listen(onPort, resolve));
    await listen(0);
    const closedPort = (proxy.address() as AddressInfo).port;
    await new Promise((resolve) => proxy.close(resolve));
    const offline = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [queueConfig] }),
        QueueModule.forProducer(),
        BullModule.registerQueue({ name: VIDEO_PROCESSING_QUEUE }),
      ],
      providers: [VideoQueueService],
    })
      .overrideProvider(queueConfig.KEY)
      .useValue({ ...queueConfig(), host: '127.0.0.1', port: closedPort })
      .setLogger(SILENT_LOGGER)
      .compile();
    const publish = async () => {
      try {
        await offline.get(VideoQueueService).publish(randomUUID());
        return 'published';
      } catch {
        return 'refused';
      }
    };

    const whileOffline = await Promise.race([
      publish(),
      new Promise((resolve) => setTimeout(resolve, 5_000, 'still waiting')),
    ]);
    // Nothing may be left waiting to be published when Redis comes back.
    await listen(closedPort);
    await offline
      .get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE))
      .waitUntilReady();
    const lateJobs = await queue.getJobCountByTypes('waiting');
    const whileOnline = await publish();
    await offline.close();
    await new Promise((resolve) => proxy.close(resolve));
    expect({ whileOffline, lateJobs, whileOnline }).toEqual({
      whileOffline: 'refused',
      lateJobs: 0,
      whileOnline: 'published',
    });
  }, 30_000);
});
