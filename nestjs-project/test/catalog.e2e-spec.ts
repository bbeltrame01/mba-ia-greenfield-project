import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { resetTestBucket } from '../src/test/storage';
import { createVideo } from '../src/test/video-fixtures';
import type { Video } from '../src/videos/entities/video.entity';
import type { VideoListResponseDto } from '../src/videos/dto/video-list.dto';
import type { VideoResponseDto } from '../src/videos/dto/video-response.dto';
import {
  VideoCategory,
  VideoStatus,
  VideoVisibility,
} from '../src/videos/videos.constants';
import { createApi, createOwner, type Owner } from './helpers/videos-e2e';

describe('Publication, listings and channels (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let owner: Owner;
  let stranger: Owner;

  beforeAll(async () => {
    await resetTestBucket();
    app = await createApi();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    owner = await createOwner(app);
    stranger = await createOwner(app);
  });

  const http = () => request(app.getHttpServer());
  const as = (who: Owner) => ({ Authorization: who.authorization });

  const ready = (overrides: Partial<Video> = {}) =>
    createVideo(dataSource, owner.channel, {
      status: VideoStatus.READY,
      ...overrides,
    });
  const published = (overrides: Partial<Video> = {}) =>
    ready({ published_at: new Date(), ...overrides });

  const listOfChannel = async (query = '') => {
    const { body } = await http()
      .get(`/videos?channel=${owner.channel.nickname}${query}`)
      .expect(200);
    return body as VideoListResponseDto;
  };
  const ids = (list: VideoListResponseDto) =>
    list.items.map((video) => video.public_id);

  describe('GET /videos', () => {
    it('should list only published public videos', async () => {
      const shown = await published();
      await published({ visibility: VideoVisibility.UNLISTED });
      await ready();
      await createVideo(dataSource, owner.channel);

      const list = await listOfChannel();

      expect(ids(list)).toEqual([shown.public_id]);
      expect(list.total).toBe(1);
      expect(list.items[0].channel).toEqual({
        nickname: owner.channel.nickname,
        name: owner.channel.name,
      });
    });

    it('should filter by category and by text, taking % literally', async () => {
      const music = await published({
        title: '100% acoustic',
        category: VideoCategory.MUSIC,
      });
      await published({ title: '1000 games', category: VideoCategory.GAMING });

      expect(ids(await listOfChannel('&category=music'))).toEqual([
        music.public_id,
      ]);
      expect(ids(await listOfChannel('&q=100%25'))).toEqual([music.public_id]);
    });

    it('should sort and paginate', async () => {
      const old = await published({
        published_at: new Date('2025-01-01'),
        views: 10,
      });
      const recent = await published({ published_at: new Date('2026-01-01') });

      expect(ids(await listOfChannel())).toEqual([
        recent.public_id,
        old.public_id,
      ]);
      expect(ids(await listOfChannel('&sort=popular'))).toEqual([
        old.public_id,
        recent.public_id,
      ]);
      const second = await listOfChannel('&page=2&limit=1');
      expect(ids(second)).toEqual([old.public_id]);
      expect(second.total).toBe(2);
    });

    it('should refuse an invalid query', async () => {
      await http().get('/videos?limit=1000').expect(400);
      await http().get('/videos?category=other').expect(400);
    });
  });

  describe('GET /videos/mine', () => {
    it('should list every video of the person, and only theirs', async () => {
      await createVideo(dataSource, owner.channel);
      await published();

      const own = await http().get('/videos/mine').set(as(owner)).expect(200);
      const other = await http()
        .get('/videos/mine')
        .set(as(stranger))
        .expect(200);

      expect((own.body as VideoListResponseDto).total).toBe(2);
      expect((other.body as VideoListResponseDto).total).toBe(0);
      await http().get('/videos/mine').expect(401);
    });
  });

  describe('publication', () => {
    it('should keep a ready video private until it is published', async () => {
      const { public_id } = await ready();
      const route = `/videos/${public_id}`;

      await http().get(route).expect(403);
      await http().get(`${route}/stream`).expect(403);
      await http().get(`${route}/stream`).set(as(owner)).expect(302);
      await http().post(`${route}/publication`).set(as(stranger)).expect(403);

      const first = await http()
        .post(`${route}/publication`)
        .set(as(owner))
        .expect(200);
      const again = await http()
        .post(`${route}/publication`)
        .set(as(owner))
        .expect(200);

      expect((again.body as VideoResponseDto).published_at).toBe(
        (first.body as VideoResponseDto).published_at,
      );
      await http().get(route).expect(200);
      await http().get(`${route}/download`).expect(302);

      await http().delete(`${route}/publication`).set(as(owner)).expect(200);
      await http().get(route).expect(403);
    });

    it('should refuse to publish a video that is not ready', async () => {
      const { public_id } = await createVideo(dataSource, owner.channel);

      await http()
        .post(`/videos/${public_id}/publication`)
        .set(as(owner))
        .expect(409);
    });
  });

  describe('PATCH /videos/:publicId', () => {
    it('should change only the fields sent', async () => {
      const { public_id } = await ready({ description: 'kept' });

      const { body } = await http()
        .patch(`/videos/${public_id}`)
        .set(as(owner))
        .send({ title: '  New title  ', category: 'news' })
        .expect(200);

      expect(body).toMatchObject({
        title: 'New title',
        category: 'news',
        description: 'kept',
      });
    });

    it.each([{ title: '' }, { title: null }, { visibility: 'secret' }])(
      'should refuse %j',
      async (changes) => {
        const { public_id } = await ready();

        await http()
          .patch(`/videos/${public_id}`)
          .set(as(owner))
          .send(changes)
          .expect(400);
      },
    );

    it('should not let another channel edit', async () => {
      const { public_id } = await published();

      await http()
        .patch(`/videos/${public_id}`)
        .set(as(stranger))
        .send({ title: 'Mine now' })
        .expect(403);
    });
  });

  describe('custom thumbnail', () => {
    const image = Buffer.from('not really a png, storage does not care');
    const file = { content_type: 'image/png', size_bytes: image.length };

    it('should be sent straight to storage and then used', async () => {
      const { public_id } = await ready();
      const route = `/videos/${public_id}/thumbnail`;
      await http()
        .post(`${route}/completion`)
        .set(as(owner))
        .send(file)
        .expect(409);

      const { body } = await http()
        .post(route)
        .set(as(owner))
        .send(file)
        .expect(201);
      const { url } = body as { url: string };
      const refused = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'text/html' },
        body: image,
      });
      const sent = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/png' },
        body: image,
      });
      const completed = await http()
        .post(`${route}/completion`)
        .set(as(owner))
        .send(file)
        .expect(200);

      expect(refused.status).toBe(403);
      expect(sent.status).toBe(200);
      expect((completed.body as VideoResponseDto).thumbnail_url).toContain(
        'custom-thumbnail.png',
      );
    });

    it('should refuse other formats', async () => {
      const { public_id } = await ready();

      await http()
        .post(`/videos/${public_id}/thumbnail`)
        .set(as(owner))
        .send({ content_type: 'text/html', size_bytes: 10 })
        .expect(400);
    });
  });

  describe('POST /videos/:publicId/views', () => {
    it('should count views of published videos only', async () => {
      const shown = await published();
      const draft = await ready();

      await http().post(`/videos/${shown.public_id}/views`).expect(204);
      await http().post(`/videos/${shown.public_id}/views`).expect(204);
      await http().post(`/videos/${draft.public_id}/views`).expect(204);

      const list = await http().get('/videos/mine').set(as(owner)).expect(200);
      const views = Object.fromEntries(
        (list.body as VideoListResponseDto).items.map((video) => [
          video.public_id,
          video.views,
        ]),
      );
      expect(views).toEqual({ [shown.public_id]: 2, [draft.public_id]: 0 });
    });
  });

  describe('channels', () => {
    it('should show a channel to anyone, without the id of the user', async () => {
      const { body } = await http()
        .get(`/channels/${owner.channel.nickname}`)
        .expect(200);

      expect(body).toMatchObject({ name: owner.channel.name });
      expect(body).not.toHaveProperty('user_id');
      await http().get('/channels/nobody_here').expect(404);
    });

    it('should let the person read and edit their channel', async () => {
      const nickname = `new_${owner.channel.nickname.slice(-8)}`;

      const { body } = await http()
        .patch('/channels/me')
        .set(as(owner))
        .send({ name: 'New name', nickname, description: 'About' })
        .expect(200);

      expect(body).toMatchObject({
        name: 'New name',
        nickname,
        description: 'About',
      });
      const own = await http().get('/channels/me').set(as(owner)).expect(200);
      expect(own.body).toMatchObject({ nickname });
      await http().get('/channels/me').expect(401);
    });

    it('should refuse a nickname in use or with other characters', async () => {
      const taken = `taken_${stranger.channel.nickname.slice(-8)}`;
      await http()
        .patch('/channels/me')
        .set(as(stranger))
        .send({ nickname: taken })
        .expect(200);

      const { body } = await http()
        .patch('/channels/me')
        .set(as(owner))
        .send({ nickname: taken })
        .expect(409);

      expect(body.error).toBe('NICKNAME_TAKEN');
      await http()
        .patch('/channels/me')
        .set(as(owner))
        .send({ nickname: 'With Space' })
        .expect(400);
    });
  });
});
