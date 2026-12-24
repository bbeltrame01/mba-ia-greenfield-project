import { BullModule } from '@nestjs/bullmq';
import { type DynamicModule, Module } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { RedisOptions } from 'bullmq';
import queueConfig from '../config/queue.config';

const COMMAND_TIMEOUT_MS = 5_000;

/** A request must fail at once, not wait, when Redis is unavailable. */
const PRODUCER_OPTIONS: RedisOptions = {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  commandTimeout: COMMAND_TIMEOUT_MS,
};

/** Redis connection of the process. Import it once, in the root module. */
@Module({})
export class QueueModule {
  /** For the API: publishing fails fast. */
  static forProducer(): DynamicModule {
    return QueueModule.withConnection(PRODUCER_OPTIONS);
  }

  /** For the worker: waits for Redis to come back. */
  static forWorker(): DynamicModule {
    return QueueModule.withConnection({ maxRetriesPerRequest: null });
  }

  private static withConnection(options: RedisOptions): DynamicModule {
    return {
      module: QueueModule,
      imports: [
        BullModule.forRootAsync({
          inject: [queueConfig.KEY],
          useFactory: (config: ConfigType<typeof queueConfig>) => ({
            prefix: config.prefix,
            connection: { host: config.host, port: config.port, ...options },
          }),
        }),
      ],
    };
  }
}
