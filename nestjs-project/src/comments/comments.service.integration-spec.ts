import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import type { Channel } from '../channels/entities/channel.entity';
import { ReactionType } from '../reactions/reactions.constants';
import { cleanAllTables } from '../test/create-test-data-source';
import {
  createSocialDataSource,
  createVideosService,
} from '../test/social-data-source';
import { createChannel, createVideo } from '../test/video-fixtures';
import type { Video } from '../videos/entities/video.entity';
import { VideoStatus } from '../videos/videos.constants';
import { CommentReactionsService } from './comment-reactions.service';
import {
  CommentAccessDeniedException,
  CommentNotFoundException,
  ReplyToReplyException,
} from './comments.exceptions';
import { CommentsService } from './comments.service';
import { CommentReaction } from './entities/comment-reaction.entity';
import { Comment } from './entities/comment.entity';

describe('CommentsService (integration)', () => {
  let dataSource: DataSource;
  let service: CommentsService;
  let reactions: CommentReactionsService;
  let owner: Channel;
  let viewer: Channel;
  let video: Video;

  beforeAll(async () => {
    dataSource = createSocialDataSource();
    await dataSource.initialize();
    service = new CommentsService(
      dataSource.getRepository(Comment),
      dataSource.getRepository(CommentReaction),
      createVideosService(dataSource),
      new ChannelsService(dataSource),
    );
    reactions = new CommentReactionsService(
      dataSource.getRepository(CommentReaction),
      service,
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    owner = await createChannel(dataSource);
    viewer = await createChannel(dataSource);
    video = await createVideo(dataSource, owner, {
      status: VideoStatus.READY,
      published_at: new Date(),
    });
  });

  const comment = (who: Channel, body: string, parent_id?: string) =>
    service.create(who.user_id, video.public_id, { body, parent_id });
  const listFor = (who?: Channel) =>
    service.listOfVideo(video.public_id, {}, who?.user_id);

  it('should list comments newest first, with author and counts', async () => {
    const first = await comment(viewer, 'first');
    await comment(owner, 'second');
    await comment(owner, 'a reply', first.id);
    await reactions.react(owner.user_id, first.id, ReactionType.LIKE);
    await reactions.react(viewer.user_id, first.id, ReactionType.DISLIKE);

    const list = await listFor(viewer);

    expect(list.items.map((item) => item.body)).toEqual(['second', 'first']);
    expect(list).toMatchObject({ total: 2, comment_count: 3 });
    expect(list.items[1]).toMatchObject({
      author: { nickname: viewer.nickname, name: viewer.name },
      own: true,
      reply_count: 1,
      likes: 1,
      dislikes: 1,
      my_reaction: ReactionType.DISLIKE,
    });
    await expect(listFor()).resolves.toMatchObject({
      items: [{ own: false }, { own: false, my_reaction: null }],
    });
  });

  it('should list replies in the order they were written', async () => {
    const parent = await comment(viewer, 'question');
    await comment(owner, 'one', parent.id);
    await comment(viewer, 'two', parent.id);

    const replies = await service.listReplies(parent.id, {});

    expect(replies.items.map((item) => item.body)).toEqual(['one', 'two']);
    expect(replies.total).toBe(2);
  });

  it('should take one level of replies, on the same video', async () => {
    const parent = await comment(viewer, 'question');
    const reply = await comment(owner, 'answer', parent.id);
    const other = await createVideo(dataSource, owner, {
      status: VideoStatus.READY,
      published_at: new Date(),
    });

    await expect(comment(viewer, 'deeper', reply.id)).rejects.toThrow(
      ReplyToReplyException,
    );
    await expect(
      service.create(viewer.user_id, other.public_id, {
        body: 'wrong video',
        parent_id: parent.id,
      }),
    ).rejects.toThrow(CommentNotFoundException);
    await expect(comment(viewer, 'nowhere', randomUUID())).rejects.toThrow(
      CommentNotFoundException,
    );
  });

  it('should let only the author delete, with the replies', async () => {
    const parent = await comment(viewer, 'question');
    await comment(owner, 'answer', parent.id);
    await reactions.react(owner.user_id, parent.id, ReactionType.LIKE);

    await expect(service.remove(owner.user_id, parent.id)).rejects.toThrow(
      CommentAccessDeniedException,
    );
    await service.remove(viewer.user_id, parent.id);

    await expect(listFor()).resolves.toMatchObject({ comment_count: 0 });
  });

  describe('when the comment is deleted at the same moment', () => {
    const drop = (id: string) =>
      dataSource.query('DELETE FROM "comments" WHERE "id" = $1', [id]);

    afterEach(() => jest.restoreAllMocks());

    it('should answer a reply that the comment was not found', async () => {
      const parent = await comment(viewer, 'question');
      const repository = dataSource.getRepository(Comment);
      const findOneBy = repository.findOneBy.bind(repository);
      jest.spyOn(repository, 'findOneBy').mockImplementation(async (where) => {
        const found = await findOneBy(where);
        await drop(parent.id);
        return found;
      });

      await expect(comment(owner, 'answer', parent.id)).rejects.toThrow(
        CommentNotFoundException,
      );
    });

    it('should answer a reaction that the comment was not found', async () => {
      const { id } = await comment(viewer, 'question');
      const getOpen = service.getOpen.bind(service);
      jest.spyOn(service, 'getOpen').mockImplementation(async (commentId) => {
        const found = await getOpen(commentId);
        await drop(id);
        return found;
      });

      await expect(
        reactions.react(owner.user_id, id, ReactionType.LIKE),
      ).rejects.toThrow(CommentNotFoundException);
    });

    it('should still answer the author of a comment that was saved', async () => {
      const repository = dataSource.getRepository(Comment);
      const save = repository.save.bind(repository) as (
        entity: Comment,
      ) => Promise<Comment>;
      jest
        .spyOn(repository, 'save')
        .mockImplementation(async (entity: Comment) => {
          const saved = await save(entity);
          await drop(saved.id);
          return saved;
        });

      const created = await comment(viewer, 'short lived');

      expect(created).toMatchObject({ body: 'short lived', parent_id: null });
      expect(created.created_at).toBeInstanceOf(Date);
    });
  });

  it('should put the comments of a draft out of reach', async () => {
    const { id } = await comment(viewer, 'before');

    await dataSource.query(
      'UPDATE "videos" SET "published_at" = NULL WHERE "id" = $1',
      [video.id],
    );

    await expect(service.listReplies(id, {})).rejects.toThrow(
      CommentNotFoundException,
    );
    await expect(
      reactions.react(owner.user_id, id, ReactionType.LIKE),
    ).rejects.toThrow(CommentNotFoundException);
  });
});
