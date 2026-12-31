import type { DataSource } from 'typeorm';
import type { Channel } from '../channels/entities/channel.entity';
import { cleanAllTables } from '../test/create-test-data-source';
import {
  createSocialDataSource,
  createVideosService,
} from '../test/social-data-source';
import { createChannel, createVideo } from '../test/video-fixtures';
import type { Video } from '../videos/entities/video.entity';
import { VideoStatus, VideoVisibility } from '../videos/videos.constants';
import {
  VideoAccessDeniedException,
  VideoNotPublishedException,
} from '../videos/videos.exceptions';
import { VideoReaction } from './entities/video-reaction.entity';
import { ReactionType } from './reactions.constants';
import { VideoReactionsService } from './video-reactions.service';

const { LIKE, DISLIKE } = ReactionType;

describe('VideoReactionsService (integration)', () => {
  let dataSource: DataSource;
  let service: VideoReactionsService;
  let owner: Channel;
  let viewer: Channel;

  beforeAll(async () => {
    dataSource = createSocialDataSource();
    await dataSource.initialize();
    service = new VideoReactionsService(
      dataSource.getRepository(VideoReaction),
      createVideosService(dataSource),
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    owner = await createChannel(dataSource);
    viewer = await createChannel(dataSource);
  });

  const published = (overrides: Partial<Video> = {}) =>
    createVideo(dataSource, owner, {
      status: VideoStatus.READY,
      published_at: new Date(),
      ...overrides,
    });

  const likedBy = async (who: Channel, limit?: number, page?: number) =>
    service.listLiked(who.user_id, { limit, page });
  const ids = (list: { items: { public_id: string }[] }) =>
    list.items.map((video) => video.public_id);

  it('should keep one reaction per person and video', async () => {
    const { public_id } = await published();

    await service.react(viewer.user_id, public_id, LIKE);
    await service.react(viewer.user_id, public_id, LIKE);
    await service.react(owner.user_id, public_id, LIKE);
    const summary = await service.react(viewer.user_id, public_id, DISLIKE);

    expect(summary).toEqual({ likes: 1, dislikes: 1, my_reaction: DISLIKE });
    await expect(service.getSummary(public_id)).resolves.toEqual({
      likes: 1,
      dislikes: 1,
      my_reaction: null,
    });
  });

  it('should take a reaction back', async () => {
    const { public_id } = await published();
    await service.react(viewer.user_id, public_id, LIKE);

    await expect(service.remove(viewer.user_id, public_id)).resolves.toEqual({
      likes: 0,
      dislikes: 0,
      my_reaction: null,
    });
  });

  it('should refuse a video that is not published', async () => {
    const { public_id } = await createVideo(dataSource, owner, {
      status: VideoStatus.READY,
    });

    await expect(
      service.react(viewer.user_id, public_id, LIKE),
    ).rejects.toThrow(VideoAccessDeniedException);
    await expect(service.react(owner.user_id, public_id, LIKE)).rejects.toThrow(
      VideoNotPublishedException,
    );
  });

  describe('listLiked', () => {
    it('should hold only the videos the person likes now', async () => {
      const liked = await published();
      const unlisted = await published({
        visibility: VideoVisibility.UNLISTED,
      });
      const disliked = await published();
      const takenBack = await published();
      const likedByAnother = await published();
      await published();

      await service.react(viewer.user_id, liked.public_id, LIKE);
      await service.react(viewer.user_id, unlisted.public_id, LIKE);
      await service.react(viewer.user_id, disliked.public_id, DISLIKE);
      await service.react(viewer.user_id, takenBack.public_id, LIKE);
      await service.remove(viewer.user_id, takenBack.public_id);
      await service.react(owner.user_id, likedByAnother.public_id, LIKE);

      const list = await likedBy(viewer);

      expect(ids(list)).toEqual([unlisted.public_id, liked.public_id]);
      expect(list.total).toBe(2);
    });

    it('should hide a video that went back to draft', async () => {
      const video = await published();
      await service.react(viewer.user_id, video.public_id, LIKE);

      await dataSource.query(
        'UPDATE "videos" SET "published_at" = NULL WHERE "id" = $1',
        [video.id],
      );

      await expect(likedBy(viewer)).resolves.toMatchObject({
        items: [],
        total: 0,
      });
    });

    it('should order by the latest like, which liking again keeps', async () => {
      const first = await published();
      const second = await published();
      await service.react(viewer.user_id, first.public_id, LIKE);
      await service.react(viewer.user_id, second.public_id, LIKE);

      await service.react(viewer.user_id, first.public_id, LIKE);

      expect(ids(await likedBy(viewer))).toEqual([
        second.public_id,
        first.public_id,
      ]);
    });

    it('should paginate with the total of the whole list', async () => {
      for (let index = 0; index < 3; index++) {
        const { public_id } = await published();
        await service.react(viewer.user_id, public_id, LIKE);
      }

      const first = await likedBy(viewer, 2, 1);
      const last = await likedBy(viewer, 2, 2);
      const beyond = await likedBy(viewer, 2, 5);

      expect([first.items.length, first.total]).toEqual([2, 3]);
      expect([last.items.length, last.total]).toEqual([1, 3]);
      expect([beyond.items.length, beyond.total]).toEqual([0, 3]);
    });
  });
});
