# CLAUDE.md

## Environment Startup Verification

**Default behavior:** starting the environment means starting **only infrastructure services** (database, mail, storage, queue, video worker) — **never** start the NestJS application server unless the user explicitly asks to run/serve the project (e.g., "rode o projeto", "suba o servidor", "run the app").

After starting infrastructure, always confirm the containers are up before proceeding:

```bash
docker compose ps   # all services must show status "running" (minio-init is the exception: it creates the bucket and exits)
```

Then verify each infrastructure service is actually ready to accept connections — not just running:

- **PostgreSQL:** `docker compose exec db pg_isready -U streamtube` — expect `accepting connections`
- **MinIO, Redis and video worker:** `docker compose ps` — expect `(healthy)`. The worker only gets there after `npm install`.

Only start the NestJS dev server (`npm run start:dev`) when the user **explicitly** asks to run the application — never as part of "start the environment".

## Development Environment

This project runs inside Docker. Always use the container for development:

```bash
# Create the environment file (first time only)
cp .env.example .env

# Start containers
docker compose up -d

# Install dependencies (first time only)
docker compose exec nestjs-api npm install

# Create or update the database schema
docker compose exec nestjs-api npm run migration:run

# Run the dev server (watch mode)
docker compose exec nestjs-api npm run start:dev
```

Services:
- `nestjs-api` — NestJS API, port `3000`
- `db` — PostgreSQL 17, port `5432`, database `streamtube`, user/password `streamtube`
- `minio` — object storage (S3 API), port `9000`, console on port `9001`, credentials in `.env`
- `minio-init` — creates the bucket and exits
- `redis` — processing queue, reachable only inside the Compose network
- `video-worker` — runs `src/worker.ts`. It does not reload by itself: after changing code it uses, run `docker compose restart video-worker`
- `mailpit` — catches emails, SMTP port `1025`, UI on port `8025`

All verification and teardown commands run on the **host machine**:

```bash
# Verify NestJS is running (expect 200 + "Hello World!")
curl http://localhost:3000

# Verify PostgreSQL is ready (runs inside the db container)
docker compose exec db pg_isready -U streamtube

# Check container logs
docker compose logs nestjs-api
docker compose logs db

# Tear down the entire environment
docker compose down
```

## Commands

**Strict rule:** every `npm`, `npx`, `node`, `tsc`, and test command runs **inside the container**, never on the host. Running on the host causes env-var divergence (`DB_HOST` resolves to `localhost` instead of the Compose service), uses a different Node version, and produces results that do not reflect what runs in CI/prod.

### Container-only commands (always prefix with `docker compose exec nestjs-api`)

```bash
npm run start:dev                        # Dev server with hot-reload
npm run build                            # Compile to dist/
npm run start:prod                       # Run compiled build
npm run start:worker                     # Video worker (Compose already runs one)
npm run start:worker:prod                # Video worker from the compiled build

npm test                                 # Unit tests
npm run test:watch                       # Unit tests in watch mode
npm run test:cov                         # Coverage report
npm run test:e2e                         # End-to-end tests (always with --runInBand)

npx tsc --noEmit                         # Type-check (required before declaring a task done)
npm run lint                             # ESLint with auto-fix
npm run format                           # Prettier formatting
```

### Host-only commands (Docker / connectivity probes)

```bash
docker compose ps
docker compose logs nestjs-api
docker compose exec db pg_isready -U streamtube
curl http://localhost:3000
```

### Test execution

Integration and e2e suites share a single database (hence `maxWorkers: 1` in both Jest configs), and use the real storage and queue of the Compose stack. `src/test/setup-env.ts` gives them their own bucket and queue prefix, so the running `video-worker` never takes a test job. They **must** be run with `--runInBand`:

```bash
docker compose exec nestjs-api npm test -- --runInBand
docker compose exec nestjs-api npm run test:e2e   # already configured
```

Parallel execution causes FK violations, deadlocks, and cross-suite contamination because suites truncate or seed shared tables concurrently.

During active development, run only the tests related to the file being changed (`npm test -- path/to/file.spec.ts`). Before declaring a task done, run the full suite — see the global `CLAUDE.md` → "Definition of Done (Technical)".

## Long-running Processes

Commands that never exit (dev server, watch modes) must be run in background in the Bash tool — otherwise the agent blocks indefinitely waiting for the process to return.

This applies to: `start:dev`, `start:prod`, `test:watch`, and any other persistent process.

## Test Type Selection

Choose the suffix by what the test really does, not by where the code under test lives. The suffix is a contract that drives Jest config (`testRegex`, parallelism), CI steps, and reader expectations.

| Suffix                  | Purpose                                                              | DB / external I/O | Location                     |
|-------------------------|----------------------------------------------------------------------|-------------------|------------------------------|
| `*.spec.ts`             | **Unit** — pure logic, all collaborators mocked                      | Forbidden         | Next to the source file      |
| `*.integration-spec.ts` | **Integration** — exercises real DB, real repositories, real modules | Required          | Next to the source file      |
| `*.e2e-spec.ts`         | **End-to-end** — full HTTP cycle via `supertest`                     | Required          | `nestjs-project/test/`       |

A test that constructs a `TypeOrmModule.forRoot`, opens a connection, or hits the `db` service **must** be `*.integration-spec.ts`, never `*.spec.ts`. A test that boots the full Nest application and makes HTTP calls **must** be `*.e2e-spec.ts`.

Conventions for **how to write** each kind of test (mocking patterns, AAA structure, override strategies for global guards, etc.) live in `.claude/rules/nestjs-testing.md` and load when you edit a test file.

## Jest Configuration

These settings are required in `package.json` (jest config) and `test/jest-e2e.json` for the project's tests to work correctly:

- `setupFiles: ["dotenv/config", ".../src/test/setup-env.ts"]` — the second file must come after the first, since it replaces the bucket and the queue prefix. Without the first, `.env` is not loaded inside the Jest process. `DB_HOST`, `JWT_SECRET`, etc. fall back to undefined or to the host's `localhost`, breaking container-to-container DNS.
- `testRegex: '.*\\.(spec|integration-spec)\\.ts$'` — covers both unit (`*.spec.ts`) and integration (`*.integration-spec.ts`) suffixes.

Do not add new test-file suffixes; if a new test type is needed, update the regex deliberately.

## Environment File Conventions

`.env` is parsed by both Docker Compose and `dotenv` — values containing shell-special characters (`<`, `>`, `|`, `&`, spaces) **must be quoted** or rewritten:

```dotenv
# Wrong — the unquoted angle brackets are shell redirection syntax and break parsing
MAIL_FROM=StreamTube <noreply@streamtube.local>

# Right — quote the value
MAIL_FROM="StreamTube <noreply@streamtube.local>"
```

Whenever possible, prefer storing only the bare address in `.env` and composing display names in code (e.g., in `mail.config.ts`) so the file stays shell-safe.

## Build Assets

`tsc` (and therefore `nest build`) only emits compiled `.ts` files to `dist/`. Any non-TypeScript runtime asset — Handlebars templates (`.hbs`), JSON fixtures, static config files, etc. — must be declared in `nest-cli.json` under `compilerOptions.assets` (with `watchAssets: true` for dev). Without that, the file exists in `src/` but is missing in `dist/` and runtime fails only after build.

## Architecture

NestJS with standard module structure. Source lives in `src/`, compiled output in `dist/`.

- Each domain feature gets its own module (e.g., `UsersModule`, `VideosModule`) registered in `AppModule`
- Controllers handle HTTP routing; Services hold business logic; both are scoped to their module
- There are two processes over the same code: the API (`src/main.ts` → `AppModule`) and the video worker (`src/worker.ts` → `WorkerModule`)

## Videos

Decisions and their reasons: `docs/decisions/technical-decisions-phase-03-videos.md`. Contracts and error codes: `docs/phases/phase-03-videos/phase-03-videos.md`.

| Endpoint | Access | Purpose |
|----------|--------|---------|
| `POST /videos` | Authenticated | Creates the draft and returns one signed URL per 64 MiB part |
| `GET /videos/:publicId/upload` | Owner | Resumes: lists received parts, signs the missing ones |
| `POST /videos/:publicId/upload/completion` | Owner | Checks the file in storage and queues the processing; safe to repeat |
| `GET /videos/:publicId` | Anyone when published, otherwise the owner | Details, status, thumbnail |
| `GET /videos/:publicId/stream` | Anyone when published; the owner when `ready` | 302 to storage, which answers `Range` requests |
| `GET /videos/:publicId/download` | Same as `stream` | 302 to storage, as an attachment |
| `GET /videos` | Anyone | Published public videos; `q`, `category`, `channel`, `sort`, `page`, `limit` |
| `GET /videos/mine` | Authenticated | Every video of the person |
| `PATCH /videos/:publicId` | Owner | Title, description, category, visibility |
| `POST`, `DELETE /videos/:publicId/publication` | Owner | Publishes (only `ready`) or returns to draft |
| `POST /videos/:publicId/thumbnail` and `…/completion` | Owner | Signed URL for a custom thumbnail, then confirms it |
| `POST /videos/:publicId/views` | Anyone | Counts a view of a published video |
| `GET`, `PATCH /channels/me` | Authenticated | Own channel |
| `GET /channels/:nickname` | Anyone | Public channel page |

Status cycle: `draft → processing → ready | error`. Publication is separate from it: a video is published when `published_at` is set, and `unlisted` videos stay out of `GET /videos`.

- `src/videos/uploads/` — start, resume and complete an upload
- `src/videos/lifecycle/` — status changes and job publishing, shared by the API and the worker. **Never write `video.status` elsewhere:** `VideoLifecycleService` changes it with an `UPDATE` that also checks the current status
- `src/videos/processing/` — queue consumers and FFmpeg, loaded only by the worker
- `src/storage/` — the only place that talks to the S3 API. One private bucket; files under `videos/{video id}/`

**Queue:** `video-processing` has one job per video, with the video id as job id. A temporary failure gets 3 attempts in total, 5 s and 10 s apart; an invalid file (`InvalidMediaError`) goes straight to `error`. `video-reconciliation` runs every 5 minutes and fixes videos in `processing` for more than 15 minutes.

**Rules**

- File bytes never go through the API: sign a URL instead
- `S3_ENDPOINT` is used between containers; `S3_PUBLIC_ENDPOINT` only signs URLs that clients receive. A signature is valid only for the host it was made for
- Responses identify a video by `public_id`: never add the internal `id` as a field, nor accept it in a route. It still shows in the path of the signed URLs, because the storage keys contain it; it gives no access by itself
- Signed URLs give access to the file: keep them out of logs and error messages
- Keep the FFmpeg input restrictions in `media.service.ts`: without them, a playlist disguised as a video makes the worker open addresses chosen by its author
- Routes that need another rate limit use the decorators in `src/videos/decorators/`

## Likes, comments and subscriptions

| Endpoint | Access | Purpose |
|----------|--------|---------|
| `GET /videos/:publicId/reaction` | Anyone | Likes, dislikes and your choice |
| `PUT`, `DELETE /videos/:publicId/reaction` | Authenticated | `{ "type": "like" \| "dislike" }`, or take it back |
| `GET /liked-videos` | Authenticated | Published videos you like now, latest like first |
| `GET /videos/:publicId/comments` | Anyone | Comments, newest first, without replies |
| `POST /videos/:publicId/comments` | Authenticated | `body`, and `parent_id` to reply |
| `GET /comments/:commentId/replies` | Anyone | Replies, oldest first |
| `DELETE /comments/:commentId` | Author | Removes the comment and its replies |
| `PUT`, `DELETE /comments/:commentId/reaction` | Authenticated | Like or dislike a comment |
| `GET /channels/:nickname/subscription` | Anyone | Subscriber count; `subscribed` and `own` for who asks |
| `PUT`, `DELETE /channels/:nickname/subscription` | Authenticated | Follow or stop following |
| `GET /subscriptions`, `GET /subscriptions/videos` | Authenticated | Followed channels and their public videos |

- Modules: `src/reactions/`, `src/comments/`, `src/subscriptions/`. They reach videos through `VideosService.getPublished` and `listChosen`
- Only published videos take reactions and comments. A video that goes back to draft leaves the liked list, and returns with it when published again
- One reaction per person and target, held by the primary key
- Replies are one level deep
- Nobody subscribes to their own channel (`403 CANNOT_SUBSCRIBE_OWN_CHANNEL`)
- Routes counted per user use `src/common/decorators/interaction-throttle.decorators.ts`

## Observability

- Both processes log one JSON object per line. Video events carry `event` and `video_id`; failed requests carry the route, the status and `video_public_id`
- Both serve Prometheus metrics on `METRICS_PORT` (`/metrics`), which Compose does not publish: `docker compose exec nestjs-api curl -s localhost:9464/metrics`. `http_requests_total` counts by route and status, `jobs_total` by job and result

## Code Conventions

- **TypeScript:** `nodenext` module resolution, `ES2023` target, `strictNullChecks` on, `noImplicitAny` off
- **Decorators:** `emitDecoratorMetadata` + `experimentalDecorators` enabled — required for NestJS DI
- **Prettier:** single quotes, trailing commas everywhere
- **ESLint:** `no-explicit-any` allowed; `no-floating-promises` and `no-unsafe-argument` are warnings

## REST Conventions

This is a RESTful API. All endpoints must follow standard REST conventions — correct HTTP methods, proper status codes, plural resource nouns, and consistent URL structure. Details are enforced via rules on controller files.
