import { randomBytes } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import {
  ThrottlerStorage,
  type ThrottlerStorageService,
} from '@nestjs/throttler';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource, type Repository } from 'typeorm';
import { MetricsService } from '../src/observability/metrics.service';
import { StorageService } from '../src/storage/storage.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { resetTestBucket } from '../src/test/storage';
import { createVideo } from '../src/test/video-fixtures';
import { Video } from '../src/videos/entities/video.entity';
import { VIDEO_PROCESSING_QUEUE } from '../src/videos/lifecycle/video-queue.constants';
import { VideoQueueService } from '../src/videos/lifecycle/video-queue.service';
import type { UploadResponseDto } from '../src/videos/dto/upload-response.dto';
import {
  MAX_VIDEO_SIZE_BYTES,
  UPLOAD_PART_SIZE_BYTES,
  VideoStatus,
} from '../src/videos/videos.constants';
import {
  createApi,
  createOwner,
  type Owner,
  sendParts,
  startUpload,
} from './helpers/videos-e2e';

const VALID_BODY = {
  title: 'My video',
  file_name: 'video.mp4',
  content_type: 'video/mp4',
  size_bytes: 1024,
};
const SMALL_FILE = Buffer.from('content of a small file');

describe('Videos (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let queue: Queue;
  let throttlerStorage: ThrottlerStorageService;
  let owner: Owner;
  let stranger: Owner;

  beforeAll(async () => {
    await resetTestBucket();
    app = await createApi();
    dataSource = app.get(DataSource);
    videos = dataSource.getRepository(Video);
    queue = app.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE), {
      strict: false,
    });
    throttlerStorage = app.get<ThrottlerStorageService>(ThrottlerStorage, {
      strict: false,
    });
    await queue.waitUntilReady();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    await queue.obliterate({ force: true });
    throttlerStorage.storage.clear();
    owner = await createOwner(app);
    stranger = await createOwner(app);
  });

  afterAll(async () => {
    await queue.obliterate({ force: true });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const resume = (publicId: string, user = owner) =>
    http()
      .get(`/videos/${publicId}/upload`)
      .set('Authorization', user.authorization);
  const complete = (publicId: string, user = owner) =>
    http()
      .post(`/videos/${publicId}/upload/completion`)
      .set('Authorization', user.authorization);

  describe('POST /videos', () => {
    const post = (body: object) =>
      http()
        .post('/videos')
        .set('Authorization', owner.authorization)
        .send(body);

    it('should create a draft in the channel of the user, with a unique URL', async () => {
      const { body } = await post(VALID_BODY).expect(201);

      expect(body.video).toMatchObject({
        title: 'My video',
        status: 'draft',
        size_bytes: 1024,
        duration_seconds: null,
        thumbnail_url: null,
      });
      expect(body.video.url).toMatch(
        new RegExp(`/videos/${body.video.public_id}$`),
      );
      expect(body.upload).toMatchObject({ total_parts: 1, received_parts: [] });
      const saved = await videos.findOneByOrFail({
        public_id: body.video.public_id,
      });
      expect(saved.channel_id).toBe(owner.channel.id);
    });

    it('should never expose the internal id', async () => {
      const { body } = await post(VALID_BODY).expect(201);

      const { id } = await videos.findOneByOrFail({
        public_id: body.video.public_id,
      });
      expect(JSON.stringify(body.video)).not.toContain(id);
    });

    it('should accept a file of exactly 10GB', async () => {
      const { body } = await post({
        ...VALID_BODY,
        size_bytes: MAX_VIDEO_SIZE_BYTES,
      }).expect(201);

      expect(body.upload.pending_parts).toHaveLength(160);
    });

    it.each([
      ['no title', { title: undefined }],
      ['a blank title', { title: '   ' }],
      ['no size', { size_bytes: undefined }],
      ['an empty file', { size_bytes: 0 }],
      ['an unknown field', { status: 'ready' }],
    ])('should return 400 with %s', async (_name, change) => {
      const { body } = await post({ ...VALID_BODY, ...change }).expect(400);

      expect(body.error).toBe('VALIDATION_ERROR');
      await expect(videos.count()).resolves.toBe(0);
    });

    it('should return 413 above 10GB', async () => {
      const { body } = await post({
        ...VALID_BODY,
        size_bytes: MAX_VIDEO_SIZE_BYTES + 1,
      }).expect(413);

      expect(body.error).toBe('VIDEO_TOO_LARGE');
    });

    it('should return 415 for another format', async () => {
      const { body } = await post({
        ...VALID_BODY,
        file_name: 'video.avi',
        content_type: 'video/x-msvideo',
      }).expect(415);

      expect(body.error).toBe('UNSUPPORTED_VIDEO_FORMAT');
    });

    it('should return 401 without a token or with an invalid one', async () => {
      await http().post('/videos').send(VALID_BODY).expect(401);
      await http()
        .post('/videos')
        .set('Authorization', 'Bearer invalid')
        .send(VALID_BODY)
        .expect(401);
    });
  });

  describe('GET /videos/:publicId/upload', () => {
    it('should resume an interrupted upload with only what is missing and keep the file intact', async () => {
      const file = randomBytes(UPLOAD_PART_SIZE_BYTES + 100);
      const { video, upload } = await startUpload(app, owner, file);
      await sendParts(file, upload, [upload.pending_parts[1]]);

      const { body } = await resume(video.public_id).expect(200);

      const resumed = body as UploadResponseDto;
      expect(resumed.received_parts).toEqual([2]);
      expect(resumed.pending_parts.map((part) => part.part_number)).toEqual([
        1,
      ]);
      await sendParts(file, resumed);
      await complete(video.public_id).expect(202);

      const { storage_key } = await videos.findOneByOrFail({
        public_id: video.public_id,
      });
      const url = await app
        .get(StorageService, { strict: false })
        .signInternalReadUrl(storage_key, 10 * 60);
      const stored = await (await fetch(url)).arrayBuffer();
      expect(Buffer.from(stored).equals(file)).toBe(true);
    });

    it('should return 401 without a token, 403 to another user and 404 for an unknown video', async () => {
      const { video } = await startUpload(app, owner, SMALL_FILE);

      await http().get(`/videos/${video.public_id}/upload`).expect(401);
      const denied = await resume(video.public_id, stranger).expect(403);
      const unknown = await resume('unknown').expect(404);

      expect(denied.body.error).toBe('VIDEO_ACCESS_DENIED');
      expect(unknown.body.error).toBe('VIDEO_NOT_FOUND');
    });

    it('should return 409 after the upload was completed', async () => {
      const { public_id } = await createVideo(dataSource, owner.channel, {
        status: VideoStatus.PROCESSING,
      });

      const { body } = await resume(public_id).expect(409);

      expect(body.error).toBe('UPLOAD_NOT_RESUMABLE');
    });
  });

  describe('POST /videos/:publicId/upload/completion', () => {
    it('should send the video for processing and publish one job', async () => {
      const { video, upload } = await startUpload(app, owner, SMALL_FILE);
      await sendParts(SMALL_FILE, upload);

      const { body } = await complete(video.public_id).expect(202);

      expect(body.status).toBe('processing');
      const { id } = await videos.findOneByOrFail({
        public_id: video.public_id,
      });
      await expect(queue.getJob(id)).resolves.toBeDefined();
    });

    it('should not duplicate the processing when repeated, even at the same time', async () => {
      const { video, upload } = await startUpload(app, owner, SMALL_FILE);
      await sendParts(SMALL_FILE, upload);

      const responses = await Promise.all([
        complete(video.public_id),
        complete(video.public_id),
      ]);
      const repeated = await complete(video.public_id);

      expect([...responses, repeated].map((res) => res.status)).toEqual([
        202, 202, 202,
      ]);
      await expect(queue.getJobCountByTypes('waiting')).resolves.toBe(1);
    });

    it('should return 409 when parts are missing and keep the draft', async () => {
      const { video } = await startUpload(app, owner, SMALL_FILE);

      const { body } = await complete(video.public_id).expect(409);

      expect(body.error).toBe('UPLOAD_INCOMPLETE');
      const saved = await videos.findOneByOrFail({
        public_id: video.public_id,
      });
      expect(saved.status).toBe(VideoStatus.DRAFT);
    });

    it('should return 503, keep the draft and work when repeated after a queue failure', async () => {
      const { video, upload } = await startUpload(app, owner, SMALL_FILE);
      await sendParts(SMALL_FILE, upload);
      jest
        .spyOn(app.get(VideoQueueService, { strict: false }), 'publish')
        .mockRejectedValueOnce(new Error('queue down'));

      const { body } = await complete(video.public_id).expect(503);

      expect(body.error).toBe('PROCESSING_QUEUE_UNAVAILABLE');
      const saved = await videos.findOneByOrFail({
        public_id: video.public_id,
      });
      expect(saved.status).toBe(VideoStatus.DRAFT);
      const resumed = await resume(video.public_id).expect(200);
      expect(resumed.body.pending_parts).toEqual([]);
      await complete(video.public_id).expect(202);
    });

    it('should return 409 when the video is in error', async () => {
      const { public_id } = await createVideo(dataSource, owner.channel, {
        status: VideoStatus.ERROR,
      });

      const { body } = await complete(public_id).expect(409);

      expect(body.error).toBe('INVALID_VIDEO_STATUS');
    });

    it('should return 401 without a token, 403 to another user and 404 for an unknown video', async () => {
      const { video } = await startUpload(app, owner, SMALL_FILE);

      await http()
        .post(`/videos/${video.public_id}/upload/completion`)
        .expect(401);
      await complete(video.public_id, stranger).expect(403);
      await complete('unknown').expect(404);
    });
  });

  describe('GET /videos/:publicId', () => {
    const get = (publicId: string, user?: Owner) => {
      const req = http().get(`/videos/${publicId}`);
      return user ? req.set('Authorization', user.authorization) : req;
    };

    it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
      'should show a video in %s only to its owner',
      async (status) => {
        const { public_id } = await createVideo(dataSource, owner.channel, {
          status,
        });

        const { body } = await get(public_id, owner).expect(200);

        expect(body.status).toBe(status);
        await get(public_id, stranger).expect(403);
        await get(public_id).expect(403);
      },
    );

    it('should show a ready video to anyone', async () => {
      const { public_id } = await createVideo(dataSource, owner.channel, {
        status: VideoStatus.READY,
        published_at: new Date(),
      });

      await get(public_id).expect(200);
      await get(public_id, stranger).expect(200);
    });

    it('should return 401 for an invalid token and 404 for an unknown video', async () => {
      const { public_id } = await createVideo(dataSource, owner.channel, {
        status: VideoStatus.READY,
        published_at: new Date(),
      });

      await http()
        .get(`/videos/${public_id}`)
        .set('Authorization', 'Bearer invalid')
        .expect(401);
      await get('unknown').expect(404);
    });
  });

  describe.each(['stream', 'download'])('GET /videos/:publicId/%s', (route) => {
    it.each([VideoStatus.DRAFT, VideoStatus.PROCESSING, VideoStatus.ERROR])(
      'should return 409 for a video in %s, even to its owner',
      async (status) => {
        const { public_id } = await createVideo(dataSource, owner.channel, {
          status,
        });

        const { body } = await http()
          .get(`/videos/${public_id}/${route}`)
          .set('Authorization', owner.authorization)
          .expect(409);

        expect(body.error).toBe('VIDEO_NOT_READY');
      },
    );

    it('should return 404 for an unknown video', async () => {
      const { body } = await http().get(`/videos/unknown/${route}`).expect(404);

      expect(body.error).toBe('VIDEO_NOT_FOUND');
    });

    it('should redirect to a temporary URL that is not cached', async () => {
      const { public_id } = await createVideo(dataSource, owner.channel, {
        status: VideoStatus.READY,
        published_at: new Date(),
      });

      const { headers } = await http()
        .get(`/videos/${public_id}/${route}`)
        .expect(302);

      expect(headers.location).toContain('X-Amz-Expires=21600');
      expect(headers['cache-control']).toBe('no-store');
    });
  });

  describe('rate limit', () => {
    it('should allow more queries than the global limit', async () => {
      const { public_id } = await createVideo(dataSource, owner.channel, {
        status: VideoStatus.READY,
        published_at: new Date(),
      });

      for (let i = 0; i < 30; i++)
        await http().get(`/videos/${public_id}`).expect(200);
    });

    it('should count upload requests per user', async () => {
      for (let i = 0; i < 60; i++) await resume('unknown').expect(404);

      await resume('unknown').expect(429);
      await resume('unknown', stranger).expect(404);
    });
  });

  it('should count refused requests under the route pattern', async () => {
    await http().get('/videos/some-id/upload').expect(401);

    const metrics = app.get(MetricsService, { strict: false });
    await expect(metrics.registry.metrics()).resolves.toMatch(
      /http_requests_total\{method="GET",route="\/videos\/:publicId\/upload",status="401"\} \d+/,
    );
  });
});
