import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { startMetricsServer } from './observability/metrics-server';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: new ConsoleLogger({ json: true }),
  });
  // On SIGTERM, BullMQ finishes the job in progress before the process exits.
  app.enableShutdownHooks();
  startMetricsServer(app);
}
void bootstrap();
