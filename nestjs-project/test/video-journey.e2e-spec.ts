import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  ThrottlerStorage,
  type ThrottlerStorageService,
} from '@nestjs/throttler';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { cleanAllTables } from '../src/test/create-test-data-source';
import {
  clearMailpitMessages,
  getMailpitMessage,
  getMailpitMessages,
} from '../src/test/mailpit';
import { createMp4, createWebm } from '../src/test/media-fixtures';
import { createRecordingLogger } from '../src/test/recording-logger';
import { SILENT_LOGGER } from '../src/test/silent-logger';
import { resetTestBucket } from '../src/test/storage';
import { Video } from '../src/videos/entities/video.entity';
import { VIDEO_PROCESSING_QUEUE } from '../src/videos/lifecycle/video-queue.constants';
import { WorkerModule } from '../src/worker.module';
import {
  createApi,
  createOwner,
  sendParts,
  startUpload,
  waitUntilProcessed,
} from './helpers/videos-e2e';
import { VideoStatus } from '../src/videos/videos.constants';

const EMAIL = 'journey@example.com';
const PASSWORD = 'password123';

/** What real people do, from sign-up to playback, with no step mocked. */
describe('Video journey (e2e)', () => {
  let api: INestApplication<App>;
  let worker: INestApplicationContext;
  let dataSource: DataSource;
  let queue: Queue;

  beforeAll(async () => {
    await resetTestBucket();
    api = await createApi();
    dataSource = api.get(DataSource);
    queue = api.get<Queue>(getQueueToken(VIDEO_PROCESSING_QUEUE), {
      strict: false,
    });
    await queue.waitUntilReady();
    await queue.obliterate({ force: true });
    worker = await NestFactory.createApplicationContext(WorkerModule, {
      logger: false,
    });
  }, 30_000);

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    await clearMailpitMessages();
    api
      .get<ThrottlerStorageService>(ThrottlerStorage, { strict: false })
      .storage.clear();
  });

  afterAll(async () => {
    await worker.close();
    await queue.obliterate({ force: true });
    await api.close();
  });

  const http = () => request(api.getHttpServer());

  async function readConfirmationToken(): Promise<string> {
    const [message] = await getMailpitMessages();
    const { HTML } = await getMailpitMessage(message.ID);
    // Handlebars escapes the `=` of the link.
    return /token(?:=|&#x3D;)([0-9a-f]+)/.exec(HTML as string)![1];
  }

  it('should take a new user from sign-up to a video that anyone can watch', async () => {
    const credentials = { email: EMAIL, password: PASSWORD };
    await http().post('/auth/register').send(credentials).expect(201);
    await http().post('/auth/login').send(credentials).expect(403);
    await http()
      .get('/auth/confirm-email')
      .query({ token: await readConfirmationToken() })
      .expect(204);
    const login = await http()
      .post('/auth/login')
      .send(credentials)
      .expect(200);
    // The session is renewed in the middle, as in a long upload.
    const file = createMp4(1);
    const { video, upload } = await startUpload(
      api,
      { authorization: `Bearer ${login.body.access_token}` },
      file,
    );
    await sendParts(file, upload);
    const renewed = await http()
      .post('/auth/refresh')
      .send({ refresh_token: login.body.refresh_token })
      .expect(200);
    const owner = { authorization: `Bearer ${renewed.body.access_token}` };
    await http()
      .post(`/videos/${video.public_id}/upload/completion`)
      .set('Authorization', owner.authorization)
      .expect(202);
    const processed = await waitUntilProcessed(api, owner, video.public_id);
    await http().get(`/videos/${video.public_id}`).expect(403);
    await http()
      .post(`/videos/${video.public_id}/publication`)
      .set('Authorization', owner.authorization)
      .expect(200);
    await http()
      .post('/auth/logout')
      .set('Authorization', owner.authorization)
      .expect(204);

    expect(processed.status).toBe('ready');
    const anonymous = await http()
      .get(`/videos/${video.public_id}`)
      .expect(200);
    expect(anonymous.body).toMatchObject({
      title: 'My video',
      status: 'ready',
    });
    const { headers } = await http()
      .get(`/videos/${video.public_id}/stream`)
      .expect(302);
    const played = await fetch(headers.location);
    expect(Buffer.from(await played.arrayBuffer()).equals(file)).toBe(true);
  }, 30_000);

  it('should keep simultaneous uploads of different users apart', async () => {
    const files = [
      { file: createMp4(1), name: 'same name.mp4', type: 'video/mp4' },
      { file: createMp4(3), name: 'same name.mp4', type: 'video/mp4' },
      { file: createWebm(2), name: 'same name.webm', type: 'video/webm' },
      { file: Buffer.from('not a video'), name: 'bad.mp4', type: 'video/mp4' },
    ];

    const results = await Promise.all(
      files.map(async ({ file, name, type }) => {
        const owner = await createOwner(api);
        const { video, upload } = await startUpload(api, owner, file, {
          name,
          type,
        });
        await sendParts(file, upload);
        await http()
          .post(`/videos/${video.public_id}/upload/completion`)
          .set('Authorization', owner.authorization)
          .expect(202);
        const processed = await waitUntilProcessed(api, owner, video.public_id);
        if (processed.status === VideoStatus.READY)
          await http()
            .post(`/videos/${video.public_id}/publication`)
            .set('Authorization', owner.authorization)
            .expect(200);
        return processed;
      }),
    );

    expect(results.map((video) => video.status)).toEqual([
      'ready',
      'ready',
      'ready',
      'error',
    ]);
    const durations = results.map((video) => video.duration_seconds);
    expect(durations[0]).toBeCloseTo(1, 0);
    expect(durations[1]).toBeCloseTo(3, 0);
    expect(durations[2]).toBeCloseTo(2, 0);
    for (const [index, { file }] of files.slice(0, 3).entries()) {
      const { headers } = await http()
        .get(`/videos/${results[index].public_id}/download`)
        .expect(302);
      const downloaded = await (await fetch(headers.location)).arrayBuffer();
      expect(Buffer.from(downloaded).equals(file)).toBe(true);
    }
  }, 30_000);

  it('should never write signed URLs, upload ids or tokens to the logs', async () => {
    const { logger, output } = createRecordingLogger();
    // Nest has one logger per process, so this records the API and the worker.
    api.useLogger(logger);
    try {
      const owner = await createOwner(api);
      const uploadIds: string[] = [];
      for (const file of [createMp4(1), Buffer.from('not a video')]) {
        const { video, upload } = await startUpload(api, owner, file);
        await sendParts(file, upload);
        const saved = await dataSource.getRepository(Video).findOneOrFail({
          where: { public_id: video.public_id },
          select: { id: true, upload_id: true },
        });
        uploadIds.push(saved.upload_id);
        await http()
          .post(`/videos/${video.public_id}/upload/completion`)
          .set('Authorization', owner.authorization)
          .expect(202);
        await waitUntilProcessed(api, owner, video.public_id);
      }

      const logs = output();
      // Proves that both processes were recorded before looking for leaks.
      expect(logs).toContain('upload_completed');
      expect(logs).toContain('job_failed');
      expect(logs).not.toContain('X-Amz-');
      expect(logs).not.toContain(owner.authorization);
      for (const uploadId of uploadIds) expect(logs).not.toContain(uploadId);
      const [failed] = await queue.getFailed();
      expect(failed.failedReason).toContain('[url]');
      expect(failed.failedReason).not.toContain('X-Amz-');
    } finally {
      api.useLogger(SILENT_LOGGER);
    }
  }, 30_000);
});
