import type { DataSource } from 'typeorm';
import { UnknownChannelException } from '../channels/channels.exceptions';
import { ChannelsService } from '../channels/channels.service';
import type { Channel } from '../channels/entities/channel.entity';
import { cleanAllTables } from '../test/create-test-data-source';
import {
  createSocialDataSource,
  createVideosService,
} from '../test/social-data-source';
import { createChannel, createVideo } from '../test/video-fixtures';
import type { Video } from '../videos/entities/video.entity';
import { VideoStatus, VideoVisibility } from '../videos/videos.constants';
import { Subscription } from './entities/subscription.entity';
import { OwnChannelSubscriptionException } from './subscriptions.exceptions';
import { SubscriptionsService } from './subscriptions.service';

describe('SubscriptionsService (integration)', () => {
  let dataSource: DataSource;
  let service: SubscriptionsService;
  let author: Channel;
  let fan: Channel;

  beforeAll(async () => {
    dataSource = createSocialDataSource();
    await dataSource.initialize();
    service = new SubscriptionsService(
      dataSource.getRepository(Subscription),
      new ChannelsService(dataSource),
      createVideosService(dataSource),
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    author = await createChannel(dataSource);
    fan = await createChannel(dataSource);
  });

  const published = (channel: Channel, overrides: Partial<Video> = {}) =>
    createVideo(dataSource, channel, {
      status: VideoStatus.READY,
      published_at: new Date(),
      ...overrides,
    });

  it('should follow the channel of someone else, once', async () => {
    await service.subscribe(fan.user_id, author.nickname);
    const status = await service.subscribe(fan.user_id, author.nickname);

    expect(status).toEqual({ subscribers: 1, subscribed: true, own: false });
    await expect(service.getStatus(author.nickname)).resolves.toEqual({
      subscribers: 1,
      subscribed: false,
      own: false,
    });
  });

  it('should refuse the own channel and record nothing', async () => {
    await expect(
      service.subscribe(author.user_id, author.nickname),
    ).rejects.toThrow(OwnChannelSubscriptionException);

    await expect(
      service.getStatus(author.nickname, author.user_id),
    ).resolves.toEqual({ subscribers: 0, subscribed: false, own: true });
  });

  it('should stop following', async () => {
    await service.subscribe(fan.user_id, author.nickname);

    await expect(
      service.unsubscribe(fan.user_id, author.nickname),
    ).resolves.toEqual({ subscribers: 0, subscribed: false, own: false });
  });

  it('should refuse a channel that does not exist', async () => {
    await expect(service.subscribe(fan.user_id, 'nobody')).rejects.toThrow(
      UnknownChannelException,
    );
  });

  it('should list the followed channels of the person only', async () => {
    const other = await createChannel(dataSource);
    await service.subscribe(fan.user_id, author.nickname);
    await service.subscribe(fan.user_id, other.nickname);
    await service.subscribe(other.user_id, fan.nickname);

    const list = await service.listChannels(fan.user_id, {});

    expect(list.items.map((channel) => channel.nickname)).toEqual([
      other.nickname,
      author.nickname,
    ]);
    expect(list.total).toBe(2);
  });

  it('should list the public videos of the followed channels', async () => {
    const stranger = await createChannel(dataSource);
    const old = await published(author, {
      published_at: new Date('2025-01-01'),
    });
    const recent = await published(author);
    await published(author, { visibility: VideoVisibility.UNLISTED });
    await createVideo(dataSource, author, { status: VideoStatus.READY });
    await published(stranger);
    await service.subscribe(fan.user_id, author.nickname);

    const list = await service.listVideos(fan.user_id, {});

    expect(list.items.map((video) => video.public_id)).toEqual([
      recent.public_id,
      old.public_id,
    ]);
    expect(list.total).toBe(2);
  });
});
