---
kind: phase
name: phase-03-videos
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-24T19:22:26Z"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-24T19:22:26Z"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-24T18:58:51Z"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

Let the owner of a channel send videos of up to 10GB straight to object storage, with resume; process them in the background (duration, metadata, thumbnail); and let anyone with the unique URL stream or download a ready video, while the API stays responsive.

---

## Step Implementations

### SI-03.1 — Test and Lint Baseline

**Description:** Make the inherited checks pass before adding code, because the phase is accepted only with the full suite and lint green (validation `DG-1`, `DG-2`).

**Technical actions:**

- `src/database/migrations.integration-spec.ts` — drop the enum types together with the managed tables, so the suite works on an already migrated database
- `eslint.config.mjs` — for `*.spec.ts`, `*.integration-spec.ts`, `*.e2e-spec.ts` only, turn off `no-unsafe-*`, `unbound-method` and `require-await` (supertest and Jest mocks are typed `any`)
- Fix the remaining errors in `src/channels/channels.service.ts` and `src/test/create-test-data-source.ts` with types, without changing behavior

**Dependencies:** None

**Acceptance criteria:**

- `npm run lint` exits with 0
- The inherited integration and e2e suites pass on an already migrated database, and Jest exits by itself

---

### SI-03.2 — Dependencies, Configuration and Compose Services

**Description:** Add storage, queue and worker to the stack, with their configuration namespaces (per `phase-03-videos/TD-01`, `TD-02`, `TD-04`).

**Technical actions:**

- Install `bullmq`, `@nestjs/bullmq@^11`, `ioredis`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `@prometheus-io/client`
- Create `src/config/storage.config.ts`, `src/config/queue.config.ts` and `src/config/metrics.config.ts`; extend `env.validation.ts` and `.env.example`; fix the `MAIL_FROM` quoting
- `compose.yaml` — add `minio` (private volume, 7-day retention of unfinished uploads), `minio-init` (creates the bucket), `redis` (AOF, `noeviction`) and `video-worker`
- `Dockerfile.dev` — install FFmpeg
- `src/test/setup-env.ts` — dedicated bucket and queue prefix for tests, so the development worker never consumes test jobs

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/config/env.validation.integration-spec.ts` | Integration | Storage credentials are mandatory; defaults use Compose service names |

**Dependencies:** SI-03.1

**Acceptance criteria:**

- `docker compose up -d` starts database, mail, storage, queue and worker together with the API container
- Connections between services use Compose service names; only the browser-facing address uses `localhost`

---

### SI-03.3 — Video Entity and Migration

**Description:** Create the `videos` table linked to `channels` (per `TD-05`, `TD-06`, `TD-07`).

**Technical actions:**

- `src/videos/entities/video.entity.ts` — columns of the Data Model below. The relation is declared on `Video` only, like `RefreshToken → User`, so the Phase 02 module stays untouched
- Generate `CreateVideos` through the TypeORM CLI and include it in the migration test

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/entities/video.entity.integration-spec.ts` | Integration | Default status, unique `public_id`, foreign key to channel, `bigint` read as number |
| `src/database/migrations.integration-spec.ts` | Integration | Migration creates and reverts the table and the enum |

**Dependencies:** SI-03.2

**Acceptance criteria:**

- `migration:run` creates `videos` with a foreign key to `channels`; `migration:revert` removes the table and the enum
- Two videos with the same `public_id` are refused by the database

---

### SI-03.4 — Storage Module

**Description:** One service that hides the S3 API from the domain (per `TD-02`, `TD-03`, `TD-08`).

**Technical actions:**

- `src/storage/storage.service.ts` — multipart (create, sign parts, list, complete), `headObject`, `putObject`, signed read URLs for the public and the internal endpoint
- A missing upload or object is returned as `null`; every other storage failure propagates

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/storage/storage.service.integration-spec.ts` | Integration | Full multipart cycle on real MinIO, part of the wrong size refused, range read, expired URL refused |

**Dependencies:** SI-03.2

**Acceptance criteria:**

- A signed part URL works only for its own video, part number and size

---

### SI-03.5 — Lifecycle and Queue

**Description:** Status transitions and job publishing, shared by API and worker (per `TD-01`, `TD-07`).

**Technical actions:**

- `src/videos/lifecycle/video-lifecycle.service.ts` — conditional updates `draft → processing`, `processing → draft` (compensation), `processing → ready`, `processing → error`, and the query for stuck videos
- `src/videos/lifecycle/video-queue.service.ts` — publish with the video id as job id, 3 attempts, exponential backoff; read the state of a job
- `src/videos/lifecycle/video-lifecycle.module.ts` — imported by the API and by the worker

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/lifecycle/video-lifecycle.service.integration-spec.ts` | Integration | Allowed and refused transitions; only one of two concurrent transitions wins |
| `src/videos/lifecycle/video-queue.service.integration-spec.ts` | Integration | Job options, and no duplicate on repeated publishing |

**Dependencies:** SI-03.3

**Acceptance criteria:**

- A transition from an unexpected status changes nothing and is reported to the caller

---

### SI-03.6 — Start Upload

**Description:** `POST /videos` registers the draft and returns the upload instructions (FR-001, FR-002, FR-008).

**Technical actions:**

- `src/videos/public-id.util.ts`, `src/videos/upload-plan.util.ts` — identifier and part arithmetic
- `src/videos/dto/create-video.dto.ts`, response DTOs, video exceptions in `src/videos/videos.exceptions.ts`
- `ChannelsService.findByUserId`
- `src/videos/uploads/video-uploads.service.ts` — `start`, retrying on `public_id` collision
- `src/videos/videos.controller.ts`, `src/videos/videos.module.ts`

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/public-id.util.spec.ts`, `src/videos/upload-plan.util.spec.ts` | Unit | Format; part count and sizes at the limits |
| `src/videos/uploads/video-uploads.service.spec.ts` | Unit | Collision retry, format and size refusal |
| `test/videos.e2e-spec.ts` | E2E | 201 with draft, 400, 401, 413, 415 |

**Dependencies:** SI-03.4, SI-03.5

**Acceptance criteria:**

- Starting with a title creates a `draft` linked to the channel of the authenticated user; without a title it is refused
- More than 10GB, or a format other than MP4 and WebM, is refused

---

### SI-03.7 — Resume and Complete Upload

**Description:** `GET /videos/:publicId/upload` and `POST /videos/:publicId/upload/completion` (FR-003, FR-004).

**Technical actions:**

- `resume` — list the received parts, sign only the missing ones
- `complete` — check the parts against the declared size, finish the multipart upload, confirm the object, change the status, publish; undo the status change if publishing fails

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/uploads/video-uploads.service.spec.ts` | Unit | Compensation when the queue fails; retry after an already finished multipart |
| `test/videos.e2e-spec.ts` | E2E | Interrupted upload resumed with only the missing parts and intact content; 202, 401, 403, 404, 409; repeated completion keeps one job |

**Dependencies:** SI-03.6

**Acceptance criteria:**

- Only the owner can resume and complete
- A repeated completion does not duplicate the processing

---

### SI-03.8 — Media Inspection with FFmpeg

**Description:** Probe and frame extraction over HTTP, telling an invalid file from a temporary failure (per `TD-04`, `TD-05`).

**Technical actions:**

- `src/videos/processing/media.service.ts` — `probe(url, contentType)` and `extractFrame(url, duration)`; demuxer and protocol allowlists, timeout, URL redaction
- `src/videos/processing/probe-parser.util.ts` — pure parsing and validation of the ffprobe output
- `src/videos/processing/container-size.util.ts` — compares the size that the header announces with the size of the file, since FFmpeg accepts a file whose end is missing
- `src/videos/processing/mp4-fragments.util.ts` — duration of a fragmented MP4, from the headers of its complete fragments. A packet scan by ffprobe can lose fragments without an error when a connection drops

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/processing/probe-parser.util.spec.ts` | Unit | Container, codec and stream rules |
| `src/videos/processing/container-size.util.spec.ts` | Unit | Complete and cut MP4 (plain and with an index of fragments) and WebM |
| `src/videos/processing/mp4-fragments.util.spec.ts` | Unit | Duration of the fragments, optional fields, damaged headers |
| `src/videos/processing/media.service.integration-spec.ts` | Integration | Real FFmpeg on MP4, WebM without duration, very short video, text, truncated file, HLS playlist, unreachable host |

**Dependencies:** SI-03.4

**Acceptance criteria:**

- An invalid file and an unreachable storage raise different errors
- A file that ends before the media its header announces is invalid. A cut live recording (WebM without a total, fragmented MP4 without an index) is accepted with the duration it really has
- One dropped connection never shortens the duration of a complete video
- The frame exists for a video of any duration

---

### SI-03.9 — Video Worker and Reconciliation

**Description:** Separate process that consumes the queue (FR-005, FR-006, FR-007).

**Technical actions:**

- `src/videos/processing/video-processing.service.ts`, `video.processor.ts`, `video-reconciliation.service.ts`, `video-reconciliation.processor.ts`, `video-processing.module.ts`
- `src/worker.module.ts`, `src/worker.ts`, scripts `start:worker` and `start:worker:prod`

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/videos/processing/video.processor.spec.ts` | Unit | Invalid file is not retried; error only on the last attempt |
| `src/videos/processing/video-reconciliation.service.integration-spec.ts` | Integration | Missing job republished, finished job becomes error, live job untouched |
| `test/video-processing.e2e-spec.ts` | E2E | Upload to ready through real API, storage, queue, worker and FFmpeg; invalid file to error; temporary failure recovered; exhausted attempts |

**Dependencies:** SI-03.7, SI-03.8

**Acceptance criteria:**

- After completion, a valid video reaches `ready` with duration, metadata and thumbnail, without manual action
- An invalid file ends in `error` after 1 attempt; a persistent temporary failure ends in `error` after 3
- A video is never left in `processing` without a live job beyond the deadline plus one reconciliation cycle

---

### SI-03.10 — Query, Streaming and Download

**Description:** `GET /videos/:publicId`, `/stream` and `/download` (FR-007 to FR-010, per `TD-08`, `TD-09`).

**Technical actions:**

- `src/auth/guards/optional-jwt-auth.guard.ts` — extends `JwtAuthGuard`, whose token check moves to a protected method
- `src/videos/videos.service.ts` — query with access rule, playback and download URLs

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/auth/guards/optional-jwt-auth.guard.spec.ts` | Unit | No token, valid token, invalid token |
| `test/video-processing.e2e-spec.ts` | E2E | 206 with only the requested range, 416, intact anonymous download |
| `test/videos.e2e-spec.ts` | E2E | 403, 404 and 409 for videos that are not ready |

**Dependencies:** SI-03.9

**Acceptance criteria:**

- A range request receives only that range; a download is byte-for-byte equal to the upload, without login
- A video that is not ready can be neither streamed nor downloaded, and only its owner can query it

---

### SI-03.11 — Rate Limits for Video Routes

**Description:** Replace the global limit on the video routes (per `TD-10`).

**Technical actions:**

- `src/videos/videos.constants.ts` — `@Throttle` options: 60/min per user on upload routes, 600/min per IP on public reads

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `test/videos.e2e-spec.ts` | E2E | More than 10 queries per minute succeed; the upload limit is counted per user |

**Dependencies:** SI-03.10

**Acceptance criteria:**

- The global limit no longer blocks playback, resume or status queries, and the auth routes keep theirs

---

### SI-03.12 — Structured Logs and Metrics

**Description:** JSON logs with the video id and Prometheus metrics in both processes (per `TD-11`).

**Technical actions:**

- `src/observability/` — metrics service, HTTP middleware (counts by method, route and status, including responses from guards) and the internal metrics server started by `main.ts` and `worker.ts`
- `ConsoleLogger` in JSON in both entry points

**Tests:**

| File | Layer | Verifies |
|------|-------|----------|
| `src/observability/metrics.service.spec.ts` | Unit | Counters and labels |
| `test/videos.e2e-spec.ts` | E2E | A 401 is counted under its route pattern |

**Dependencies:** SI-03.10

**Acceptance criteria:**

- Errors are measurable per endpoint in the API and per job in the worker
- Route labels use the pattern, never the video id

---

### SI-03.13 — Contract, Documentation and Load Test

**Description:** Close the phase.

**Technical actions:**

- Regenerate `openapi.json`; update `CLAUDE.md` (root and `nestjs-project/`), `README.md`, `api.http` and the C4 diagram
- `test/load/` — k6 script for the control routes and a 10GB uploader

**Dependencies:** SI-03.11, SI-03.12

**Acceptance criteria:**

- With 20 concurrent users for 5 minutes during a 10GB upload, p95 of each control route stays below 150 ms

---

## Technical Specifications

### Data Model

#### Video

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| id | uuid | PK, generated | Internal; also the job id and the storage prefix |
| public_id | varchar(11) | unique, not null | Identifier in the URL |
| channel_id | uuid | FK → channels.id, not null | |
| title | varchar(100) | not null | |
| status | enum | not null, default `draft` | `draft`, `processing`, `ready`, `error` |
| original_filename | varchar(255) | not null | |
| content_type | varchar(50) | not null | `video/mp4` or `video/webm` |
| size_bytes | bigint | not null | Declared at the start, enforced by the signatures |
| storage_key | varchar(255) | not null | `videos/{id}/original.{ext}` |
| upload_id | text | not null, `select: false` | S3 multipart id |
| thumbnail_key | varchar(255) | nullable | `videos/{id}/thumbnail.jpg` |
| duration_seconds | double precision | nullable | |
| metadata | jsonb | nullable | Container, codecs, width, height, frame rate, bit rate |
| error_code | varchar(50) | nullable | `INVALID_FILE` or `PROCESSING_FAILED` |
| processing_started_at | timestamptz | nullable | Base of the stuck-video deadline |
| created_at / updated_at | timestamp | not null, auto-generated | |

**Relations:** Video → Channel (many-to-one)
**Indexes:** unique on `public_id`; `channel_id`; `(status, processing_started_at)`

---

### API Contracts

#### POST /videos (SI-03.6)

**Request headers:**
- Authorization: Bearer <access_token>

**Request body:**
- title: string, required — 1 to 100 characters
- file_name: string, required — up to 255 characters, `.mp4` or `.webm`, matching `content_type`
- content_type: string, required — `video/mp4` or `video/webm`
- size_bytes: integer, required — 1 to 10737418240

**Response 201:**
- video: Video (below)
- upload: Upload (below)

**Error responses:**
- 400 VALIDATION_ERROR: missing title or invalid file data
- 401: missing or invalid access token
- 413 VIDEO_TOO_LARGE: `size_bytes` above 10GB
- 415 UNSUPPORTED_VIDEO_FORMAT: format other than MP4 and WebM

---

#### GET /videos/:publicId/upload (SI-03.7)

Resumes an upload. Same `Upload` body; `pending_parts` has only what is missing.

**Response 200:** Upload

**Error responses:**
- 401; 403 VIDEO_ACCESS_DENIED; 404 VIDEO_NOT_FOUND
- 409 UPLOAD_NOT_RESUMABLE: upload already completed or no longer available

---

#### POST /videos/:publicId/upload/completion (SI-03.7)

**Response 202:** Video, with status `processing` (or the current status when repeated)

**Error responses:**
- 401; 403 VIDEO_ACCESS_DENIED; 404 VIDEO_NOT_FOUND
- 409 UPLOAD_INCOMPLETE: file missing or incomplete in storage
- 409 INVALID_VIDEO_STATUS: the video is in `error`
- 503 PROCESSING_QUEUE_UNAVAILABLE: the job could not be published; repeat the call

---

#### GET /videos/:publicId (SI-03.10)

**Request headers:**
- Authorization: optional; needed by the owner to query a video that is not ready

**Response 200:** Video

**Error responses:**
- 401: a token was sent and is invalid
- 403 VIDEO_ACCESS_DENIED: not ready and the caller is not the owner
- 404 VIDEO_NOT_FOUND

---

#### GET /videos/:publicId/stream and GET /videos/:publicId/download (SI-03.10)

**Response 302:** `Location` with a temporary storage URL. Storage answers `Range` with 206 and an out-of-range request with 416. The download adds `Content-Disposition: attachment`.

**Error responses:**
- 404 VIDEO_NOT_FOUND
- 409 VIDEO_NOT_READY

---

#### Shared shapes

**Video:** `public_id`, `url`, `title`, `status`, `content_type`, `size_bytes`, `duration_seconds`, `metadata`, `thumbnail_url`, `error_code`, `created_at`

**Upload:** `part_size_bytes`, `total_parts`, `received_parts: number[]`, `pending_parts: [{ part_number, size_bytes, url }]`, `expires_at`. Each part is sent with `PUT` to its `url`, with exactly `size_bytes` bytes.

---

### Authorization Matrix

| Endpoint | Anonymous | Authenticated | Owner |
|----------|-----------|---------------|-------|
| POST /videos | ✗ | ✓ (own channel) | ✓ |
| GET /videos/:publicId/upload | ✗ | ✗ | ✓ |
| POST /videos/:publicId/upload/completion | ✗ | ✗ | ✓ |
| GET /videos/:publicId (ready) | ✓ | ✓ | ✓ |
| GET /videos/:publicId (not ready) | ✗ | ✗ | ✓ |
| GET /videos/:publicId/stream, /download (ready) | ✓ | ✓ | ✓ |

---

### Error Catalog

Format inherited from `phase-02-auth/TD-07`: `{ statusCode, error, message }`.

| Code | HTTP | Trigger |
|------|------|---------|
| VIDEO_NOT_FOUND | 404 | Unknown `publicId` |
| VIDEO_ACCESS_DENIED | 403 | The caller is not the owner |
| VIDEO_NOT_READY | 409 | Stream or download before `ready` |
| VIDEO_TOO_LARGE | 413 | More than 10GB declared (storage refuses any byte beyond the declared size) |
| UNSUPPORTED_VIDEO_FORMAT | 415 | Format other than MP4 and WebM |
| UPLOAD_NOT_RESUMABLE | 409 | Upload completed or expired |
| UPLOAD_INCOMPLETE | 409 | Missing or incomplete file on completion |
| INVALID_VIDEO_STATUS | 409 | Transition not allowed |
| CHANNEL_NOT_FOUND | 404 | Authenticated user without a channel |
| PROCESSING_QUEUE_UNAVAILABLE | 503 | Queue unavailable on completion |

Values of `error_code` on the video: `INVALID_FILE` (corrupted, incomplete or not a valid MP4/WebM video), `PROCESSING_FAILED` (3 attempts exhausted).

---

### Events/Messages

#### video-processing / process-video

**Payload:**

```json
{ "videoId": "uuid" }
```

**Producer:** `VideoQueueService`, in the API (per `phase-03-videos/TD-01`)
**Consumer:** `VideoProcessor`, in the video worker (per `phase-03-videos/TD-04`)
**Trigger:** upload completed, or republished by the reconciliation
**Delivery semantics:** at-least-once; the job id is the video id, and the consumer ignores a video that is not in `processing` (per `phase-03-videos/TD-07`)
**Retries:** 3 attempts, exponential backoff from 5 s; none for an invalid file

#### video-reconciliation / reconcile

**Payload:** none
**Producer and consumer:** video worker, every 5 minutes through a job scheduler (per `phase-03-videos/TD-07`)

---

## Dependency Map

```
SI-03.1 (no deps)
└── SI-03.2
    ├── SI-03.3
    │   └── SI-03.5
    └── SI-03.4
        └── SI-03.8

SI-03.4 + SI-03.5
└── SI-03.6
    └── SI-03.7

SI-03.7 + SI-03.8
└── SI-03.9
    └── SI-03.10
        ├── SI-03.11
        └── SI-03.12

SI-03.11 + SI-03.12
└── SI-03.13
```

## Deliverables

- [x] Storage, queue and worker start with `docker compose up -d`
- [x] `videos` table created by a versioned migration, linked to the channel
- [x] Upload of up to 10GB straight to storage, with resume
- [x] Automatic processing with duration, metadata and thumbnail
- [x] 3 attempts for temporary failures; direct error for invalid files; stuck videos reconciled
- [x] Unique URL guaranteed by the database
- [x] Streaming by range and download, anonymous for ready videos
- [x] Rate limits adequate to the video routes
- [x] Structured logs and metrics in API and worker
- [x] `openapi.json`, `CLAUDE.md` and `README.md` updated
- [x] Load test: p95 below 150 ms on the control routes during a 10GB upload
- [x] `npm test -- --runInBand`, `npm run test:e2e`, `npx tsc --noEmit`, `npm run lint` and `npm run build` pass
