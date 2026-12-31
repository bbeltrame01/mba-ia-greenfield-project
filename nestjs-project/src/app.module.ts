import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { CommentsModule } from './comments/comments.module';
import { configModuleOptions } from './config/config-module.options';
import { DatabaseModule } from './database/database.module';
import { HttpObservabilityMiddleware } from './observability/http-observability.middleware';
import { ObservabilityModule } from './observability/observability.module';
import { QueueModule } from './queue/queue.module';
import { ReactionsModule } from './reactions/reactions.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { VideosModule } from './videos/videos.module';

@Module({
  imports: [
    ConfigModule.forRoot(configModuleOptions),
    DatabaseModule,
    QueueModule.forProducer(),
    ObservabilityModule,
    AuthModule,
    VideosModule,
    ReactionsModule,
    CommentsModule,
    SubscriptionsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(HttpObservabilityMiddleware).forRoutes('{*splat}');
  }
}
