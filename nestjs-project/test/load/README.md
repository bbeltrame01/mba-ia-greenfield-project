# Load test

Checks the performance target of Phase 03: with 20 simultaneous users for 5 minutes during a 10GB upload, the p95 of each control route (start, resume, complete and query) stays below 150 ms.

| File | Role |
|------|------|
| `data.ts` | Creates and removes the users, their tokens and a small video |
| `upload.ts` | Sends one 10GB video through the real flow, at 30 MB/s so that it outlasts the 5 minutes |
| `control-routes.js` | k6 script with the 20 users and the limits |

It needs about 12GB of free disk space. Run it from `nestjs-project/`, with the services up and the migrations applied. `S3_PUBLIC_ENDPOINT` is changed because the clients of this test run inside the Compose network, not in a browser.

```bash
# 1. Production build of the API, with the dev server stopped
docker compose exec nestjs-api npm run build
docker compose exec -d -e S3_PUBLIC_ENDPOINT=http://minio:9000 nestjs-api npm run start:prod

# 2. Data
docker compose exec nestjs-api npx ts-node --transpile-only test/load/data.ts seed

# 3. The large upload, and the load in another terminal right after it
docker compose exec nestjs-api npx ts-node --transpile-only test/load/upload.ts
docker run --rm --network nestjs-project_default -v "$PWD/test/load:/load:ro" grafana/k6:1.8.3 run /load/control-routes.js

# 4. Clean up, including the 10GB file
docker compose exec nestjs-api npx ts-node --transpile-only test/load/data.ts clean
```

MinIO frees the disk space a few minutes after the files are removed.

k6 exits with an error when a limit is exceeded. For a quick check, use `-e DURATION=30s` in k6, and `-e SIZE_GB=1 -e MB_PER_SECOND=200` in the upload.
