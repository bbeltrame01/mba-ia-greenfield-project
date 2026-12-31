import { randomBytes } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ThrottlerStorage,
  type ThrottlerStorageService,
} from '@nestjs/throttler';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource, type Repository } from 'typeorm';
import authConfig from '../src/config/auth.config';
import { StorageService } from '../src/storage/storage.service';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { resetTestBucket } from '../src/test/storage';
import { createVideo } from '../src/test/video-fixtures';
import { User } from '../src/users/entities/user.entity';
import { Video } from '../src/videos/entities/video.entity';
import { VIDEO_PROCESSING_QUEUE } from '../src/videos/lifecycle/video-queue.constants';
import {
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
const FILE = Buffer.from('content of a small file');
/** A heart as phones type it: 2 characters in the database, 1 for the DTO. */
const HEART = '\u2764\ufe0f';

/** Hostile input, failing dependencies and simultaneous requests. */
describe('Videos under adverse conditions (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let videos: Repository<Video>;
  let queue: Queue;
  let storage: StorageService;
  let throttlerStorage: ThrottlerStorageService;
  let owner: Owner;

  beforeAll(async () => {
    await resetTestBucket();
    app = await createApi();
    dataSource = app.get(DataSource);
    videos = dataSource.getRepository(Video);
    storage = app.get(StorageService, { strict: false });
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
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await queue.obliterate({ force: true });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const post = (body: object, authorization = owner.authorization) =>
    http().post('/videos').set('Authorization', authorization).send(body);
  const complete = (publicId: string) =>
    http()
      .post(`/videos/${publicId}/upload/completion`)
      .set('Authorization', owner.authorization);
  const findVideo = (publicId: string) =>
    videos.findOneByOrFail({ public_id: publicId });
  async function readFile(publicId: string): Promise<Buffer> {
    const { storage_key } = await findVideo(publicId);
    const url = await storage.signInternalReadUrl(storage_key, 10 * 60);
    return Buffer.from(await (await fetch(url)).arrayBuffer());
  }

  describe('input', () => {
    it('should store a title of 100 emojis and an accented file name intact', async () => {
      const title = '\u{1F600}'.repeat(100);
      const file_name = 'férias em São João.MP4';

      const { body } = await post({ ...VALID_BODY, title, file_name }).expect(
        201,
      );

      const saved = await findVideo(body.video.public_id);
      expect(saved).toMatchObject({ title, original_filename: file_name });
    });

    it.each([
      ['a title of 101 characters', { title: 'a'.repeat(101) }],
      ['a title that is not text', { title: { $ne: null } }],
      ['a size in text', { size_bytes: '1024' }],
      ['a fractional size', { size_bytes: 10.5 }],
      ['a negative size', { size_bytes: -1 }],
    ])('should return 400 for %s', async (_name, change) => {
      const { body } = await post({ ...VALID_BODY, ...change }).expect(400);

      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it.each(['__proto__', 'constructor', 'video/mp4; codecs=avc1'])(
      'should return 415 for the content type %s',
      async (content_type) => {
        const { body } = await post({ ...VALID_BODY, content_type }).expect(
          415,
        );

        expect(body.error).toBe('UNSUPPORTED_VIDEO_FORMAT');
      },
    );

    it('should return 400 for a malformed body', async () => {
      await http()
        .post('/videos')
        .set('Authorization', owner.authorization)
        .set('Content-Type', 'application/json')
        .send('{"title":')
        .expect(400);
    });

    it.each(["' OR 1=1 --", '../../etc/passwd', 'a'.repeat(5_000)])(
      'should treat the id %.20s as an unknown video',
      async (id) => {
        const { body } = await http()
          .get(`/videos/${encodeURIComponent(id)}`)
          .expect(404);

        expect(body.error).toBe('VIDEO_NOT_FOUND');
      },
    );

    it.each([
      ['a null character in the title', { title: 'a\u0000b' }],
      ['a null character in the file name', { file_name: 'a\u0000b.mp4' }],
      [
        'a title that only fits the limit of the DTO',
        { title: HEART.repeat(100) },
      ],
      [
        'a file name that only fits the limit of the DTO',
        { file_name: `${HEART.repeat(200)}.mp4` },
      ],
    ])('should return 400 for %s', async (_name, change) => {
      const { body } = await post({ ...VALID_BODY, ...change }).expect(400);

      expect(body.error).toBe('VALIDATION_ERROR');
    });

    it.each(['', '/stream', '/download'])(
      'should return 404 for an id with a null character on GET /videos/:publicId%s',
      async (route) => {
        const { body } = await http().get(`/videos/a%00b${route}`).expect(404);

        expect(body.error).toBe('VIDEO_NOT_FOUND');
      },
    );
  });

  describe('authentication', () => {
    const payload = () => ({
      sub: owner.channel.user_id,
      email: 'owner@example.com',
    });
    const jwt = () => app.get(JwtService, { strict: false });
    const secrets = () =>
      app.get<ConfigType<typeof authConfig>>(authConfig.KEY, { strict: false });
    const encode = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString('base64url');

    it.each([
      ['expired', () => jwt().sign(payload(), { expiresIn: '-1s' })],
      [
        'signed with another secret',
        () => jwt().sign(payload(), { secret: 'guess' }),
      ],
      [
        'meant to renew the session',
        () => jwt().sign(payload(), { secret: secrets().jwtRefreshSecret }),
      ],
      [
        'unsigned',
        () => `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload())}.`,
      ],
    ])('should refuse a token that is %s', async (_name, createToken) => {
      const { public_id } = await createVideo(dataSource, owner.channel);
      const authorization = `Bearer ${createToken()}`;

      await post(VALID_BODY, authorization).expect(401);
      await http()
        .get(`/videos/${public_id}`)
        .set('Authorization', authorization)
        .expect(401);
    });

    it('should return 404 to a user without a channel', async () => {
      const user = await dataSource
        .getRepository(User)
        .save({ email: 'no-channel@example.com', password: 'hashed' });
      const token = jwt().sign({ sub: user.id, email: user.email });

      const { body } = await post(VALID_BODY, `Bearer ${token}`).expect(404);

      expect(body.error).toBe('CHANNEL_NOT_FOUND');
    });
  });

  describe('integrity of the file', () => {
    it('should keep the last version of a part sent twice', async () => {
      const wrong = Buffer.alloc(FILE.length, 'x');
      const { video, upload } = await startUpload(app, owner, FILE);
      await sendParts(wrong, upload);
      await sendParts(FILE, upload);

      await complete(video.public_id).expect(202);

      expect((await readFile(video.public_id)).equals(FILE)).toBe(true);
    });

    it('should refuse to change the file after the completion', async () => {
      const { video, upload } = await startUpload(app, owner, FILE);
      await sendParts(FILE, upload);
      await complete(video.public_id).expect(202);

      // The URL has not expired yet, but its upload no longer exists.
      const late = await fetch(upload.pending_parts[0].url, {
        method: 'PUT',
        body: new Uint8Array(Buffer.alloc(FILE.length, 'x')),
      });

      expect(late.status).toBe(404);
      expect((await readFile(video.public_id)).equals(FILE)).toBe(true);
    });

    it('should join parts sent at the same time and out of order', async () => {
      const file = randomBytes(2 * UPLOAD_PART_SIZE_BYTES + 1);
      const { video, upload } = await startUpload(app, owner, file);
      expect(upload.total_parts).toBe(3);

      await Promise.all(
        [...upload.pending_parts]
          .reverse()
          .map((part) => sendParts(file, upload, [part])),
      );
      await complete(video.public_id).expect(202);

      expect((await readFile(video.public_id)).equals(file)).toBe(true);
    }, 30_000);

    it('should accept 10 simultaneous completions and publish one job', async () => {
      const { video, upload } = await startUpload(app, owner, FILE);
      await sendParts(FILE, upload);

      const responses = await Promise.all(
        Array.from({ length: 10 }, () => complete(video.public_id)),
      );

      expect(responses.map(({ status }) => status)).toEqual(
        Array(10).fill(202),
      );
      await expect(queue.getJobCountByTypes('waiting')).resolves.toBe(1);
      expect((await readFile(video.public_id)).equals(FILE)).toBe(true);
    });
  });

  describe('storage failures', () => {
    const failure = new Error('connect ECONNREFUSED minio:9000');

    it('should not leave a draft behind when the upload cannot start', async () => {
      jest
        .spyOn(storage, 'createMultipartUpload')
        .mockRejectedValueOnce(failure);

      const { body } = await post(VALID_BODY).expect(500);

      expect(JSON.stringify(body)).not.toContain('minio');
      await expect(videos.count()).resolves.toBe(0);
    });

    it.each(['listParts', 'completeMultipartUpload', 'getObjectSize'] as const)(
      'should keep the draft when %s fails, and complete when repeated',
      async (method) => {
        const { video, upload } = await startUpload(app, owner, FILE);
        await sendParts(FILE, upload);
        jest.spyOn(storage, method).mockRejectedValueOnce(failure);

        await complete(video.public_id).expect(500);

        const { status } = await findVideo(video.public_id);
        expect(status).toBe(VideoStatus.DRAFT);
        await expect(queue.getJobCountByTypes('waiting')).resolves.toBe(0);
        await complete(video.public_id).expect(202);
        expect((await readFile(video.public_id)).equals(FILE)).toBe(true);
      },
    );
  });

  it('should limit public queries by address', async () => {
    const { public_id } = await createVideo(dataSource, owner.channel, {
      status: VideoStatus.READY,
      published_at: new Date(),
    });

    for (let i = 0; i < 600; i++)
      await http().get(`/videos/${public_id}`).expect(200);

    await http().get(`/videos/${public_id}`).expect(429);
  }, 30_000);
});
