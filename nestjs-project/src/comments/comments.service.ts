import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { Channel } from '../channels/entities/channel.entity';
import { isPgForeignKeyViolationOnColumn } from '../common/database/pg-errors.util';
import { DEFAULT_PAGE_SIZE, PageQueryDto } from '../common/dto/page-query.dto';
import {
  NO_REACTIONS,
  summarizeReactions,
} from '../reactions/reaction-summary';
import { isPublished, VideosService } from '../videos/videos.service';
import {
  CommentAccessDeniedException,
  CommentNotFoundException,
  ReplyToReplyException,
} from './comments.exceptions';
import type {
  CommentAuthorDto,
  CommentListResponseDto,
  CommentResponseDto,
  CreateCommentDto,
  VideoCommentListResponseDto,
} from './dto/comment.dto';
import { CommentReaction } from './entities/comment-reaction.entity';
import { Comment } from './entities/comment.entity';

type AuthoredComment = Comment & { author: CommentAuthorDto };

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(Comment) private readonly comments: Repository<Comment>,
    @InjectRepository(CommentReaction)
    private readonly reactions: Repository<CommentReaction>,
    private readonly videos: VideosService,
    private readonly channels: ChannelsService,
  ) {}

  /** Comments of a published video, newest first, without their replies. */
  async listOfVideo(
    publicId: string,
    query: PageQueryDto,
    userId?: string,
  ): Promise<VideoCommentListResponseDto> {
    const video = await this.videos.getPublished(publicId, userId);
    const builder = this.authored()
      .where('comment.video_id = :videoId', { videoId: video.id })
      .andWhere('comment.parent_id IS NULL')
      .orderBy('comment.created_at', 'DESC')
      .addOrderBy('comment.id', 'DESC');
    const [list, commentCount] = await Promise.all([
      this.paginate(builder, query, userId),
      this.comments.countBy({ video_id: video.id }),
    ]);
    return { ...list, comment_count: commentCount };
  }

  /** Replies in the order they were written. */
  async listReplies(
    commentId: string,
    query: PageQueryDto,
    userId?: string,
  ): Promise<CommentListResponseDto> {
    const comment = await this.getOpen(commentId);
    const builder = this.authored()
      .where('comment.parent_id = :parentId', { parentId: comment.id })
      .orderBy('comment.created_at', 'ASC')
      .addOrderBy('comment.id', 'ASC');
    return this.paginate(builder, query, userId);
  }

  async create(
    userId: string,
    publicId: string,
    dto: CreateCommentDto,
  ): Promise<CommentResponseDto> {
    const video = await this.videos.getPublished(publicId, userId);
    const author = await this.channels.getByUserId(userId);
    if (dto.parent_id) {
      const parent = await this.comments.findOneBy({
        id: dto.parent_id,
        video_id: video.id,
      });
      if (!parent) throw new CommentNotFoundException();
      if (parent.parent_id) throw new ReplyToReplyException();
    }
    const comment = this.comments.create({
      video_id: video.id,
      user_id: userId,
      parent_id: dto.parent_id ?? null,
      body: dto.body,
    });
    try {
      await this.comments.save(comment);
    } catch (err) {
      // The parent was deleted after it was read above.
      if (isPgForeignKeyViolationOnColumn(err, 'parent_id'))
        throw new CommentNotFoundException();
      throw err;
    }
    return toResponse(
      Object.assign(comment, {
        author: { nickname: author.nickname, name: author.name },
      }),
      userId,
    );
  }

  /** Takes the replies with it. */
  async remove(userId: string, commentId: string): Promise<void> {
    const comment = await this.comments.findOneBy({ id: commentId });
    if (!comment) throw new CommentNotFoundException();
    if (comment.user_id !== userId) throw new CommentAccessDeniedException();
    await this.comments.delete({ id: comment.id });
  }

  /** A comment of a video that is not published is out of sight. */
  async getOpen(commentId: string): Promise<Comment> {
    const comment = await this.comments.findOne({
      where: { id: commentId },
      relations: { video: true },
    });
    if (!comment || !isPublished(comment.video))
      throw new CommentNotFoundException();
    return comment;
  }

  private authored(): SelectQueryBuilder<Comment> {
    return this.comments
      .createQueryBuilder('comment')
      .innerJoinAndMapOne(
        'comment.author',
        Channel,
        'author',
        'author.user_id = comment.user_id',
      );
  }

  private async paginate(
    builder: SelectQueryBuilder<Comment>,
    { page = 1, limit = DEFAULT_PAGE_SIZE }: PageQueryDto,
    userId?: string,
  ): Promise<CommentListResponseDto> {
    // The join is to one row, so a plain offset counts comments.
    const [comments, total] = await builder
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();
    const ids = comments.map((comment) => comment.id);
    const [summaries, replies] = await Promise.all([
      summarizeReactions(this.reactions, 'comment_id', ids, userId),
      this.countReplies(ids),
    ]);
    const items = (comments as AuthoredComment[]).map((comment) => ({
      ...toResponse(comment, userId),
      ...(summaries.get(comment.id) ?? NO_REACTIONS),
      reply_count: replies.get(comment.id) ?? 0,
    }));
    return { items, total, page, limit };
  }

  private async countReplies(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.comments
      .createQueryBuilder('comment')
      .select('comment.parent_id', 'parent_id')
      .addSelect('COUNT(*)::int', 'replies')
      .where('comment.parent_id IN (:...ids)', { ids })
      .groupBy('comment.parent_id')
      .getRawMany<{ parent_id: string; replies: number }>();
    return new Map(rows.map((row) => [row.parent_id, row.replies]));
  }
}

/** A comment just written: no reactions or replies yet. */
function toResponse(
  comment: AuthoredComment,
  userId?: string,
): CommentResponseDto {
  return {
    id: comment.id,
    parent_id: comment.parent_id,
    body: comment.body,
    author: {
      nickname: comment.author.nickname,
      name: comment.author.name,
    },
    own: comment.user_id === userId,
    created_at: comment.created_at,
    reply_count: 0,
    ...NO_REACTIONS,
  };
}
