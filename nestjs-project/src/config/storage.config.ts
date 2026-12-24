import { registerAs } from '@nestjs/config';

export default registerAs('storage', () => ({
  /** Address used by the API and the worker inside the Compose network. */
  endpoint: process.env.S3_ENDPOINT ?? 'http://minio:9000',
  /** Address clients can reach. Only used to sign the URLs they receive. */
  publicEndpoint: process.env.S3_PUBLIC_ENDPOINT ?? 'http://localhost:9000',
  region: process.env.S3_REGION ?? 'us-east-1',
  accessKey: process.env.S3_ACCESS_KEY!,
  secretKey: process.env.S3_SECRET_KEY!,
  bucket: process.env.S3_BUCKET ?? 'streamtube-media',
}));
