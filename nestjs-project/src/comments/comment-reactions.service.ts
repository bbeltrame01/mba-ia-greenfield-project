import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isPgForeignKeyViolationOnColumn } from '../common/database/pg-errors.util';
import {
  NO_REACTIONS,
  ReactionSummary,
  summarizeReactions,
} from '../reactions/reaction-summary';
import { ReactionType } from '../reactions/reactions.constants';
import { CommentNotFoundException } from './comments.exceptions';
import { CommentsService } from './comments.service';
import { CommentReaction } from './entities/comment-reaction.entity';

@Injectable()
export class CommentReactionsService {
  constructor(
    @InjectRepository(CommentReaction)
    private readonly reactions: Repository<CommentReaction>,
    private readonly comments: CommentsService,
  ) {}

  async react(
    userId: string,
    commentId: string,
    type: ReactionType,
  ): Promise<ReactionSummary> {
    const { id } = await this.comments.getOpen(commentId);
    try {
      await this.reactions.upsert(
        { comment_id: id, user_id: userId, type },
        {
          conflictPaths: ['comment_id', 'user_id'],
          skipUpdateIfNoValuesChanged: true,
        },
      );
    } catch (err) {
      // The comment was deleted after it was read above.
      if (isPgForeignKeyViolationOnColumn(err, 'comment_id'))
        throw new CommentNotFoundException();
      throw err;
    }
    return this.summaryOf(id, userId);
  }

  async remove(userId: string, commentId: string): Promise<ReactionSummary> {
    const { id } = await this.comments.getOpen(commentId);
    await this.reactions.delete({ comment_id: id, user_id: userId });
    return this.summaryOf(id, userId);
  }

  private async summaryOf(
    commentId: string,
    userId: string,
  ): Promise<ReactionSummary> {
    const summaries = await summarizeReactions(
      this.reactions,
      'comment_id',
      [commentId],
      userId,
    );
    return summaries.get(commentId) ?? NO_REACTIONS;
  }
}
