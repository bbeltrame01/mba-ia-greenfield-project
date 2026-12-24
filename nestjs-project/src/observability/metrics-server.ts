import { createServer, type ServerResponse } from 'node:http';
import { Logger, type INestApplicationContext } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import metricsConfig from '../config/metrics.config';
import { MetricsService } from './metrics.service';

/**
 * Serves `/metrics` on its own port, which Compose does not publish, so the
 * numbers stay out of the public API. Called by `main.ts` and `worker.ts` only.
 */
export function startMetricsServer(app: INestApplicationContext): void {
  const { registry } = app.get(MetricsService, { strict: false });
  const { port } = app.get<ConfigType<typeof metricsConfig>>(metricsConfig.KEY);
  const logger = new Logger('MetricsServer');

  const sendMetrics = async (res: ServerResponse): Promise<void> => {
    try {
      const body = await registry.metrics();
      res.writeHead(200, { 'Content-Type': registry.contentType }).end(body);
    } catch (err) {
      logger.error(err);
      res.writeHead(500).end();
    }
  };
  const server = createServer((req, res) => {
    if (req.url === '/metrics') void sendMetrics(res);
    else res.writeHead(404).end();
  });

  // Metrics must never take the process down (for example, port in use).
  server.on('error', (err) => logger.error(err));
  server.listen(port, () => logger.log(`Metrics on port ${port}`));
  server.unref();
}
