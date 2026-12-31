import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { PageQueryDto } from '../common/dto/page-query.dto';
import type { VideoListResponseDto } from '../videos/dto/video-list.dto';
import { VideosService } from '../videos/videos.service';
import { VideoReaction } from './entities/video-reaction.entity';
import {
  NO_REACTIONS,
  ReactionSummary,
  summarizeReactions,
} from './reaction-summary';
import { ReactionType } from './reactions.constants';

@Injectable()
export class VideoReactionsService {
  constructor(
    @InjectRepository(VideoReaction)
    private readonly reactions: Repository<VideoReaction>,
    private readonly videos: VideosService,
  ) {}

  async getSummary(
    publicId: string,
    userId?: string,
  ): Promise<ReactionSummary> {
    const video = await this.videos.getPublished(publicId, userId);
    return this.summaryOf(video.id, userId);
  }

  /** Replaces the earlier choice of the person on this video, if any. */
  async react(
    userId: string,
    publicId: string,
    type: ReactionType,
  ): Promise<ReactionSummary> {
    const video = await this.videos.getPublished(publicId, userId);
    // Repeating a choice keeps its date, which orders the liked videos.
    await this.reactions.upsert(
      { video_id: video.id, user_id: userId, type },
      {
        conflictPaths: ['video_id', 'user_id'],
        skipUpdateIfNoValuesChanged: true,
      },
    );
    return this.summaryOf(video.id, userId);
  }

  async remove(userId: string, publicId: string): Promise<ReactionSummary> {
    const video = await this.videos.getPublished(publicId, userId);
    await this.reactions.delete({ video_id: video.id, user_id: userId });
    return this.summaryOf(video.id, userId);
  }

  /** Published videos the person likes now, the latest like first. */
  async listLiked(
    userId: string,
    query: PageQueryDto,
  ): Promise<VideoListResponseDto> {
    return this.videos.listChosen(query, (builder) =>
      builder
        .innerJoin(
          VideoReaction,
          'reaction',
          'reaction.video_id = video.id AND reaction.user_id = :userId AND reaction.type = :type',
          { userId, type: ReactionType.LIKE },
        )
        .orderBy('reaction.updated_at', 'DESC')
        .addOrderBy('video.id', 'DESC'),
    );
  }

  private async summaryOf(
    videoId: string,
    userId?: string,
  ): Promise<ReactionSummary> {
    const summaries = await summarizeReactions(
      this.reactions,
      'video_id',
      [videoId],
      userId,
    );
    return summaries.get(videoId) ?? NO_REACTIONS;
  }
}
