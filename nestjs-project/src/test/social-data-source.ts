import type { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { CommentReaction } from '../comments/entities/comment-reaction.entity';
import { Comment } from '../comments/entities/comment.entity';
import { VideoReaction } from '../reactions/entities/video-reaction.entity';
import { Subscription } from '../subscriptions/entities/subscription.entity';
import { User } from '../users/entities/user.entity';
import { Video } from '../videos/entities/video.entity';
import { VideosService } from '../videos/videos.service';
import { createTestDataSource } from './create-test-data-source';

export function createSocialDataSource(): DataSource {
  return createTestDataSource([
    User,
    Channel,
    Video,
    VideoReaction,
    Comment,
    CommentReaction,
    Subscription,
  ]);
}

/** The real service; storage is only reached by videos with a thumbnail. */
export function createVideosService(dataSource: DataSource): VideosService {
  return new VideosService(
    dataSource.getRepository(Video),
    undefined as never,
    { url: 'http://api.test' } as never,
  );
}
