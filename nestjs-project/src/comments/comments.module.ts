import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ChannelsModule } from '../channels/channels.module';
import { VideosModule } from '../videos/videos.module';
import { CommentReactionsService } from './comment-reactions.service';
import { CommentsController } from './comments.controller';
import { CommentsService } from './comments.service';
import { CommentReaction } from './entities/comment-reaction.entity';
import { Comment } from './entities/comment.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Comment, CommentReaction]),
    AuthModule,
    ChannelsModule,
    VideosModule,
  ],
  controllers: [CommentsController],
  providers: [CommentsService, CommentReactionsService],
})
export class CommentsModule {}
