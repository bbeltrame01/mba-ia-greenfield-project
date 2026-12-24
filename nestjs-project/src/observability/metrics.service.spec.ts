import { Test } from '@nestjs/testing';
import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  let metrics: MetricsService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [MetricsService],
    }).compile();
    metrics = module.get(MetricsService);
  });

  it('should count responses by method, route and status', async () => {
    metrics.recordHttpRequest('GET', '/videos/:publicId', 404, 0.01);
    metrics.recordHttpRequest('GET', '/videos/:publicId', 404, 0.01);

    await expect(metrics.registry.metrics()).resolves.toContain(
      'http_requests_total{method="GET",route="/videos/:publicId",status="404"} 2',
    );
  });

  it('should count job attempts by result', async () => {
    metrics.recordJob('process-video', 'retried', 1);
    metrics.recordJob('process-video', 'failed', 1);

    const output = await metrics.registry.metrics();
    expect(output).toContain(
      'jobs_total{job="process-video",result="retried"} 1',
    );
    expect(output).toContain(
      'jobs_total{job="process-video",result="failed"} 1',
    );
    expect(output).toContain(
      'job_duration_seconds_count{job="process-video"} 2',
    );
  });

  it('should expose the default process metrics', async () => {
    await expect(metrics.registry.metrics()).resolves.toContain(
      'process_resident_memory_bytes',
    );
  });
});
