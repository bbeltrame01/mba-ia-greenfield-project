---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-24
scope_description: "Backend foundation for videos: object storage, 10GB resumable upload, processing queue and worker, metadata and thumbnail extraction, unique URL, status lifecycle, streaming/download, access rules, rate limiting and observability."
---

# Technical Decisions — Phase 03: Upload e Processamento de Vídeos

_Subprojects in scope:_

- `nestjs-project/` — delivers the videos module, the storage and queue integrations, the video worker and the Compose services.
- `next-frontend/` — no open decision: the video UI is out of scope (PRD). Two decisions (TD-03 and TD-08) are `Cross-layer` because they define the contract the future UI will consume.

_Decision authority:_ the PRD (`docs/prds/streamtube-fase-03-upload-e-processamento-de-videos/`) fixes the product constraints and delegates the open technical choices to this document. The choices below were made by the AI agent during implementation and are subject to review by the project owner.

_Evidence:_ statements marked **(measured)** come from a throwaway experiment run on 2026-12-24 in containers (Node 25.6.0, `@aws-sdk/client-s3` 3.1197, MinIO `RELEASE.2026-12-21`, FFmpeg 5.1.9). Library facts come from the official docs via context7 — see `docs/phases/phase-03-videos/library-refs.md`.

---

## TD-01: Processing Queue

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** Extraction is heavy and must leave the request cycle. The PRD requires persistent delivery, up to 3 attempts with increasing delay, and a queue service in the Compose stack.

**Options:**

### Option A: BullMQ on Redis
- Queue library with the official `@nestjs/bullmq` integration. Attempts, exponential backoff, stalled-job recovery, custom job ids and schedulers are built in.
- **Pros:** Every PRD requirement is configuration, not code. `UnrecoverableError` maps to "invalid file, no retry". Decorator-based processors fit NestJS.
- **Cons:** Adds Redis. Redis must be configured for persistence (AOF) and `noeviction`. Enqueue is not transactional with PostgreSQL.

### Option B: BullMQ or pg-boss on PostgreSQL
- Same job semantics stored in the existing database. BullMQ 6 ships a PostgreSQL backend.
- **Pros:** No new service. Enqueue can join the database transaction.
- **Cons:** Queue polling and writes load the primary database. The BullMQ PostgreSQL backend is recent (v6), needs its own schema migrations, and does not support key prefixes. Does not give the "queue service in Compose" the PRD asks for.

### Option C: RabbitMQ
- AMQP broker consumed through `@nestjs/microservices`.
- **Pros:** Mature broker, language-agnostic consumers.
- **Cons:** Delayed retries need dead-letter/TTL topologies or a plugin; attempt counting and deduplication would be written by hand.

**Recommendation:** **Option A (BullMQ on Redis)** — attempts, exponential backoff, stalled recovery and job-id deduplication cover FR-004 to FR-007 without custom code. The non-transactional enqueue is covered by compensation and reconciliation (TD-07). `@nestjs/bullmq` stays on the 11.x line: 12.x is ESM-only and the project's Jest runs CommonJS.

**Decision:** A (BullMQ on Redis)

**Libraries:** `bullmq@^6.9.1`, `@nestjs/bullmq@^11.0.5`, `ioredis@^5.11.1`

---

## TD-02: Object Storage Client, Image and Key Layout

**Scope:** Backend

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** The PRD fixes MinIO locally with the S3 API, so production can switch to S3. Three points remain: the client library, the MinIO image, and how objects are organised. On 2026-12-24 `minio/minio` is no longer pullable from Docker Hub nor from Quay **(measured)**.

**Options:**

### Option A: AWS SDK v3, single private bucket
- `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` against any S3 endpoint. One private bucket with keys `videos/{videoId}/original.{mp4|webm}` and `videos/{videoId}/thumbnail.jpg`.
- **Pros:** The same code targets MinIO and S3. A per-video prefix makes locating and removing files trivial (PRD contingency plan).
- **Cons:** Verbose command API. Default request checksums must be turned off for presigned parts.

### Option B: `minio` client, one bucket per file type
- MinIO's own JavaScript client with `videos` and `thumbnails` buckets.
- **Pros:** Smaller API. Separate policies per bucket.
- **Cons:** Low-level multipart (list parts, presign part) is not a first-class API. A video's files spread over two buckets.

**Recommendation:** **Option A (AWS SDK v3, single private bucket)** — multipart primitives and presigning are first-class, and nothing changes when moving to S3. Two endpoints are configured: `S3_ENDPOINT` (Compose service name, used by API and worker) and `S3_PUBLIC_ENDPOINT` (address the end user's client can reach, used only to sign URLs), because a signature is bound to the host. The image is Chainguard's build of MinIO, pinned by digest, since the official one was withdrawn.

**Decision:** A (AWS SDK v3, single private bucket)

**Libraries:** `@aws-sdk/client-s3@^3.1197.0`, `@aws-sdk/s3-request-presigner@^3.1197.0`

---

## TD-03: Upload Protocol and Resume Contract

**Scope:** Cross-layer

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance

**Context:** The API must not carry the file bytes, and an interrupted upload must resume sending only what is missing. S3 caps a single PUT at 5GB, so 10GB requires multipart. The contract binds the API and whoever uploads (today tests and scripts, later the frontend).

**Options:**

### Option A: Presigned S3 multipart
- The API opens the multipart upload and signs one URL per part. The client PUTs the parts straight to storage. Resume asks storage which parts exist (`ListParts`) and signs the missing ones.
- **Pros:** Zero file bytes through the API. Storage is the source of truth for received parts, so nothing extra is persisted. Native S3.
- **Cons:** The client must slice the file. More steps (start, send, complete).

### Option B: tus server
- Resumable upload protocol with `@tus/server` and its S3 store.
- **Pros:** Standard protocol with ready clients.
- **Cons:** Bytes cross our Node process — violates the "0 bytes through the API" metric unless a separate service is deployed.

### Option C: Streaming proxy through the API
- The API pipes the request into storage.
- **Pros:** A single request for the client.
- **Cons:** Holds API connections for hours, no resume. Rejected by the PRD.

**Recommendation:** **Option A (presigned S3 multipart)** — the only option that meets the 0-bytes metric and resume with no extra service. Parameters: 64 MiB parts, so 10 GiB is 160 parts; signing 160 URLs costs about 21 ms **(measured)**, compatible with the 150 ms p95. `Content-Length` is part of each signature, so storage refuses a part of any other size with 403 **(measured)**, which makes the declared size binding. URLs last 1 hour; the resume call issues new ones. Unfinished multipart uploads are kept for 7 days (`MINIO_API_STALE_UPLOADS_EXPIRY`; the MinIO default of 24 h would silently break resume).

**Decision:** A (presigned S3 multipart)

---

## TD-04: Worker Runtime and FFmpeg Integration

**Scope:** Backend

**Capability:** Processamento automático do vídeo após upload (extração de duração e metadados)

**Context:** The worker runs in its own container with FFmpeg. It must read files of up to 10GB, tell an invalid file from a temporary failure, and be safe against hostile media.

**Options:**

### Option A: Same codebase, separate entry point, FFmpeg CLI over HTTP range reads
- `src/worker.ts` boots a Nest context with only the processing modules. `ffprobe`/`ffmpeg` are spawned with `node:child_process` and read a short-lived internal presigned URL.
- **Pros:** Reuses entity, config and storage code. No 10GB temporary file: FFmpeg fetches only the ranges it needs. No wrapper dependency.
- **Cons:** Argument building and error classification are ours.

### Option B: Same runtime, `fluent-ffmpeg`
- **Pros:** Friendlier API.
- **Cons:** Deprecated on npm ("Package no longer supported"). Hides stderr details needed to classify failures.

### Option C: Separate worker project
- **Pros:** Independent dependencies and image.
- **Cons:** Duplicates the entity, config and storage client, with drift risk between the two.

**Recommendation:** **Option A** — least code and no disk usage. Safety: demuxers are restricted with `-format_whitelist` to the MP4 and WebM families, so an HLS playlist renamed to `.mp4` is refused instead of making the worker fetch arbitrary URLs **(measured)**; processes have a timeout; signed URLs are redacted from errors and logs. Browser-recorded WebM carries no duration in its header **(measured)**, so the worker falls back to reading packet timestamps.

**Decision:** A (same codebase, separate entry point, FFmpeg CLI)

---

## TD-05: Metadata Shape and Thumbnail Frame

**Scope:** Backend

**Capability:** Geração automática de thumbnail a partir de um frame do vídeo

**Context:** Phases 04 and 05 will show duration and thumbnail. The chosen frame must exist even in very short videos.

**Options:**

### Option A: Frame at 10% of the duration, JPEG up to 1280px; duration column plus `jsonb` metadata
- **Pros:** Skips black openings, always inside the duration, one fast seek. Technical metadata can grow without migrations.
- **Cons:** Not necessarily the most representative frame.

### Option B: FFmpeg `thumbnail` filter (most representative of N frames)
- **Pros:** Better picture.
- **Cons:** Decodes many frames; slow on 4K sources.

### Option C: Fixed second (for example 1 s)
- **Pros:** Simplest.
- **Cons:** Does not exist in a video shorter than that.

**Recommendation:** **Option A** — cheap and valid for any duration, falling back to the first frame when the seek yields nothing. Phase 04 brings custom thumbnails, which covers the "not representative" case.

**Decision:** A (frame at 10%, JPEG ≤1280px, `jsonb` metadata)

---

## TD-06: Unique Video URL

**Scope:** Backend

**Capability:** URL única por vídeo, sem conflito com outros vídeos

**Context:** Each video needs a short public identifier, never the internal UUID, unique by database guarantee.

**Options:**

### Option A: 64 random bits as 11 base64url characters (`node:crypto`)
- **Pros:** No dependency. Short, not guessable, does not reveal volume.
- **Cons:** Collisions are possible in theory, so insertion must handle them.

### Option B: `nanoid`
- **Pros:** Popular, configurable alphabet.
- **Cons:** ESM-only, which the project's CommonJS Jest does not load; a dependency for one line of code.

### Option C: Encoded sequence (Sqids)
- **Pros:** No collisions.
- **Cons:** Enumerable, which matters because anyone with the URL can watch until Phase 04.

**Recommendation:** **Option A** — unguessable ids matter while the URL is the only barrier. A unique constraint guarantees uniqueness and the service retries with a new id on violation.

**Decision:** A (11 base64url characters from `node:crypto`)

---

## TD-07: Status Lifecycle, Retries and Stuck Videos

**Scope:** Backend

**Capability:** Transversal — covers: Pré-cadastro automático do vídeo como rascunho ao iniciar o upload; Processamento automático do vídeo após upload (extração de duração e metadados)

**Context:** `draft → processing → ready | error` must match reality through crashes, repeated calls and lost messages. The PRD delegates the stuck-video deadline and mechanism to this document.

**Options:**

### Option A: Conditional updates + BullMQ attempts + periodic reconciliation
- Every transition is `UPDATE … WHERE status = <expected>`. The job id is the video id. A scheduled job in the worker compares old `processing` rows with the queue.
- **Pros:** Safe under concurrency and repetition without locks. Heals lost enqueues, worker crashes and database outages.
- **Cons:** One more scheduled job.

### Option B: Transactional outbox
- **Pros:** No window between commit and publish.
- **Cons:** Needs a table and a relay, and still needs reconciliation for worker crashes.

### Option C: Queue events only
- **Pros:** Least code.
- **Cons:** A video stays in `processing` forever if the event is lost.

**Recommendation:** **Option A** — a single mechanism covers every stuck cause. Rules: 3 attempts in total, exponential backoff from 5 s; an invalid file goes straight to `error`; if publishing fails, the video returns to `draft` and the API answers 503 so the client can repeat the completion; completing again while `processing` or `ready` succeeds without a new job. Reconciliation runs every 5 minutes over videos in `processing` for more than 15 minutes: a live job is left alone, a missing job is republished, a finished job marks the video `error`.

**Decision:** A (conditional updates + BullMQ attempts + reconciliation)

---

## TD-08: Streaming and Download Delivery

**Scope:** Cross-layer

**Capability:** Transversal — covers: Reprodução via streaming (sem necessidade de download completo); Download do vídeo pelo usuário

**Context:** Playback must fetch only the requested range. The C4 diagram has the frontend streaming from object storage. The contract binds the API and the player.

**Options:**

### Option A: API authorises and redirects (302) to a temporary storage URL
- `GET /videos/:publicId/stream` checks the status and redirects. Storage answers `Range` with 206 and out-of-range with 416 **(measured)**. Download uses the same path with `Content-Disposition: attachment`.
- **Pros:** No video bytes through the API. Works in a `<video src>`. Matches the architecture diagram.
- **Cons:** 416 comes in the S3 error format, not in the API envelope. An issued URL stays valid until it expires.

### Option B: API proxies the ranges
- **Pros:** Full control and a single origin.
- **Cons:** All playback traffic crosses Node, the same problem the upload design avoids.

### Option C: HLS/DASH
- **Pros:** Adaptive bitrate.
- **Cons:** Requires transcoding, out of scope.

**Recommendation:** **Option A** — keeps the API light and uses what storage already does. Playback URLs last 6 hours, so long videos can seek without a new request to the API.

**Decision:** A (302 to a temporary storage URL)

---

## TD-09: Access to Videos That Are Not Ready

**Scope:** Backend

**Capability:** Transversal — covers: Reprodução via streaming (sem necessidade de download completo); Pré-cadastro automático do vídeo como rascunho ao iniciar o upload

**Context:** `GET /videos/:publicId` is anonymous for ready videos and owner-only otherwise, but the global guard skips authentication on `@Public()` routes, so the owner cannot be recognised there.

**Options:**

### Option A: One route with optional authentication
- `@Public()` plus an `OptionalJwtAuthGuard` that fills `request.user` when a token is sent and refuses an invalid one.
- **Pros:** One URL per video. The global default-protected convention is preserved.
- **Cons:** One more guard in the auth module.

### Option B: Two routes (public and owner)
- **Pros:** No new guard.
- **Cons:** The client must know the status before choosing the route.

**Recommendation:** **Option A** — the unique URL stays unique. Error mapping follows the PRD error lists: unknown id is 404 `VIDEO_NOT_FOUND`; a non-owner is 403 `VIDEO_ACCESS_DENIED`; streaming or downloading a video that is not ready is 409 `VIDEO_NOT_READY`.

**Decision:** A (one route with optional authentication)

---

## TD-10: Rate Limits for Video Routes

**Scope:** Backend

**Capability:** Transversal — covers: Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance; Reprodução via streaming (sem necessidade de download completo)

**Context:** `phase-02-auth/TD-08` set a global 10 requests/minute per IP. That blocks playback, resume and status polling. In addition, the BFF model makes every authenticated call arrive from the same IP (the Next.js server).

**Options:**

### Option A: Per-route `@Throttle` overrides, tracked by user on authenticated routes
- Upload routes: 60/min per user. Public reads: 600/min per IP.
- **Pros:** The auth limits stay untouched. Users behind the BFF do not share a quota.
- **Cons:** Public reads through the BFF still share one IP quota.

### Option B: `@SkipThrottle` on video routes
- **Pros:** Simplest.
- **Cons:** No protection on routes that sign URLs and hit storage.

**Recommendation:** **Option A** — satisfies the PRD without removing protection. In-memory storage is kept (single instance), as decided in Phase 02.

**Decision:** A (per-route overrides, tracked by user when authenticated)

---

## TD-11: Structured Logs and Metrics

**Scope:** Backend

**Capability:** Transversal — covers: Serviço de processamento em segundo plano (filas); Processamento automático do vídeo após upload (extração de duração e metadados)

**Context:** The PRD asks for structured logs with the video id in API and worker, error metrics per endpoint, and error metrics per processed job.

**Options:**

### Option A: Nest `ConsoleLogger` in JSON + Prometheus client on an internal port
- **Pros:** Logging needs no dependency. Metrics listen on a separate port (`METRICS_PORT`, default 9464) not published to the host, so the public API exposes nothing. Same mechanism in both processes, and it doubles as the worker health check.
- **Cons:** Collecting and displaying (Prometheus, Grafana) is left to Phase 07.

### Option B: OpenTelemetry
- **Pros:** Traces, metrics and logs under one standard.
- **Cons:** Several packages and a collector for a single-instance local environment.

**Recommendation:** **Option A** — covers the requirement with one dependency. `prom-client` is deprecated on npm in favour of `@prometheus-io/client`, so the successor is used.

**Decision:** A (JSON `ConsoleLogger` + Prometheus client on an internal port)

**Libraries:** `@prometheus-io/client@^0.16.1`

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Processing Queue | BullMQ on Redis | A (BullMQ on Redis) |
| TD-02 | Backend | Object Storage Client, Image and Key Layout | AWS SDK v3, single private bucket | A (AWS SDK v3, single private bucket) |
| TD-03 | Cross-layer | Upload Protocol and Resume Contract | Presigned S3 multipart | A (presigned S3 multipart, 64 MiB parts) |
| TD-04 | Backend | Worker Runtime and FFmpeg Integration | Separate entry point, FFmpeg CLI | A (separate entry point, FFmpeg CLI) |
| TD-05 | Backend | Metadata Shape and Thumbnail Frame | Frame at 10%, JPEG, `jsonb` | A (frame at 10%) |
| TD-06 | Backend | Unique Video URL | 11 base64url characters | A (`node:crypto`, unique constraint) |
| TD-07 | Backend | Status Lifecycle, Retries and Stuck Videos | Conditional updates + attempts + reconciliation | A (3 attempts; 15-minute deadline) |
| TD-08 | Cross-layer | Streaming and Download Delivery | 302 to a temporary storage URL | A (302 redirect) |
| TD-09 | Backend | Access to Videos That Are Not Ready | One route with optional authentication | A (`OptionalJwtAuthGuard`) |
| TD-10 | Backend | Rate Limits for Video Routes | Per-route overrides | A (60/min per user; 600/min per IP) |
| TD-11 | Backend | Structured Logs and Metrics | JSON `ConsoleLogger` + Prometheus client | A (internal metrics port) |
