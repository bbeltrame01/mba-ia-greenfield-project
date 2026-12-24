import { registerAs } from '@nestjs/config';

export default registerAs('metrics', () => ({
  port: parseInt(process.env.METRICS_PORT ?? '9464', 10),
}));
