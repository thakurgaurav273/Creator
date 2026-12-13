# CONFIG.md — environment variables

Each process validates its environment at boot (zod, `apps/api/src/config/index.ts`). An invalid value stops it and names the variable, never the value. BUILD_SPEC §11 asks for a commented `.env.example` per app. This workspace's permission rules block writing `.env.*` files, so this document is the reference for now (see PROGRESS.md).

## API (`apps/api`, `node dist/server.js`)

| Variable | Default | Meaning |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `test` or `production`. |
| `APP_VERSION` | `0.0.0-dev` | Build version. Returned by `/healthz` and the `X-Grovyn-Version` header. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |
| `DATABASE_URL` | required | Runtime connection as `app_runtime` (DML only). |
| `DB_POOL_MAX` | `10` | Connections per process. |
| `DB_STATEMENT_TIMEOUT_MS` | `5000` | Per-statement limit (BUILD_SPEC §17). |
| `MIGRATIONS_DIR` | `migrations` | SQL migrations folder, relative to the working directory. The API refuses to start if any are pending. |
| `HOST` | `0.0.0.0` | Listen address. |
| `PORT` | `3000` | Listen port. |
| `CORS_ORIGINS` | empty | Comma-separated browser origins allowed with credentials, e.g. `http://localhost:5173,http://localhost:5174`. Empty means same-origin only. |
| `TRUST_PROXY_HOPS` | `0` | Reverse proxies in front of the API (Express "trust proxy"). `1` behind the web/admin nginx. |
| `BODY_LIMIT_KB` | `100` | Maximum JSON body. Larger bodies get 413 `PAYLOAD_TOO_LARGE`. |
| `SHUTDOWN_GRACE_MS` | `10000` | How long to wait for in-flight requests on SIGTERM. |

## Worker (`node dist/worker.js`)

Uses `NODE_ENV`, `APP_VERSION`, `LOG_LEVEL`, `DATABASE_URL`, `DB_POOL_MAX` and `MIGRATIONS_DIR` as above, plus:

| Variable | Default | Meaning |
|---|---|---|
| `DB_STATEMENT_TIMEOUT_MS` | `60000` | Longer limit for jobs (BUILD_SPEC §17). |
| `WORKER_POLL_MS` | `1000` | Wait between polls when the queue is empty. |
| `WORKER_BATCH_SIZE` | `5` | Jobs claimed per poll. |
| `WORKER_LOCK_TIMEOUT_S` | `600` | A RUNNING job whose lock is older than this is treated as abandoned and claimed again. |
| `WORKER_HEARTBEAT_FILE` | unset | If set, touched after every poll. The container healthcheck reads its age. |
| `SHUTDOWN_GRACE_MS` | `30000` | How long to let the current job finish on SIGTERM. |

## Migrations and seeds (`migrate`, `seed:reference`)

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_MIGRATOR_URL` | falls back to `DATABASE_URL` | Connection as `app_migrator` (owns the database, runs DDL). |
| `DATABASE_URL` | — | Used only when `DATABASE_MIGRATOR_URL` is unset. One of the two is required. |
| `MIGRATIONS_DIR`, `LOG_LEVEL`, `APP_VERSION` | as above | |

## Local development against the compose Postgres

Run `docker compose up -d postgres`, then from `apps/api`:

```sh
export DATABASE_MIGRATOR_URL=postgres://app_migrator:local-migrator-pw@127.0.0.1:5434/grovyn
export DATABASE_URL=postgres://app_runtime:local-runtime-pw@127.0.0.1:5434/grovyn
export CORS_ORIGINS=http://localhost:5173,http://localhost:5174
pnpm migrate:up && pnpm seed:reference && pnpm dev
```

The `dev`, `migrate:*` and `seed:reference` scripts also read `apps/api/.env` if it exists (Node `--env-file-if-exists`).

## docker-compose overrides

`docker-compose.yml` reads these from the shell or a root `.env` file. The defaults are for a local machine only.

| Variable | Default | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD` | `local-postgres-pw` | Superuser of the local container. Used only by `infra/postgres/init/10-roles.sh`. |
| `APP_MIGRATOR_PASSWORD` | `local-migrator-pw` | Password of `app_migrator`. |
| `APP_RUNTIME_PASSWORD` | `local-runtime-pw` | Password of `app_runtime`. |
| `POSTGRES_PORT` | `5434` | Host port, so it does not clash with a Postgres on 5432. |
| `S3_BUCKET` | `grovyn-media` | Private bucket created at start. |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | `grovynlocal` / `grovynlocalsecret` | Storage admin credentials. |
| `S3_PORT` | `8333` | Host port of the S3 API. |
| `MAILPIT_UI_PORT` / `MAILPIT_SMTP_PORT` | `8025` / `1025` | Mail catcher. |
| `API_PORT` / `WEB_PORT` / `ADMIN_PORT` | `3000` / `8080` / `8082` | Host ports. |
| `APP_VERSION`, `LOG_LEVEL`, `CORS_ORIGINS` | as above | Passed to the api and worker. |

All host ports bind to 127.0.0.1 only.
