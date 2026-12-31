import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import type { Channel } from '../channels/entities/channel.entity';
import { DEFAULT_PAGE_SIZE, PageQueryDto } from '../common/dto/page-query.dto';
import type { VideoListResponseDto } from '../videos/dto/video-list.dto';
import { VideoVisibility } from '../videos/videos.constants';
import { VideosService } from '../videos/videos.service';
import type {
  SubscriptionListResponseDto,
  SubscriptionStatusDto,
} from './dto/subscription.dto';
import { Subscription } from './entities/subscription.entity';
import { OwnChannelSubscriptionException } from './subscriptions.exceptions';

@Injectable()
export class SubscriptionsService {
  constructor(
    @InjectRepository(Subscription)
    private readonly subscriptions: Repository<Subscription>,
    private readonly channels: ChannelsService,
    private readonly videos: VideosService,
  ) {}

  async getStatus(
    nickname: string,
    userId?: string,
  ): Promise<SubscriptionStatusDto> {
    const channel = await this.channels.getByNickname(nickname);
    return this.statusOf(channel, userId);
  }

  /** Only the channel of someone else can be followed. */
  async subscribe(
    userId: string,
    nickname: string,
  ): Promise<SubscriptionStatusDto> {
    const channel = await this.channels.getByNickname(nickname);
    if (channel.user_id === userId) throw new OwnChannelSubscriptionException();
    // Subscribing again changes nothing.
    await this.subscriptions
      .createQueryBuilder()
      .insert()
      .values({ user_id: userId, channel_id: channel.id })
      .orIgnore()
      .execute();
    return this.statusOf(channel, userId);
  }

  async unsubscribe(
    userId: string,
    nickname: string,
  ): Promise<SubscriptionStatusDto> {
    const channel = await this.channels.getByNickname(nickname);
    await this.subscriptions.delete({
      user_id: userId,
      channel_id: channel.id,
    });
    return this.statusOf(channel, userId);
  }

  /** Followed channels, the latest subscription first. */
  async listChannels(
    userId: string,
    { page = 1, limit = DEFAULT_PAGE_SIZE }: PageQueryDto,
  ): Promise<SubscriptionListResponseDto> {
    const [subscriptions, total] = await this.subscriptions.findAndCount({
      where: { user_id: userId },
      relations: { channel: true },
      order: { created_at: 'DESC', channel_id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const items = subscriptions.map(({ channel }) => ({
      nickname: channel.nickname,
      name: channel.name,
    }));
    return { items, total, page, limit };
  }

  /** Public videos of the followed channels, newest first. */
  async listVideos(
    userId: string,
    query: PageQueryDto,
  ): Promise<VideoListResponseDto> {
    return this.videos.listChosen(query, (builder) =>
      builder
        .innerJoin(
          Subscription,
          'subscription',
          'subscription.channel_id = video.channel_id AND subscription.user_id = :userId',
          { userId },
        )
        .andWhere('video.visibility = :visibility', {
          visibility: VideoVisibility.PUBLIC,
        })
        .orderBy('video.published_at', 'DESC')
        .addOrderBy('video.id', 'DESC'),
    );
  }

  private async statusOf(
    channel: Channel,
    userId?: string,
  ): Promise<SubscriptionStatusDto> {
    const [subscribers, subscribed] = await Promise.all([
      this.subscriptions.countBy({ channel_id: channel.id }),
      userId
        ? this.subscriptions.existsBy({
            channel_id: channel.id,
            user_id: userId,
          })
        : false,
    ]);
    return { subscribers, subscribed, own: channel.user_id === userId };
  }
}
