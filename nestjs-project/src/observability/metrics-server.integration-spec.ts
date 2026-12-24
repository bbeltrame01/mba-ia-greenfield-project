import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplicationContext } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import metricsConfig from '../config/metrics.config';
import { createRecordingLogger } from '../test/recording-logger';
import { startMetricsServer } from './metrics-server';
import { MetricsService } from './metrics.service';

const listen = (server: Server, port = 0) =>
  new Promise<number>((resolve) =>
    server.listen(port, () => resolve((server.address() as AddressInfo).port)),
  );
const close = (server: Server) =>
  new Promise((resolve) => server.close(resolve));

async function waitFor(condition: () => boolean): Promise<void> {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('startMetricsServer (integration)', () => {
  const recording = createRecordingLogger();
  let module: TestingModule;

  const createContext = async (port: number) => {
    module = await Test.createTestingModule({
      providers: [
        MetricsService,
        { provide: metricsConfig.KEY, useValue: { port } },
      ],
    })
      .setLogger(recording.logger)
      .compile();
    return module as INestApplicationContext;
  };

  afterEach(async () => {
    await module.close();
  });

  it('should serve the metrics and nothing else', async () => {
    const probe = createServer();
    const port = await listen(probe);
    await close(probe);
    const app = await createContext(port);
    app.get(MetricsService).recordJob('process-video', 'completed', 1);

    startMetricsServer(app);
    await waitFor(() => recording.output().includes(`Metrics on port ${port}`));

    // An open connection would keep Jest running after the last test.
    const headers = { Connection: 'close' };
    const metrics = await fetch(`http://127.0.0.1:${port}/metrics`, {
      headers,
    });
    const other = await fetch(`http://127.0.0.1:${port}/`, { headers });
    expect(metrics.status).toBe(200);
    await expect(metrics.text()).resolves.toContain(
      'jobs_total{job="process-video",result="completed"} 1',
    );
    expect(other.status).toBe(404);
  });

  it('should keep the process alive when the port is taken', async () => {
    const occupant = createServer();
    const port = await listen(occupant);
    const app = await createContext(port);

    startMetricsServer(app);

    await waitFor(() => recording.output().includes('EADDRINUSE'));
    await close(occupant);
  });
});
