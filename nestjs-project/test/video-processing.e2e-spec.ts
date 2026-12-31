import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { StorageService } from '../src/storage/storage.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import {
  createFaststartMp4,
  createLargeMp4,
  createMp4,
  createWebm,
} from '../src/test/media-fixtures';
import { resetTestBucket } from '../src/test/storage';
import type { VideoResponseDto } from '../src/videos/dto/video-response.dto';
import { VIDEO_PROCESSING_QUEUE } from '../src/videos/lifecycle/video-queue.constants';
import {
  UPLOAD_PART_SIZE_BYTES,
  VideoStatus,
} from '../src/videos/videos.constants';
import { WorkerModule } from '../src/worker.module';
import {
  createApi,
  createOwner,
  type Owner,
  sendParts,
  startUpload,
} from './helpers/videos-e2e';

/**
 * Retries take 15 s, but BullMQ schedules them by the wall clock. Under WSL that
 * clock can jump by a minute for an instant, and a retry scheduled then is late.
 */
const RETRY_TIMEOUT_MS = 180_000;

/** The whole path, with the real API, storage, queue, worker and FFmpeg. */
describe('Video processing (e2e)', () => {
  let api: INestApplication<App>;
  let worker: INestApplicationContext;
  let queue: Queue;
  let owner: Owner;

  beforeAll(async () => {
    await resetTestBucket();
    api = await createApi();
    queue = api.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE), {
      strict: false,
    });
    await queue.waitUntilReady();
    await queue.obliterate({ force: true });
    await cleanAllTables(api.get(DataSource));
    worker = await NestFactory.createApplicationContext(WorkerModule, {
      logger: false,
    });
    owner = await createOwner(api);
  }, 30_000);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await worker.close();
    await api.close();
  });

  const http = () => request(api.getHttpServer());

  async function upload(
    file: Buffer,
    options?: { name: string; type: string },
  ): Promise<string> {
    const { video, upload } = await startUpload(api, owner, file, options);
    await sendParts(file, upload);
    await http()
      .post(`/videos/${video.public_id}/upload/completion`)
      .set('Authorization', owner.authorization)
      .expect(202);
    return video.public_id;
  }

  async function waitUntilProcessed(
    publicId: string,
  ): Promise<VideoResponseDto> {
    for (;;) {
      const response = await http()
        .get(`/videos/${publicId}`)
        .set('Authorization', owner.authorization)
        .expect(200);
      const video = response.body as VideoResponseDto;
      if (video.status !== VideoStatus.PROCESSING) return video;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  async function follow(publicId: string, route: string, range?: string) {
    const { headers } = await http()
      .get(`/videos/${publicId}/${route}`)
      .expect(302);
    return fetch(headers.location, range ? { headers: { range } } : {});
  }

  it('should make an MP4 available with duration, metadata and thumbnail', async () => {
    const publicId = await upload(createMp4(2));

    const video = await waitUntilProcessed(publicId);

    expect(video).toMatchObject({
      status: 'ready',
      error_code: null,
      metadata: { container: 'mp4', video_codec: 'h264', width: 320 },
    });
    expect(video.duration_seconds).toBeCloseTo(2, 0);
    const thumbnail = await fetch(video.thumbnail_url!);
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers.get('content-type')).toBe('image/jpeg');
  }, 30_000);

  it('should make a WebM without duration in its header available', async () => {
    const publicId = await upload(createWebm(2, { live: true }), {
      name: 'recording.webm',
      type: 'video/webm',
    });

    const video = await waitUntilProcessed(publicId);

    expect(video.status).toBe('ready');
    expect(video.duration_seconds).toBeCloseTo(2, 0);
  }, 30_000);

  it('should stream ranges and download the same bytes of a file sent in parts, without login', async () => {
    const file = createLargeMp4();
    expect(file.length).toBeGreaterThan(UPLOAD_PART_SIZE_BYTES);
    const publicId = await upload(file);
    const { status } = await waitUntilProcessed(publicId);
    expect(status).toBe('ready');
    await http()
      .post(`/videos/${publicId}/publication`)
      .set('Authorization', owner.authorization)
      .expect(200);

    // Crosses the border between the first and the second part.
    const start = UPLOAD_PART_SIZE_BYTES - 50;
    const range = await follow(
      publicId,
      'stream',
      `bytes=${start}-${start + 99}`,
    );
    const beyond = await follow(publicId, 'stream', `bytes=${file.length}-`);
    const download = await follow(publicId, 'download');

    expect(range.status).toBe(206);
    expect(range.headers.get('content-type')).toBe('video/mp4');
    expect(
      Buffer.from(await range.arrayBuffer()).equals(
        file.subarray(start, start + 100),
      ),
    ).toBe(true);
    expect(beyond.status).toBe(416);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-disposition')).toContain(
      'attachment; filename="my video.mp4"',
    );
    expect(Buffer.from(await download.arrayBuffer()).equals(file)).toBe(true);
  }, 60_000);

  it('should put an invalid file in error without retrying', async () => {
    const inspect = jest.spyOn(
      worker.get(StorageService, { strict: false }),
      'signInternalReadUrl',
    );
    const publicId = await upload(Buffer.from('this is not a video'));

    const video = await waitUntilProcessed(publicId);

    expect(video).toMatchObject({
      status: 'error',
      error_code: 'INVALID_FILE',
    });
    expect(inspect).toHaveBeenCalledTimes(1);
    await expect(queue.getJobCountByTypes('delayed', 'waiting')).resolves.toBe(
      0,
    );
  }, 30_000);

  it('should refuse a cut video without affecting the complete one sent with it', async () => {
    const sign = jest.spyOn(
      worker.get(StorageService, { strict: false }),
      'signInternalReadUrl',
    );
    const file = createFaststartMp4(3);
    const [cutId, completeId] = await Promise.all([
      upload(file.subarray(0, file.length / 2)),
      upload(file),
    ]);

    const [cut, complete] = await Promise.all(
      [cutId, completeId].map(waitUntilProcessed),
    );

    expect(cut).toMatchObject({
      status: 'error',
      error_code: 'INVALID_FILE',
      duration_seconds: null,
      thumbnail_url: null,
    });
    expect(complete).toMatchObject({ status: 'ready', error_code: null });
    expect(sign).toHaveBeenCalledTimes(2);
    await http().get(`/videos/${cutId}`).expect(403);
    await http().get(`/videos/${cutId}/stream`).expect(409);
    await http()
      .get(`/videos/${completeId}/stream`)
      .set('Authorization', owner.authorization)
      .expect(302);
  }, 30_000);

  it(
    'should recover by itself from a temporary failure',
    async () => {
      const putObject = jest
        .spyOn(worker.get(StorageService, { strict: false }), 'putObject')
        .mockRejectedValueOnce(new Error('storage unavailable'));
      const publicId = await upload(createMp4(1));

      const video = await waitUntilProcessed(publicId);

      expect(video.status).toBe('ready');
      expect(putObject).toHaveBeenCalledTimes(2);
    },
    RETRY_TIMEOUT_MS,
  );

  it(
    'should end in error after 3 failed attempts',
    async () => {
      const putObject = jest
        .spyOn(worker.get(StorageService, { strict: false }), 'putObject')
        .mockRejectedValue(new Error('storage unavailable'));
      const publicId = await upload(createMp4(1));

      const video = await waitUntilProcessed(publicId);

      expect(video).toMatchObject({
        status: 'error',
        error_code: 'PROCESSING_FAILED',
      });
      expect(putObject).toHaveBeenCalledTimes(3);
    },
    RETRY_TIMEOUT_MS,
  );
});
