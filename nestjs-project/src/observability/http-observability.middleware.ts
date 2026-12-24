import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MetricsService } from './metrics.service';

const UNMATCHED_ROUTE = 'unmatched';

/**
 * Counts every response and logs the failed ones. A middleware, not an
 * interceptor, because it must also see the responses produced by guards.
 */
@Injectable()
export class HttpObservabilityMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  constructor(private readonly metrics: MetricsService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const startedAt = performance.now();

    res.on('finish', () => {
      const durationMs = performance.now() - startedAt;
      // The pattern, never the real path: ids would create endless time series.
      const route =
        (req.route as { path?: string } | undefined)?.path ?? UNMATCHED_ROUTE;

      this.metrics.recordHttpRequest(
        req.method,
        route,
        res.statusCode,
        durationMs / 1000,
      );

      if (res.statusCode < 400) return;
      const entry = {
        event: 'request_failed',
        method: req.method,
        route,
        status: res.statusCode,
        duration_ms: Math.round(durationMs),
        ...(req.params?.publicId && { video_public_id: req.params.publicId }),
      };
      if (res.statusCode >= 500) this.logger.error(entry);
      else this.logger.warn(entry);
    });

    next();
  }
}
