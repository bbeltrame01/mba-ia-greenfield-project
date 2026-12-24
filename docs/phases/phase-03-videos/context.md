---
kind: phase
name: phase-03-videos
sources_mtime:
  docs/project-plan.md: "2026-12-24T18:03:43Z"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-24T18:58:51Z"
  docs/decisions/technical-decisions-phase-02-auth.md: "2026-12-24T18:03:43Z"
  docs/decisions/technical-decisions-phase-01-configuracao-base.md: "2026-12-24T18:03:43Z"
  docs/decisions/technical-decisions-openapi-docs-nestjs.md: "2026-12-24T18:03:43Z"
  docs/phases/phase-02-auth/phase-02-auth.md: "2026-12-24T18:03:43Z"
  docs/prds/streamtube-fase-03-upload-e-processamento-de-videos/PRD-streamtube-fase-03-upload-e-processamento-de-videos.md: "2026-12-24T18:22:18Z"
---

# phase-03-videos — Context

## Scope

**Phase name:** Fase 03 — Upload e Processamento de Vídeos

**Capabilities**

- Serviço de armazenamento de arquivos (vídeos e thumbnails)
- Serviço de processamento em segundo plano (filas)
- Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance
- Pré-cadastro automático do vídeo como rascunho ao iniciar o upload
- Processamento automático do vídeo após upload (extração de duração e metadados)
- Geração automática de thumbnail a partir de um frame do vídeo
- URL única por vídeo, sem conflito com outros vídeos
- Reprodução via streaming (sem necessidade de download completo)
- Download do vídeo pelo usuário

**Refinement source:** the PRD details these capabilities as FR-001 to FR-010 and adds resume of interrupted uploads, 3 processing attempts, access rules, performance targets and observability.

**Out of scope:** video UI in `next-frontend/`, transcoding, manual reprocessing, automatic cleanup of abandoned uploads, editing and custom thumbnails, visibility and publishing (Phase 04), player and view counts (Phase 05), production environment (Phase 07).

**Deliverables:** upload de até 10GB funcional, processamento automático do vídeo, streaming funcionando, URLs únicas geradas.

**Affected subprojects:** `nestjs-project/`

**Sequencing notes:** Depends on Fase 01 and Fase 02.

**Neighbors (for boundary detection only):** Fase 02 (prior), Fase 04 — Gerenciamento de Vídeos e Canal (next).

## Decisions Index

| Ref | Source | Scope | Topic | Status | Decision | Libraries |
|-----|--------|-------|-------|--------|----------|-----------|
| phase-03-videos/TD-01 | technical-decisions-phase-03-videos.md | Backend | Processing Queue | decided | A (BullMQ on Redis) | `bullmq@^6.9.1`, `@nestjs/bullmq@^11.0.5`, `ioredis@^5.11.1` |
| phase-03-videos/TD-02 | technical-decisions-phase-03-videos.md | Backend | Object Storage Client, Image and Key Layout | decided | A (AWS SDK v3, single private bucket) | `@aws-sdk/client-s3@^3.1197.0`, `@aws-sdk/s3-request-presigner@^3.1197.0` |
| phase-03-videos/TD-03 | technical-decisions-phase-03-videos.md | Cross-layer | Upload Protocol and Resume Contract | decided | A (presigned S3 multipart) | — |
| phase-03-videos/TD-04 | technical-decisions-phase-03-videos.md | Backend | Worker Runtime and FFmpeg Integration | decided | A (same codebase, separate entry point, FFmpeg CLI) | — |
| phase-03-videos/TD-05 | technical-decisions-phase-03-videos.md | Backend | Metadata Shape and Thumbnail Frame | decided | A (frame at 10%, JPEG ≤1280px, `jsonb` metadata) | — |
| phase-03-videos/TD-06 | technical-decisions-phase-03-videos.md | Backend | Unique Video URL | decided | A (11 base64url characters from `node:crypto`) | — |
| phase-03-videos/TD-07 | technical-decisions-phase-03-videos.md | Backend | Status Lifecycle, Retries and Stuck Videos | decided | A (conditional updates + BullMQ attempts + reconciliation) | — |
| phase-03-videos/TD-08 | technical-decisions-phase-03-videos.md | Cross-layer | Streaming and Download Delivery | decided | A (302 to a temporary storage URL) | — |
| phase-03-videos/TD-09 | technical-decisions-phase-03-videos.md | Backend | Access to Videos That Are Not Ready | decided | A (one route with optional authentication) | — |
| phase-03-videos/TD-10 | technical-decisions-phase-03-videos.md | Backend | Rate Limits for Video Routes | decided | A (per-route overrides, tracked by user when authenticated) | — |
| phase-03-videos/TD-11 | technical-decisions-phase-03-videos.md | Backend | Structured Logs and Metrics | decided | A (JSON `ConsoleLogger` + Prometheus client on an internal port) | `@prometheus-io/client@^0.16.1` |

_Source files:_

- `docs/decisions/technical-decisions-phase-03-videos.md`

## Capability Coverage

| Capability | Covered by |
|------------|------------|
| Serviço de armazenamento de arquivos (vídeos e thumbnails) | phase-03-videos/TD-02 |
| Serviço de processamento em segundo plano (filas) | phase-03-videos/TD-01, phase-03-videos/TD-11 |
| Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance | phase-03-videos/TD-03, phase-03-videos/TD-10 |
| Pré-cadastro automático do vídeo como rascunho ao iniciar o upload | phase-03-videos/TD-07, phase-03-videos/TD-09 |
| Processamento automático do vídeo após upload (extração de duração e metadados) | phase-03-videos/TD-04, phase-03-videos/TD-07, phase-03-videos/TD-11 |
| Geração automática de thumbnail a partir de um frame do vídeo | phase-03-videos/TD-05 |
| URL única por vídeo, sem conflito com outros vídeos | phase-03-videos/TD-06 |
| Reprodução via streaming (sem necessidade de download completo) | phase-03-videos/TD-08, phase-03-videos/TD-09, phase-03-videos/TD-10 |
| Download do vídeo pelo usuário | phase-03-videos/TD-08 |

## Decisions Detail

### phase-03-videos/TD-01

**Recommendation:** BullMQ on Redis — attempts, exponential backoff, stalled recovery and job-id deduplication cover FR-004 to FR-007 without custom code. The non-transactional enqueue is covered by compensation and reconciliation (TD-07). `@nestjs/bullmq` stays on the 11.x line: 12.x is ESM-only and the project's Jest runs CommonJS.

**Libraries:** `bullmq@^6.9.1`, `@nestjs/bullmq@^11.0.5`, `ioredis@^5.11.1`

### phase-03-videos/TD-02

**Recommendation:** AWS SDK v3, single private bucket — multipart primitives and presigning are first-class, and nothing changes when moving to S3. Two endpoints are configured: `S3_ENDPOINT` (Compose service name, used by API and worker) and `S3_PUBLIC_ENDPOINT` (address the end user's client can reach, used only to sign URLs), because a signature is bound to the host. The image is Chainguard's build of MinIO, pinned by digest, since the official one was withdrawn.

**Libraries:** `@aws-sdk/client-s3@^3.1197.0`, `@aws-sdk/s3-request-presigner@^3.1197.0`

### phase-03-videos/TD-03

**Recommendation:** Presigned S3 multipart — the only option that meets the 0-bytes metric and resume with no extra service. Parameters: 64 MiB parts, so 10 GiB is 160 parts; signing 160 URLs costs about 21 ms **(measured)**, compatible with the 150 ms p95. `Content-Length` is part of each signature, so storage refuses a part of any other size with 403 **(measured)**, which makes the declared size binding. URLs last 1 hour; the resume call issues new ones. Unfinished multipart uploads are kept for 7 days (`MINIO_API_STALE_UPLOADS_EXPIRY`; the MinIO default of 24 h would silently break resume).

**Libraries:** —

### phase-03-videos/TD-04

**Recommendation:** Least code and no disk usage. Safety: demuxers are restricted with `-format_whitelist` to the MP4 and WebM families, so an HLS playlist renamed to `.mp4` is refused instead of making the worker fetch arbitrary URLs **(measured)**; processes have a timeout; signed URLs are redacted from errors and logs. Browser-recorded WebM carries no duration in its header **(measured)**, so the worker falls back to reading packet timestamps.

**Libraries:** —

### phase-03-videos/TD-05

**Recommendation:** Cheap and valid for any duration, falling back to the first frame when the seek yields nothing. Phase 04 brings custom thumbnails, which covers the "not representative" case.

**Libraries:** —

### phase-03-videos/TD-06

**Recommendation:** Unguessable ids matter while the URL is the only barrier. A unique constraint guarantees uniqueness and the service retries with a new id on violation.

**Libraries:** —

### phase-03-videos/TD-07

**Recommendation:** A single mechanism covers every stuck cause. Rules: 3 attempts in total, exponential backoff from 5 s; an invalid file goes straight to `error`; if publishing fails, the video returns to `draft` and the API answers 503 so the client can repeat the completion; completing again while `processing` or `ready` succeeds without a new job. Reconciliation runs every 5 minutes over videos in `processing` for more than 15 minutes: a live job is left alone, a missing job is republished, a finished job marks the video `error`.

**Libraries:** —

### phase-03-videos/TD-08

**Recommendation:** Keeps the API light and uses what storage already does. Playback URLs last 6 hours, so long videos can seek without a new request to the API.

**Libraries:** —

### phase-03-videos/TD-09

**Recommendation:** The unique URL stays unique. Error mapping follows the PRD error lists: unknown id is 404 `VIDEO_NOT_FOUND`; a non-owner is 403 `VIDEO_ACCESS_DENIED`; streaming or downloading a video that is not ready is 409 `VIDEO_NOT_READY`.

**Libraries:** —

### phase-03-videos/TD-10

**Recommendation:** Satisfies the PRD without removing protection. In-memory storage is kept (single instance), as decided in Phase 02.

**Libraries:** —

### phase-03-videos/TD-11

**Recommendation:** Covers the requirement with one dependency. `prom-client` is deprecated on npm in favour of `@prometheus-io/client`, so the successor is used.

**Libraries:** `@prometheus-io/client@^0.16.1`

## Inherited Decisions Detail

### phase-02-auth/TD-07

**Recommendation:** Custom domain exception filter — every error leaves the API as `{ statusCode, error, message }` with a machine-readable code.

**Libraries:** —

### phase-02-auth/TD-08

**Recommendation:** `@nestjs/throttler` with a global guard, 10 requests/minute per IP, in-memory storage, `@Throttle()`/`@SkipThrottle()` per route.

**Libraries:** `@nestjs/throttler@^6.x`

### openapi-docs-nestjs

**Recommendation:** Every endpoint carries `@nestjs/swagger` annotations; `openapi.json` is regenerated and committed as the contract for the frontend.

**Libraries:** `@nestjs/swagger@^11.4.2`

## Inherited Conventions

- One `registerAs` config file per domain in `src/config/`, injected with `ConfigType`, validated by the Joi schema in `env.validation.ts`. _(from phase 01)_
- Schema changes only through migrations; `synchronize: false` at runtime. _(from phase 01)_
- Every endpoint is protected by default; public routes opt out with `@Public()`. _(from phase 02)_
- Services throw `DomainException` subclasses, never Nest HTTP exceptions. _(from phase 02)_
- Request and response bodies use snake_case; TypeScript identifiers use camelCase; entity columns use snake_case. _(from phase 02)_
- `*.spec.ts` unit, `*.integration-spec.ts` real services, `test/*.e2e-spec.ts` over HTTP. _(from phase 02)_

## Inherited Deferred Capabilities

_None that affect this phase (the deferred auth screens were delivered by phase-02-auth-frontend)._

## Non-UI / Deferred Capabilities

| Capability | Status | Rationale | TD refs |
|------------|--------|-----------|---------|
| All capabilities of this phase | non-ui | Backend delivery; the video UI belongs to Phases 04 and 05 (PRD, out of scope). | — |

## Testing Requirements

Refer to the `testing-guide-nestjs-project` Skill for the layers per artifact. The PRD additionally requires real storage and queue from the Compose stack in integration tests, and a load test: 20 concurrent users for 5 minutes on the control routes during a 10GB upload, p95 below 150 ms.
