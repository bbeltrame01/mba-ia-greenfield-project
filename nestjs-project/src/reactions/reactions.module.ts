import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { VideosModule } from '../videos/videos.module';
import { VideoReaction } from './entities/video-reaction.entity';
import { ReactionsController } from './reactions.controller';
import { VideoReactionsService } from './video-reactions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([VideoReaction]),
    AuthModule,
    VideosModule,
  ],
  controllers: [ReactionsController],
  providers: [VideoReactionsService],
})
export class ReactionsModule {}
