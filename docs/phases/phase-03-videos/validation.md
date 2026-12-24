---
kind: phase
name: phase-03-videos
status: clean
issue_count: 0
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-24T19:22:26Z"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-24T18:58:51Z"
issues:
  - id: IC-1
    status: resolved
    summary: "Testing guide prescribes local filesystem storage; PRD requires the real Compose storage"
    resolved_by: PRD precedence
  - id: IC-2
    status: resolved
    summary: "PRD assumes the MinIO image is available, but `minio/minio` was withdrawn from Docker Hub and Quay"
    resolved_by: phase-03-videos/TD-02
  - id: AMB-1
    status: resolved
    summary: "'Até 3 tentativas': 3 attempts in total or 1 + 3 retries?"
    resolved_by: phase-03-videos/TD-07
  - id: AMB-2
    status: resolved
    summary: "'10GB': decimal or binary?"
    resolved_by: phase-03-videos/TD-03
  - id: AMB-3
    status: resolved
    summary: "Is a WebM file identified by extension or by content?"
    resolved_by: phase-03-videos/TD-04
  - id: MD-1
    status: resolved
    summary: "No deadline or mechanism for videos stuck in processing (delegated by the PRD to research)"
    resolved_by: phase-03-videos/TD-07
  - id: MD-2
    status: resolved
    summary: "Who may query a video that is not ready, and how the owner is recognised on an anonymous route"
    resolved_by: phase-03-videos/TD-09
  - id: DG-1
    status: resolved
    summary: "`npm run lint` fails with 150 errors inherited from Phase 02, while the PRD requires it to pass"
    resolved_by: SI-03.1
  - id: DG-2
    status: resolved
    summary: "Inherited migration test fails on an already migrated database and hangs Jest"
    resolved_by: SI-03.1
  - id: DG-3
    status: resolved
    summary: "Branch `dev`, required by the workflow, did not exist"
    resolved_by: manual action
  - id: DG-4
    status: resolved
    summary: "Inherited `.env.example` cannot be parsed by Docker Compose (`MAIL_FROM` quoting)"
    resolved_by: SI-03.2
  - id: ICC-1
    status: resolved
    summary: "Global limit of 10 requests/minute (phase-02-auth/TD-08) blocks playback, resume and status polling"
    resolved_by: phase-03-videos/TD-10
  - id: ICC-2
    status: resolved
    summary: "Frontend BFF rule 'the browser never calls the API directly' versus direct upload to storage"
    resolved_by: phase-03-videos/TD-03
advisories: []
---

# phase-03-videos — Validation

## Findings

### Inconsistencies

_None open._

### Ambiguities

_None open._

### Missing Decisions

_None open._

### Dependency Gaps

_None open._

### Inherited Constraint Conflicts

_None open._

### Unresolved Open Questions

_None open._

### UI Coverage Gaps

_Not applicable: no UI scope in this phase._

## Resolved Issues

### IC-1 — Testing guide prescribes local filesystem storage; PRD requires the real Compose storage

- **Resolved by:** PRD precedence
- **Resolution:** The guide predates the PRD. Integration and e2e tests use the Compose MinIO with a dedicated bucket. The guide itself lives in `.claude/skills/` and was not changed.

### IC-2 — PRD assumes the MinIO image is available, but `minio/minio` was withdrawn from Docker Hub and Quay

- **Resolved by:** phase-03-videos/TD-02
- **Resolution:** Chainguard build of MinIO, pinned by digest.

### AMB-1 — "Até 3 tentativas": 3 attempts in total or 1 + 3 retries?

- **Resolved by:** phase-03-videos/TD-07
- **Resolution:** 3 attempts in total, following the PRD scope wording "até 3 tentativas automáticas de processamento".

### AMB-2 — "10GB": decimal or binary?

- **Resolved by:** phase-03-videos/TD-03
- **Resolution:** 10 GiB (10 737 418 240 bytes), the more permissive reading.

### AMB-3 — Is a WebM file identified by extension or by content?

- **Resolved by:** phase-03-videos/TD-04
- **Resolution:** Declared type and extension are checked at the start; the worker checks the real container and, for WebM, the codecs, because ffprobe reports Matroska and WebM with the same name.

### MD-1 — No deadline or mechanism for videos stuck in processing (delegated by the PRD to research)

- **Resolved by:** phase-03-videos/TD-07
- **Resolution:** Reconciliation every 5 minutes, 15-minute deadline.

### MD-2 — Who may query a video that is not ready, and how the owner is recognised on an anonymous route

- **Resolved by:** phase-03-videos/TD-09
- **Resolution:** Optional authentication on one route.

### DG-1 — `npm run lint` fails with 150 errors inherited from Phase 02, while the PRD requires it to pass

- **Resolved by:** SI-03.1
- **Resolution:** 143 are in test files, 7 in source. Source is fixed; the `no-unsafe-*` family is turned off for test files only.

### DG-2 — Inherited migration test fails on an already migrated database and hangs Jest

- **Resolved by:** SI-03.1
- **Resolution:** The enum type is dropped together with the tables.

### DG-3 — Branch `dev`, required by the workflow, did not exist

- **Resolved by:** manual action
- **Resolution:** Created locally from `main`.

### DG-4 — Inherited `.env.example` cannot be parsed by Docker Compose (`MAIL_FROM` quoting)

- **Resolved by:** SI-03.2
- **Resolution:** Quoted according to `nestjs-project/CLAUDE.md`.

### ICC-1 — Global limit of 10 requests/minute (phase-02-auth/TD-08) blocks playback, resume and status polling

- **Resolved by:** phase-03-videos/TD-10
- **Resolution:** Per-route overrides; the inherited decision stands for the other routes.

### ICC-2 — Frontend BFF rule "the browser never calls the API directly" versus direct upload to storage

- **Resolved by:** phase-03-videos/TD-03
- **Resolution:** No conflict: the control calls go through the BFF and only the file bytes go to storage, as the C4 diagram already shows for streaming.
