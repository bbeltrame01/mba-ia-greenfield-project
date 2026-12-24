---
libs:
  bullmq:
    version: "^6.9.1"
    context7_id: "/websites/bullmq_io"
    fetched_at: "2026-12-24"
  "@nestjs/bullmq":
    version: "^11.0.5"
    context7_id: "/nestjs/bull"
    fetched_at: "2026-12-24"
  "@aws-sdk/client-s3":
    version: "^3.1197.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-24"
  "@aws-sdk/s3-request-presigner":
    version: "^3.1197.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-24"
  "@prometheus-io/client":
    version: "^0.16.1"
    context7_id: "/prometheus/client_js"
    fetched_at: "2026-12-24"
  "@nestjs/throttler":
    version: "^6.5.0"
    context7_id: "/nestjs/throttler"
    fetched_at: "2026-12-24"
sources_mtime:
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-24T18:58:51Z"
---

# phase-03-videos — Library References

Distilled from the official docs through context7. Points marked **(measured)** were confirmed by running the installed version.

## bullmq 6 and @nestjs/bullmq 11

- `ioredis` is an optional peer dependency (`>=5.0.0`) since v6 and must be installed explicitly. TypeORM 0.3 requires `ioredis@^5`, so version 6 is refused by npm **(measured)**.
- `@nestjs/bullmq` 12 is ESM-only; 11.0.5 accepts `bullmq` 6 and is CommonJS.
- `BullModule.forRootAsync({ inject, useFactory })` sets the shared `connection` and `prefix`; `BullModule.registerQueue({ name })` creates a queue; `@InjectQueue(name)` injects it.
- A consumer is `@Processor(name, workerOptions)` on a class extending `WorkerHost` with `process(job)`.
- `attempts` is the total number of runs. Exponential backoff waits `2^(attempt - 1) * delay`. `job.attemptsMade` is 0 during the first run.
- Throwing `UnrecoverableError` skips the remaining attempts.
- Adding a job whose `jobId` already exists is ignored, as long as the earlier job was not removed.
- Repeatable jobs were removed in v6: use `queue.upsertJobScheduler(id, { every }, template)`.
- Producers should use `enableOfflineQueue: false` so `add` fails fast when Redis is down; workers keep the default.
- Production settings: AOF persistence and `maxmemory-policy noeviction`.

## @aws-sdk/client-s3 and s3-request-presigner

- `getSignedUrl(client, command, { expiresIn })` signs offline, with no network call.
- `requestChecksumCalculation: 'WHEN_REQUIRED'` is needed for presigned parts; the default adds a checksum the client cannot satisfy.
- `ContentLength` in `UploadPartCommand` is signed: a part of another size gets 403 **(measured)**.
- After `CompleteMultipartUpload`, `ListParts` fails with `NoSuchUpload` (404) **(measured)**. A missing object makes `HeadObject` fail with `NotFound` (404) **(measured)**.
- `ListParts` returns at most 1000 parts per page; 160 parts always fit.
- `forcePathStyle: true` is required for MinIO.

## @prometheus-io/client

- Successor of the deprecated `prom-client`, same API: `new Registry()`, `new Counter({ name, help, labelNames, registers })`, `new Histogram({ …, buckets })`, `await registry.metrics()`, `registry.contentType`.
- Declares support for Node 22, 24 and ≥26, so npm warns on the project's Node 25.6. It works there **(measured by the test suite)**.

## @nestjs/throttler 6

- `@Throttle({ default: { limit, ttl, getTracker } })` overrides the global throttler on one route; `ttl` in milliseconds.
- The default key hashes class, handler, throttler name and tracker, so each route has its own counter.
- Global guards run in registration order; `JwtAuthGuard` comes first, so `request.user` is available to `getTracker` on authenticated routes.

## NestJS 11 core

- `new ConsoleLogger({ json: true })` as the `logger` option writes one JSON object per line.
- Middleware wildcards are named: `forRoutes('{*splat}')`.

## FFmpeg 5.1 (Debian bookworm)

- `-format_whitelist` restricts demuxers; an HLS playlist renamed to `.mp4` fails with `Invalid data found` **(measured)**.
- `mov,mp4,…` covers MP4; `matroska,webm` covers both MKV and WebM.
- WebM written to a pipe has no `duration` **(measured)**.
- Seeking past the end yields no frame and exit code 0 **(measured)**.
