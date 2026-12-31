import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import type {
  CommentListResponseDto,
  CommentResponseDto,
  VideoCommentListResponseDto,
} from '../src/comments/dto/comment.dto';
import type { ReactionSummaryDto } from '../src/reactions/dto/reaction.dto';
import type {
  SubscriptionListResponseDto,
  SubscriptionStatusDto,
} from '../src/subscriptions/dto/subscription.dto';
import { createVideo } from '../src/test/video-fixtures';
import type { VideoListResponseDto } from '../src/videos/dto/video-list.dto';
import { VideoStatus } from '../src/videos/videos.constants';
import { createApi, createOwner, type Owner } from './helpers/videos-e2e';

describe('Likes, comments and subscriptions (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let owner: Owner;
  let viewer: Owner;
  let publicId: string;

  beforeAll(async () => {
    app = await createApi();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    owner = await createOwner(app);
    viewer = await createOwner(app);
    const video = await createVideo(dataSource, owner.channel, {
      status: VideoStatus.READY,
      published_at: new Date(),
    });
    publicId = video.public_id;
  });

  const http = () => request(app.getHttpServer());
  const as = (who: Owner) => ({ Authorization: who.authorization });

  describe('video reactions', () => {
    const route = () => `/videos/${publicId}/reaction`;

    it('should like, dislike and take back', async () => {
      const liked = await http()
        .put(route())
        .set(as(viewer))
        .send({ type: 'like' })
        .expect(200);
      expect(liked.body).toEqual({
        likes: 1,
        dislikes: 0,
        my_reaction: 'like',
      });

      const anonymous = await http().get(route()).expect(200);
      expect(anonymous.body).toEqual({
        likes: 1,
        dislikes: 0,
        my_reaction: null,
      });

      const removed = await http().delete(route()).set(as(viewer)).expect(200);
      expect((removed.body as ReactionSummaryDto).likes).toBe(0);
    });

    it('should require sign-in to react and a known type', async () => {
      await http().put(route()).send({ type: 'like' }).expect(401);
      await http().delete(route()).expect(401);
      await http()
        .put(route())
        .set(as(viewer))
        .send({ type: 'love' })
        .expect(400);
    });

    it('should list in liked videos only what the person likes', async () => {
      await http()
        .put(route())
        .set(as(viewer))
        .send({ type: 'like' })
        .expect(200);

      const mine = await http().get('/liked-videos').set(as(viewer));
      const theirs = await http().get('/liked-videos').set(as(owner));

      expect(
        (mine.body as VideoListResponseDto).items.map((v) => v.public_id),
      ).toEqual([publicId]);
      expect((theirs.body as VideoListResponseDto).total).toBe(0);
      await http().get('/liked-videos').expect(401);
      await http().get('/liked-videos?limit=500').set(as(viewer)).expect(400);
    });
  });

  describe('comments', () => {
    const route = () => `/videos/${publicId}/comments`;
    const post = async (who: Owner, body: object) =>
      (await http().post(route()).set(as(who)).send(body).expect(201))
        .body as CommentResponseDto;

    it('should comment, reply, react and delete', async () => {
      const comment = await post(viewer, { body: '  Great video  ' });
      expect(comment).toMatchObject({
        body: 'Great video',
        own: true,
        author: { nickname: viewer.channel.nickname },
      });
      await post(owner, { body: 'Thanks', parent_id: comment.id });
      await http()
        .put(`/comments/${comment.id}/reaction`)
        .set(as(owner))
        .send({ type: 'like' })
        .expect(200);

      const list = (await http().get(route()).expect(200))
        .body as VideoCommentListResponseDto;
      expect(list.comment_count).toBe(2);
      expect(list.items[0]).toMatchObject({ reply_count: 1, likes: 1 });

      const replies = (
        await http().get(`/comments/${comment.id}/replies`).expect(200)
      ).body as CommentListResponseDto;
      expect(replies.items[0]).toMatchObject({ body: 'Thanks', own: false });

      await http()
        .delete(`/comments/${comment.id}/reaction`)
        .set(as(owner))
        .expect(200);
      await http().delete(`/comments/${comment.id}`).set(as(owner)).expect(403);
      await http()
        .delete(`/comments/${comment.id}`)
        .set(as(viewer))
        .expect(204);
    });

    it('should refuse anonymous and invalid writes', async () => {
      await http().post(route()).send({ body: 'Hi' }).expect(401);
      await http()
        .post(route())
        .set(as(viewer))
        .send({ body: '  ' })
        .expect(400);
      await http()
        .post(route())
        .set(as(viewer))
        .send({ body: 'a'.repeat(2001) })
        .expect(400);
      await http()
        .post(route())
        .set(as(viewer))
        .send({ body: 'Hi', parent_id: 'x' })
        .expect(400);
      await http().get('/comments/not-a-uuid/replies').expect(404);
      await http().get('/videos/unknown0000/comments').expect(404);
    });
  });

  describe('subscriptions', () => {
    const route = () => `/channels/${owner.channel.nickname}/subscription`;

    it('should subscribe to another channel and see its videos', async () => {
      const { body } = await http().put(route()).set(as(viewer)).expect(200);
      expect(body).toEqual({ subscribers: 1, subscribed: true, own: false });

      const channels = await http().get('/subscriptions').set(as(viewer));
      expect((channels.body as SubscriptionListResponseDto).items).toEqual([
        { nickname: owner.channel.nickname, name: owner.channel.name },
      ]);
      const feed = await http().get('/subscriptions/videos').set(as(viewer));
      expect(
        (feed.body as VideoListResponseDto).items.map((v) => v.public_id),
      ).toEqual([publicId]);

      const left = await http().delete(route()).set(as(viewer)).expect(200);
      expect((left.body as SubscriptionStatusDto).subscribed).toBe(false);
    });

    it('should not let anyone subscribe to their own channel', async () => {
      const { body } = await http().put(route()).set(as(owner)).expect(403);

      expect(body).toMatchObject({ error: 'CANNOT_SUBSCRIBE_OWN_CHANNEL' });
      const status = await http().get(route()).set(as(owner)).expect(200);
      expect(status.body).toEqual({
        subscribers: 0,
        subscribed: false,
        own: true,
      });
    });

    it('should require sign-in', async () => {
      await http().put(route()).expect(401);
      await http().delete(route()).expect(401);
      await http().get('/subscriptions').expect(401);
      await http().get('/subscriptions/videos').expect(401);
      await http().get(route()).expect(200);
      await http().get('/channels/nobody_here/subscription').expect(404);
    });
  });
});
